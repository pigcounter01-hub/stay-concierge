-- Stay Concierge LITE 3주차: 공개 QR 요청, 비공개 확인 링크, 사진, 셀프 해결
-- 적용 순서: 20261217002000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- (앱이 아래 RPC와 테이블을 호출하므로 순서가 바뀌면 요청 기능이 실패한다)
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.

create extension if not exists pgcrypto;

-- 이용자 요청: 토큰 원문은 저장하지 않고 해시만 저장한다.
create table if not exists public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  type text not null check (type in ('생활용품', '청결', '시설', '기타')),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  status text not null default 'received'
    check (status in ('received', 'in_progress', 'completed')),
  token_hash text not null unique,
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  idempotency_key text,
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists guest_requests_idempotency_idx
  on public.guest_requests (property_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists guest_requests_property_status_idx
  on public.guest_requests (property_id, status, created_at desc);
create index if not exists guest_requests_rate_idx
  on public.guest_requests (property_id, ip_hash, created_at desc);

create table if not exists public.request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.guest_requests (id) on delete cascade,
  actor_type text not null check (actor_type in ('guest', 'operator', 'system')),
  status text not null check (status in ('received', 'in_progress', 'completed')),
  message text not null default '' check (char_length(message) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists request_events_request_idx
  on public.request_events (request_id, created_at);

-- 사진 첨부 메타데이터. 실제 파일은 비공개 버킷 request-photos에 둔다.
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  request_id uuid references public.guest_requests (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null default '',
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  uploaded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists attachments_request_idx
  on public.attachments (request_id, created_at);

-- 알림 발송 기록(발송 자체는 4주차). 중복 발송 방지 키를 둔다.
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.guest_requests (id) on delete cascade,
  event_type text not null,
  channel text not null check (channel in ('email', 'sms')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  provider_id text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (request_id, event_type, channel)
);

-- 셀프 해결 응답. 응답 없는 조회는 기록하지 않으므로 해결로 집계되지 않는다.
create table if not exists public.self_help_events (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  result text not null check (result in ('resolved', 'unresolved')),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists self_help_property_idx
  on public.self_help_events (property_id, created_at desc);

drop trigger if exists guest_requests_set_updated_at on public.guest_requests;
create trigger guest_requests_set_updated_at
  before update on public.guest_requests
  for each row execute function public.set_updated_at();
drop trigger if exists notification_logs_set_updated_at on public.notification_logs;
create trigger notification_logs_set_updated_at
  before update on public.notification_logs
  for each row execute function public.set_updated_at();

-- 요청자 IP 해시: 원문 IP는 저장하지 않는다.
create or replace function public.request_ip_hash()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select encode(
    extensions.digest(
      coalesce(
        split_part(
          coalesce(
            (nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for'),
            'unknown'
          ),
          ',', 1
        ),
        'unknown'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

-- 공개 요청 접수: anon 직접 insert를 막고 이 RPC로만 접수한다.
-- 토큰 원문은 최초 접수 때 한 번만 반환하고 DB에는 해시만 남긴다.
create or replace function public.submit_guest_request(
  p_slug text,
  p_type text,
  p_body text,
  p_idempotency_key text
)
returns table (request_id uuid, token text, expires_at timestamptz, already_exists boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id uuid;
  v_ip_hash text := public.request_ip_hash();
  v_token text;
  v_request public.guest_requests%rowtype;
begin
  if p_type not in ('생활용품', '청결', '시설', '기타') then
    raise exception '요청 유형이 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then
    raise exception '요청 내용은 1~1000자로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;

  select id into v_property_id
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  -- 중복 제출: 같은 키면 새 요청을 만들지 않는다. 토큰은 다시 발급하지 않는다.
  select * into v_request
  from public.guest_requests
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_request.id, null::text, v_request.expires_at, true;
    return;
  end if;

  -- 속도 제한: 같은 IP 해시 기준 숙소당 시간당 5건, 숙소 전체 시간당 30건.
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guest_requests
    (property_id, type, body, token_hash, idempotency_key, ip_hash)
  values
    (v_property_id, p_type, trim(p_body),
     encode(extensions.digest(v_token, 'sha256'), 'hex'), p_idempotency_key, v_ip_hash)
  returning * into v_request;

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', 'received', '');
  insert into public.notification_logs (request_id, event_type, channel, status)
  values (v_request.id, 'new_request', 'email', 'pending')
  on conflict (request_id, event_type, channel) do nothing;

  return query select v_request.id, v_token, v_request.expires_at, false;
end;
$$;

-- 요청 상태 조회: 유효한 토큰으로 해당 요청 하나만 본다.
create or replace function public.get_guest_request(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when r.id is null then null else jsonb_build_object(
    'id', r.id,
    'type', r.type,
    'body', r.body,
    'status', r.status,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'expires_at', r.expires_at,
    'property_name', p.name,
    'property_slug', p.public_slug,
    'events', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'actor_type', e.actor_type,
          'status', e.status,
          'message', e.message,
          'created_at', e.created_at
        ) order by e.created_at
      )
      from public.request_events e
      where e.request_id = r.id
    ), '[]'::jsonb),
    'attachment_count', (
      select count(*) from public.attachments a
      where a.request_id = r.id and a.uploaded_at is not null
    )
  ) end
  from (
    select * from public.guest_requests
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
      and revoked_at is null
      and expires_at > now()
    limit 1
  ) r
  left join public.properties p on p.id = r.property_id;
$$;

-- 사진 업로드 자리 발급: 토큰이 유효할 때만 첨부 행과 저장 경로를 만든다.
-- Storage 업로드 정책은 이 경로가 존재할 때만 anon 업로드를 허용한다.
create or replace function public.create_request_attachment(
  p_token text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer
)
returns table (attachment_id uuid, storage_path text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.guest_requests%rowtype;
  v_attachment public.attachments%rowtype;
  v_ext text;
begin
  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception '사진은 JPEG, PNG, WebP만 올릴 수 있습니다.';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 5242880 then
    raise exception '사진은 장당 5MB 이하만 올릴 수 있습니다.';
  end if;

  select * into v_request
  from public.guest_requests
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception '요청 확인 링크가 만료됐거나 올바르지 않습니다.';
  end if;
  if (
    select count(*) from public.attachments where request_id = v_request.id
  ) >= 3 then
    raise exception '사진은 최대 3장까지 올릴 수 있습니다.';
  end if;

  v_ext := case p_content_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    else 'webp'
  end;
  insert into public.attachments
    (property_id, request_id, storage_path, file_name, content_type, size_bytes)
  values
    (v_request.property_id, v_request.id,
     'requests/' || v_request.id::text || '/' || gen_random_uuid()::text || '.' || v_ext,
     left(coalesce(p_file_name, ''), 200), p_content_type, p_size_bytes)
  returning * into v_attachment;

  return query select v_attachment.id, v_attachment.storage_path;
end;
$$;

create or replace function public.confirm_request_attachment(
  p_token text,
  p_attachment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.attachments a
  set uploaded_at = now()
  from public.guest_requests r
  where a.id = p_attachment_id
    and a.request_id = r.id
    and r.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and r.revoked_at is null
    and r.expires_at > now();
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 셀프 해결 응답 기록: 공개+검수 안내에만, IP 해시 기준 시간당 제한.
create or replace function public.record_self_help(
  p_slug text,
  p_content_id uuid,
  p_result text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id uuid;
  v_ip_hash text := public.request_ip_hash();
begin
  if p_result not in ('resolved', 'unresolved') then
    raise exception '응답이 올바르지 않습니다.';
  end if;
  select p.id into v_property_id
  from public.properties p
  join public.content_items c on c.property_id = p.id
  where p.public_slug = p_slug
    and p.published = true
    and p.is_active = true
    and c.id = p_content_id
    and c.visibility = 'public'
    and c.reviewed_at is not null;
  if v_property_id is null then
    raise exception '공개된 안내가 아닙니다.';
  end if;
  if (
    select count(*) from public.self_help_events
    where content_id = p_content_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception '응답이 너무 많습니다.';
  end if;
  insert into public.self_help_events (content_id, property_id, result, ip_hash)
  values (p_content_id, v_property_id, p_result, v_ip_hash);
  return true;
end;
$$;

-- 운영자 상태 변경·답변: 본인 숙소 요청만, 상태 전이 검증, 이력 기록.
create or replace function public.update_guest_request(
  p_request_id uuid,
  p_status text,
  p_message text
)
returns public.guest_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.guest_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_status not in ('received', 'in_progress', 'completed') then
    raise exception '상태가 올바르지 않습니다.';
  end if;
  if char_length(coalesce(p_message, '')) > 1000 then
    raise exception '답변은 1000자 이하로 입력해 주세요.';
  end if;

  select r.* into v_request
  from public.guest_requests r
  join public.properties p on p.id = r.property_id
  where r.id = p_request_id and p.owner_id = auth.uid()
  for update of r;
  if not found then
    raise exception '요청을 찾을 수 없습니다.';
  end if;

  if not (
    v_request.status = p_status
    or (v_request.status = 'received' and p_status in ('in_progress', 'completed'))
    or (v_request.status = 'in_progress' and p_status = 'completed')
  ) then
    raise exception '이미 완료된 요청은 상태를 되돌릴 수 없습니다.';
  end if;

  update public.guest_requests
  set status = p_status
  where id = p_request_id
  returning * into v_request;

  insert into public.request_events (request_id, actor_type, status, message)
  values (p_request_id, 'operator', p_status, trim(coalesce(p_message, '')));

  return v_request;
end;
$$;

-- RLS: 운영자는 본인 숙소 데이터만 조회, 마스터는 읽기 전용. 쓰기는 RPC로만.
alter table public.guest_requests enable row level security;
alter table public.request_events enable row level security;
alter table public.attachments enable row level security;
alter table public.notification_logs enable row level security;
alter table public.self_help_events enable row level security;

drop policy if exists guest_requests_select_owner_or_master on public.guest_requests;
create policy guest_requests_select_owner_or_master
  on public.guest_requests for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists request_events_select_owner_or_master on public.request_events;
create policy request_events_select_owner_or_master
  on public.request_events for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1
      from public.guest_requests r
      join public.properties p on p.id = r.property_id
      where r.id = request_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists attachments_select_owner_or_master on public.attachments;
create policy attachments_select_owner_or_master
  on public.attachments for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists notification_logs_select_owner_or_master on public.notification_logs;
create policy notification_logs_select_owner_or_master
  on public.notification_logs for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1
      from public.guest_requests r
      join public.properties p on p.id = r.property_id
      where r.id = request_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists self_help_select_owner_or_master on public.self_help_events;
create policy self_help_select_owner_or_master
  on public.self_help_events for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

grant select on public.guest_requests to authenticated;
grant select on public.request_events to authenticated;
grant select on public.attachments to authenticated;
grant select on public.notification_logs to authenticated;
grant select on public.self_help_events to authenticated;

-- anon은 테이블 직접 접근 없이 RPC만 사용한다.
revoke all on public.guest_requests from anon;
revoke all on public.request_events from anon;
revoke all on public.attachments from anon;
revoke all on public.notification_logs from anon;
revoke all on public.self_help_events from anon;

grant execute on function public.submit_guest_request(text, text, text, text) to anon, authenticated;
grant execute on function public.get_guest_request(text) to anon, authenticated;
grant execute on function public.create_request_attachment(text, text, text, integer) to anon, authenticated;
grant execute on function public.confirm_request_attachment(text, uuid) to anon, authenticated;
grant execute on function public.record_self_help(text, uuid, text) to anon, authenticated;
grant execute on function public.update_guest_request(uuid, text, text) to authenticated;

-- 비공개 사진 버킷: 장당 5MB, JPEG/PNG/WebP만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'request-photos',
  'request-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 업로드: 토큰 검증으로 발급된 첨부 경로에만 anon 업로드 허용.
drop policy if exists request_photos_anon_upload_issued_path on storage.objects;
create policy request_photos_anon_upload_issued_path
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'request-photos'
    and exists (
      select 1
      from public.attachments a
      join public.guest_requests r on r.id = a.request_id
      where a.storage_path = name
        and a.uploaded_at is null
        and r.revoked_at is null
        and r.expires_at > now()
    )
  );

-- 조회(서명 URL 발급): 숙소 운영자와 마스터만.
drop policy if exists request_photos_select_owner_or_master on storage.objects;
create policy request_photos_select_owner_or_master
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'request-photos'
    and (
      public.is_master()
      or exists (
        select 1
        from public.attachments a
        join public.properties p on p.id = a.property_id
        where a.storage_path = name
          and p.owner_id = auth.uid()
      )
    )
  );
