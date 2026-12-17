-- Stay Concierge LITE 4주차: 이메일 알림 발송 준비 + 마스터 관리 + 감사 로그
-- 적용 순서: 20261217003000 적용 후 이 파일을 적용하고, 그 뒤 앱/Edge Function을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- pgcrypto 함수는 extensions 스키마에 있으므로 필요하면 extensions.로 한정한다.

-- 알림 발송 상태 확장: pending → sending(claim) → sent/failed.
-- 중복 발송 방지는 기존 unique(request_id, event_type, channel) + claim 원자 갱신으로 한다.
alter table public.notification_logs
  add column if not exists attempts integer not null default 0,
  add column if not exists claimed_at timestamptz,
  add column if not exists sent_at timestamptz,
  add column if not exists recipient text;

alter table public.notification_logs
  drop constraint if exists notification_logs_status_check;
alter table public.notification_logs
  add constraint notification_logs_status_check
  check (status in ('pending', 'sending', 'sent', 'failed'));

create index if not exists notification_logs_pending_idx
  on public.notification_logs (status, created_at)
  where status in ('pending', 'failed');

-- 운영자 알림 설정: 받을 이메일과 켜기/끄기. 없으면 가입 이메일로 보내지 않는다
-- (설정에서 명시한 주소로만 발송해 오발송을 막는다).
create table if not exists public.operator_settings (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  notification_email text not null default ''
    check (notification_email = '' or notification_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  email_notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists operator_settings_set_updated_at on public.operator_settings;
create trigger operator_settings_set_updated_at
  before update on public.operator_settings
  for each row execute function public.set_updated_at();

-- 감사 로그: 마스터 열람(민감 정보)·수정·구독 변경 기록. 임의 삭제 불가.
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry'
  )),
  target_operator_id uuid references public.profiles (id) on delete set null,
  property_id uuid references public.properties (id) on delete set null,
  target_type text not null default '',
  target_id text not null default '',
  reason text not null default '',
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx
  on public.audit_logs (created_at desc);
create index if not exists audit_logs_target_operator_idx
  on public.audit_logs (target_operator_id, created_at desc);

-- 마스터 + MFA(aal2) 판정. 역할만으로는 부족하고 2단계 인증 세션이 필요하다.
create or replace function public.is_master_aal2()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_master()
    and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function public.require_master_aal2()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if not public.is_master() then
    raise exception '마스터만 접근할 수 있습니다.';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception '마스터 화면은 MFA(2단계 인증) 완료 후 사용할 수 있습니다.';
  end if;
end;
$$;

create or replace function public.require_reason(p_reason text)
returns text
language plpgsql
immutable
as $$
begin
  if char_length(trim(coalesce(p_reason, ''))) < 2 then
    raise exception '수정 사유를 2자 이상 입력해 주세요.';
  end if;
  if char_length(p_reason) > 500 then
    raise exception '수정 사유는 500자 이하로 입력해 주세요.';
  end if;
  return trim(p_reason);
end;
$$;

create or replace function public.write_audit_log(
  p_action text,
  p_target_operator_id uuid,
  p_property_id uuid,
  p_target_type text,
  p_target_id text,
  p_reason text,
  p_before jsonb,
  p_after jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_logs
    (actor_id, action, target_operator_id, property_id, target_type, target_id,
     reason, before_value, after_value)
  values
    (auth.uid(), p_action, p_target_operator_id, p_property_id,
     coalesce(p_target_type, ''), coalesce(p_target_id, ''),
     coalesce(p_reason, ''), p_before, p_after);
$$;

-- M01/M02: 운영자 목록(검색·구독 상태 필터). 아이디 클릭 시 상세로 이동한다.
create or replace function public.master_list_operators(
  p_search text default '',
  p_status text default ''
)
returns table (
  id uuid,
  email text,
  display_name text,
  role text,
  created_at timestamptz,
  subscription_status text,
  subscription_expires_at timestamptz,
  property_limit integer,
  property_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  if coalesce(p_status, '') not in ('', 'TRIAL', 'ACTIVE', 'EXPIRED') then
    raise exception '구독 상태가 올바르지 않습니다.';
  end if;
  return query
  select
    pr.id,
    coalesce(u.email, ''),
    pr.display_name,
    pr.role,
    pr.created_at,
    coalesce(s.status, 'TRIAL'),
    s.expires_at,
    coalesce(s.property_limit, 1),
    (select count(*) from public.properties p where p.owner_id = pr.id)
  from public.profiles pr
  left join auth.users u on u.id = pr.id
  left join public.subscriptions s on s.owner_id = pr.id
  where (
      coalesce(trim(p_search), '') = ''
      or pr.display_name ilike '%' || trim(p_search) || '%'
      or coalesce(u.email, '') ilike '%' || trim(p_search) || '%'
      or pr.id::text = trim(p_search)
    )
    and (coalesce(p_status, '') = '' or coalesce(s.status, 'TRIAL') = p_status)
  order by pr.created_at desc
  limit 200;
end;
$$;

-- M03: 운영자 상세(숙소 목록·구독). 민감 정보 열람으로 감사 로그를 남긴다.
create or replace function public.master_get_operator(
  p_operator_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.require_master_aal2();
  select jsonb_build_object(
    'operator', jsonb_build_object(
      'id', pr.id,
      'email', coalesce(u.email, ''),
      'display_name', pr.display_name,
      'role', pr.role,
      'created_at', pr.created_at
    ),
    'subscription', case when s.id is null then null else jsonb_build_object(
      'status', s.status,
      'expires_at', s.expires_at,
      'property_limit', s.property_limit,
      'updated_at', s.updated_at
    ) end,
    'settings', case when os.owner_id is null then null else jsonb_build_object(
      'notification_email', os.notification_email,
      'email_notifications_enabled', os.email_notifications_enabled
    ) end,
    'properties', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'type', p.type,
        'public_slug', p.public_slug,
        'contact_guide', p.contact_guide,
        'cover_image_url', p.cover_image_url,
        'published', p.published,
        'is_active', p.is_active,
        'created_at', p.created_at,
        'unprocessed_requests', (
          select count(*) from public.guest_requests r
          where r.property_id = p.id and r.status <> 'completed'
        )
      ) order by p.created_at)
      from public.properties p
      where p.owner_id = pr.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.profiles pr
  left join auth.users u on u.id = pr.id
  left join public.subscriptions s on s.owner_id = pr.id
  left join public.operator_settings os on os.owner_id = pr.id
  where pr.id = p_operator_id;
  if v_result is null then
    raise exception '운영자를 찾을 수 없습니다.';
  end if;
  perform public.write_audit_log(
    'view_operator', p_operator_id, null, 'operator', p_operator_id::text,
    trim(coalesce(p_reason, '')), null, null
  );
  return v_result;
end;
$$;

-- 숙소 상세(안내·요청 조회, 읽기 전용 기본). 열람 감사 로그를 남긴다.
create or replace function public.master_get_property(
  p_property_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_result jsonb;
begin
  perform public.require_master_aal2();
  select owner_id into v_owner_id
  from public.properties where id = p_property_id;
  if v_owner_id is null then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;
  select jsonb_build_object(
    'property', to_jsonb(p),
    'contents', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.sort_order, c.created_at)
      from public.content_items c where c.property_id = p.id
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'type', r.type,
        'body', r.body,
        'status', r.status,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      ) order by r.created_at desc)
      from (
        select * from public.guest_requests
        where property_id = p.id
        order by created_at desc
        limit 50
      ) r
    ), '[]'::jsonb)
  )
  into v_result
  from public.properties p
  where p.id = p_property_id;
  perform public.write_audit_log(
    'view_property', v_owner_id, p_property_id, 'property', p_property_id::text,
    trim(coalesce(p_reason, '')), null, null
  );
  return v_result;
end;
$$;

-- 마스터 숙소 수정: 사유 필수, 수정 전후 감사 로그.
create or replace function public.master_update_property(
  p_property_id uuid,
  p_name text,
  p_type text,
  p_contact_guide text,
  p_cover_image_url text,
  p_published boolean,
  p_is_active boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before public.properties%rowtype;
  v_after public.properties%rowtype;
begin
  perform public.require_master_aal2();
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 60 then
    raise exception '숙소명은 1~60자로 입력해 주세요.';
  end if;
  if p_type not in ('원룸', '오피스텔', '투룸', '레지던스') then
    raise exception '숙소 유형이 올바르지 않습니다.';
  end if;
  select * into v_before from public.properties where id = p_property_id for update;
  if not found then
    raise exception '숙소를 찾을 수 없습니다.';
  end if;
  update public.properties
  set name = trim(p_name),
      type = p_type,
      contact_guide = coalesce(p_contact_guide, ''),
      cover_image_url = coalesce(p_cover_image_url, ''),
      published = coalesce(p_published, published),
      is_active = coalesce(p_is_active, is_active)
  where id = p_property_id
  returning * into v_after;
  perform public.write_audit_log(
    'update_property', v_before.owner_id, p_property_id, 'property',
    p_property_id::text, v_reason, to_jsonb(v_before), to_jsonb(v_after)
  );
  return to_jsonb(v_after);
end;
$$;

-- 마스터 안내 수정: 사유 필수. 내용 수정 시 검수 시각을 비워 재검수를 강제한다.
create or replace function public.master_update_content(
  p_content_id uuid,
  p_title text,
  p_body text,
  p_visibility text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before public.content_items%rowtype;
  v_after public.content_items%rowtype;
  v_owner_id uuid;
begin
  perform public.require_master_aal2();
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception '안내 제목은 1~200자로 입력해 주세요.';
  end if;
  if p_visibility not in ('public', 'private') then
    raise exception '공개 여부가 올바르지 않습니다.';
  end if;
  select * into v_before from public.content_items where id = p_content_id for update;
  if not found then
    raise exception '안내 항목을 찾을 수 없습니다.';
  end if;
  select owner_id into v_owner_id from public.properties where id = v_before.property_id;
  update public.content_items
  set title = trim(p_title),
      body = coalesce(p_body, ''),
      visibility = p_visibility,
      reviewed_at = case
        when title <> trim(p_title) or body <> coalesce(p_body, '') then null
        else reviewed_at
      end
  where id = p_content_id
  returning * into v_after;
  perform public.write_audit_log(
    'update_content', v_owner_id, v_before.property_id, 'content_item',
    p_content_id::text, v_reason, to_jsonb(v_before), to_jsonb(v_after)
  );
  return to_jsonb(v_after);
end;
$$;

-- 마스터 구독 수동 관리: TRIAL/ACTIVE/EXPIRED, 숙소 한도, 만료일. 사유 필수.
create or replace function public.master_update_subscription(
  p_operator_id uuid,
  p_status text,
  p_property_limit integer,
  p_expires_at timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before public.subscriptions%rowtype;
  v_after public.subscriptions%rowtype;
begin
  perform public.require_master_aal2();
  if p_status not in ('TRIAL', 'ACTIVE', 'EXPIRED') then
    raise exception '구독 상태가 올바르지 않습니다.';
  end if;
  if p_property_limit is null or p_property_limit < 0 or p_property_limit > 10000 then
    raise exception '숙소 한도가 올바르지 않습니다.';
  end if;
  if not exists (select 1 from public.profiles where id = p_operator_id) then
    raise exception '운영자를 찾을 수 없습니다.';
  end if;
  select * into v_before from public.subscriptions where owner_id = p_operator_id for update;
  insert into public.subscriptions (owner_id, status, property_limit, expires_at)
  values (p_operator_id, p_status, p_property_limit, p_expires_at)
  on conflict (owner_id) do update
  set status = excluded.status,
      property_limit = excluded.property_limit,
      expires_at = excluded.expires_at
  returning * into v_after;
  perform public.write_audit_log(
    'subscription_change', p_operator_id, null, 'subscription',
    v_after.id::text, v_reason,
    case when v_before.id is null then null else to_jsonb(v_before) end,
    to_jsonb(v_after)
  );
  return to_jsonb(v_after);
end;
$$;

-- 감사 로그 조회: 마스터+MFA만. 삭제·수정 정책은 만들지 않는다.
create or replace function public.master_list_audit_logs(p_limit integer default 100)
returns table (
  id uuid,
  actor_id uuid,
  action text,
  target_operator_id uuid,
  property_id uuid,
  target_type text,
  target_id text,
  reason text,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  return query
  select a.id, a.actor_id, a.action, a.target_operator_id, a.property_id,
         a.target_type, a.target_id, a.reason, a.before_value, a.after_value,
         a.created_at
  from public.audit_logs a
  order by a.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- 알림 claim: Edge Function(service role) 전용. 원자적으로 sending으로 바꿔
-- 같은 건을 두 번 발송하지 않는다. 15분 넘게 sending이면 중단된 것으로 보고 재claim.
create or replace function public.claim_pending_notifications(p_limit integer default 20)
returns table (
  notification_id uuid,
  request_id uuid,
  event_type text,
  recipient text,
  property_name text,
  property_slug text,
  request_type text,
  request_body text,
  request_created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as (
    select n.id
    from public.notification_logs n
    where n.channel = 'email'
      and (
        n.status = 'pending'
        or (n.status = 'sending' and n.claimed_at < now() - interval '15 minutes')
      )
    order by n.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update skip locked
  ),
  claimed as (
    update public.notification_logs n
    set status = 'sending',
        claimed_at = now(),
        attempts = n.attempts + 1,
        recipient = (
          select case
            when coalesce(os.email_notifications_enabled, true)
              and coalesce(os.notification_email, '') <> ''
            then os.notification_email
            else null
          end
          from public.guest_requests r
          join public.properties p on p.id = r.property_id
          left join public.operator_settings os on os.owner_id = p.owner_id
          where r.id = n.request_id
        )
    from candidates c
    where n.id = c.id
    returning n.*
  )
  select
    cl.id,
    cl.request_id,
    cl.event_type,
    cl.recipient,
    p.name,
    p.public_slug,
    r.type,
    r.body,
    r.created_at
  from claimed cl
  join public.guest_requests r on r.id = cl.request_id
  join public.properties p on p.id = r.property_id
  order by cl.created_at;
end;
$$;

create or replace function public.complete_notification(
  p_notification_id uuid,
  p_success boolean,
  p_provider_id text default null,
  p_error_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.notification_logs
  set status = case when p_success then 'sent' else 'failed' end,
      provider_id = p_provider_id,
      error_message = case when p_success then null else left(coalesce(p_error_message, '발송 실패'), 1000) end,
      sent_at = case when p_success then now() else sent_at end
  where id = p_notification_id
    and status = 'sending';
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 알림 재발송: 실패 건만 pending으로 되돌린다. 운영자는 본인 숙소 건만,
-- 마스터는 MFA+사유와 함께 감사 로그를 남긴다.
create or replace function public.retry_notification(
  p_notification_id uuid,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_property_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select p.owner_id, p.id, n.status
  into v_owner_id, v_property_id, v_status
  from public.notification_logs n
  join public.guest_requests r on r.id = n.request_id
  join public.properties p on p.id = r.property_id
  where n.id = p_notification_id
  for update of n;
  if not found then
    raise exception '알림 기록을 찾을 수 없습니다.';
  end if;
  if v_owner_id <> auth.uid() then
    perform public.require_master_aal2();
    perform public.require_reason(p_reason);
  end if;
  if v_status <> 'failed' then
    raise exception '실패한 알림만 재발송할 수 있습니다.';
  end if;
  update public.notification_logs
  set status = 'pending', claimed_at = null, error_message = null
  where id = p_notification_id;
  if v_owner_id <> auth.uid() then
    perform public.write_audit_log(
      'notification_retry', v_owner_id, v_property_id, 'notification_log',
      p_notification_id::text, trim(p_reason), null, null
    );
  end if;
  return true;
end;
$$;

-- RLS
alter table public.operator_settings enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists operator_settings_select_own_or_master on public.operator_settings;
create policy operator_settings_select_own_or_master
  on public.operator_settings for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master_aal2());

drop policy if exists operator_settings_insert_own on public.operator_settings;
create policy operator_settings_insert_own
  on public.operator_settings for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists operator_settings_update_own on public.operator_settings;
create policy operator_settings_update_own
  on public.operator_settings for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- 감사 로그는 마스터+MFA 조회만. insert/update/delete 정책 없음 = RPC/서버만 기록.
drop policy if exists audit_logs_select_master on public.audit_logs;
create policy audit_logs_select_master
  on public.audit_logs for select
  to authenticated
  using (public.is_master_aal2());

grant select, insert, update on public.operator_settings to authenticated;
grant select on public.audit_logs to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated, anon;
revoke all on public.operator_settings from anon;
revoke all on public.audit_logs from anon;

-- 마스터 RPC는 authenticated에 실행 권한을 주되 함수 안에서 role+MFA를 검증한다.
grant execute on function public.is_master_aal2() to authenticated;
grant execute on function public.master_list_operators(text, text) to authenticated;
grant execute on function public.master_get_operator(uuid, text) to authenticated;
grant execute on function public.master_get_property(uuid, text) to authenticated;
grant execute on function public.master_update_property(uuid, text, text, text, text, boolean, boolean, text) to authenticated;
grant execute on function public.master_update_content(uuid, text, text, text, text) to authenticated;
grant execute on function public.master_update_subscription(uuid, text, integer, timestamptz, text) to authenticated;
grant execute on function public.master_list_audit_logs(integer) to authenticated;
grant execute on function public.retry_notification(uuid, text) to authenticated;

-- 내부 헬퍼와 발송 claim/complete는 클라이언트에 열지 않는다.
revoke execute on function public.require_master_aal2() from public, anon, authenticated;
revoke execute on function public.require_reason(text) from public, anon, authenticated;
revoke execute on function public.write_audit_log(text, uuid, uuid, text, text, text, jsonb, jsonb)
  from public, anon, authenticated;
revoke execute on function public.claim_pending_notifications(integer)
  from public, anon, authenticated;
revoke execute on function public.complete_notification(uuid, boolean, text, text)
  from public, anon, authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;
grant execute on function public.complete_notification(uuid, boolean, text, text) to service_role;
