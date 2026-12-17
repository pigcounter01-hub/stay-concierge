
-- ---------------------------------------------------------------------------
-- 9. 부가서비스 RPC (신청·조회는 토큰, 승인·거절은 소유 운영자만)
-- ---------------------------------------------------------------------------

-- 부가서비스 신청: 발행·활성·미정지 숙소의 활성 항목만 받는다.
-- 같은 멱등 키 재제출은 새 신청을 만들지 않고 기존 id와 token=null을 돌려준다
-- (토큰 원문은 해시만 저장해 다시 발급할 수 없다. 기존 요청 접수와 동일).
-- 속도 제한: 같은 IP 해시 숙소당 시간당 5건, 숙소 전체 시간당 30건.
create or replace function public.submit_service_request(
  p_slug text,
  p_service_item_id uuid,
  p_guest_label text,
  p_note text,
  p_idempotency_key text
)
returns table (id uuid, token text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property public.properties%rowtype;
  v_ip_hash text := public.request_ip_hash();
  v_existing public.service_requests%rowtype;
  v_request_id uuid := gen_random_uuid();
  v_token text;
begin
  if char_length(trim(coalesce(p_guest_label, ''))) not between 1 and 100 then
    raise exception '이름·표시는 1~100자로 입력해 주세요.';
  end if;
  if char_length(trim(coalesce(p_note, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;
  perform public.reject_spam_text(coalesce(p_note, ''));

  select * into v_property
  from public.properties
  where public_slug = p_slug
    and published = true
    and is_active = true
    and not public.is_operator_suspended(owner_id);
  if not found then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  select * into v_existing
  from public.service_requests
  where property_id = v_property.id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_existing.id, null::text;
    return;
  end if;

  if not exists (
    select 1 from public.service_items
    where service_items.id = p_service_item_id
      and property_id = v_property.id
      and is_active = true
  ) then
    raise exception '신청할 수 없는 항목입니다.';
  end if;

  if (
    select count(*) from public.service_requests
    where property_id = v_property.id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '신청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.service_requests
    where property_id = v_property.id
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '신청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.service_requests
    (id, property_id, service_item_id, guest_label, note, token_hash,
     idempotency_key, ip_hash)
  values
    (v_request_id, v_property.id, p_service_item_id, trim(p_guest_label),
     trim(coalesce(p_note, '')),
     encode(extensions.digest(v_token, 'sha256'), 'hex'),
     p_idempotency_key, v_ip_hash);

  insert into public.notification_logs
    (service_request_id, event_type, channel, status)
  values (v_request_id, 'service_request', 'email', 'pending')
  on conflict do nothing;

  return query select v_request_id, v_token;
end;
$$;

-- 부가서비스 신청 상태 조회: 토큰 소지자만, 해당 신청 하나만 본다.
create or replace function public.get_service_request(
  p_slug text,
  p_token text
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when sr.id is null then null else jsonb_build_object(
    'id', sr.id,
    'status', sr.status,
    'guest_label', sr.guest_label,
    'note', sr.note,
    'created_at', sr.created_at,
    'decided_at', sr.decided_at,
    'property_name', p.name,
    'property_slug', p.public_slug,
    'service_item_name', si.name,
    'price_krw', si.price_krw,
    'payment_guide', si.payment_guide
  ) end
  from (
    select s.* from public.service_requests s
    join public.properties pp on pp.id = s.property_id
    where pp.public_slug = p_slug
      and pp.published = true
      and pp.is_active = true
      and not public.is_operator_suspended(pp.owner_id)
      and s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    limit 1
  ) sr
  left join public.properties p on p.id = sr.property_id
  left join public.service_items si on si.id = sr.service_item_id;
$$;

-- 부가서비스 승인·거절: 소유 운영자만, 대기 중 신청만 결정할 수 있다.
create or replace function public.decide_service_request(
  p_id uuid,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.service_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception '상태가 올바르지 않습니다.';
  end if;

  select sr.* into v_request
  from public.service_requests sr
  join public.properties p on p.id = sr.property_id
  where sr.id = p_id and p.owner_id = auth.uid()
  for update of sr;
  if not found then
    raise exception '신청을 찾을 수 없습니다.';
  end if;
  if v_request.status <> 'pending' then
    raise exception '이미 결정된 신청입니다.';
  end if;

  update public.service_requests
  set status = p_status, decided_at = now()
  where service_requests.id = p_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. 예약 메시지 발송 큐 RPC (Edge Function service role 전용)
-- ---------------------------------------------------------------------------

-- 발송 시각이 지난 pending을 원자적으로 sending으로 claim한다.
-- 수신처(recipient)가 비어 있는 건, 폐기된 예약, 정지 운영자 숙소 건은
-- claim하지 않고 pending으로 남긴다. 15분 넘게 sending이면 중단된 것으로
-- 보고 다시 claim한다(기존 알림 claim과 동일).
create or replace function public.claim_due_messages(p_limit integer default 20)
returns table (
  id uuid,
  reservation_id uuid,
  template_id uuid,
  channel text,
  recipient text,
  subject text,
  body text,
  send_at timestamptz,
  attempts integer
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as (
    select m.id
    from public.scheduled_messages m
    join public.reservations r on r.id = m.reservation_id
    join public.properties p on p.id = r.property_id
    where m.send_at <= now()
      and m.recipient is not null
      and trim(m.recipient) <> ''
      and r.revoked_at is null
      and not public.is_operator_suspended(p.owner_id)
      and (
        m.status = 'pending'
        or (m.status = 'sending' and m.claimed_at < now() - interval '15 minutes')
      )
    order by m.send_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update of m skip locked
  ),
  claimed as (
    update public.scheduled_messages m
    set status = 'sending',
        claimed_at = now(),
        attempts = m.attempts + 1
    from candidates c
    where m.id = c.id
    returning m.*
  )
  select cl.id, cl.reservation_id, cl.template_id, cl.channel, cl.recipient,
         cl.subject, cl.body, cl.send_at, cl.attempts
  from claimed cl
  order by cl.send_at;
end;
$$;

-- 발송 결과 기록: sending 상태인 건만 완료 처리한다.
create or replace function public.complete_scheduled_message(
  p_id uuid,
  p_ok boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.scheduled_messages
  set status = case when p_ok then 'sent' else 'failed' end,
      last_error = case
        when p_ok then null
        else left(coalesce(p_error, '발송 실패'), 1000)
      end,
      sent_at = case when p_ok then now() else sent_at end
  where scheduled_messages.id = p_id
    and status = 'sending';
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. RLS 정책
-- 공개(anon) 조회는 발행·활성·미정지 숙소 기준으로 기존 정책과 맞춘다.
-- 마스터 조회는 MFA 세션(is_master_aal2) 읽기 전용으로, 공개성 콘텐츠
-- (주변 장소·부가서비스 항목·번역)에만 연다. 예약·신청·템플릿·발송 큐는
-- 게스트 표시와 수신처가 있어 소유 운영자만 본다.
-- ---------------------------------------------------------------------------
alter table public.local_places enable row level security;
alter table public.reservations enable row level security;
alter table public.reservation_guide_attempts enable row level security;
alter table public.service_items enable row level security;
alter table public.service_requests enable row level security;
alter table public.message_templates enable row level security;
alter table public.scheduled_messages enable row level security;
alter table public.content_translations enable row level security;

-- 주변 장소: 소유 운영자 전체, 마스터(MFA) 조회, 공개 숙소 visible 행 anon 조회
drop policy if exists local_places_write_owner on public.local_places;
create policy local_places_write_owner
  on public.local_places for all
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));
drop policy if exists local_places_select_master on public.local_places;
create policy local_places_select_master
  on public.local_places for select
  to authenticated
  using (public.is_master_aal2());
drop policy if exists local_places_select_public on public.local_places;
create policy local_places_select_public
  on public.local_places for select
  to anon
  using (
    is_visible = true
    and exists (
      select 1 from public.properties p
      where p.id = property_id
        and p.published = true
        and p.is_active = true
        and not public.is_operator_suspended(p.owner_id)
    )
  );

-- 예약: 소유 운영자 조회만. 생성·폐기는 RPC로만 한다(토큰 해시 직접 조작 방지).
drop policy if exists reservations_select_owner on public.reservations;
create policy reservations_select_owner
  on public.reservations for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

-- 예약 안내 시도 로그: 정책 없음 = RPC(security definer)와 service role만 접근

-- 부가서비스 항목: 소유 운영자 전체, 마스터(MFA) 조회, 공개 숙소 active anon 조회
drop policy if exists service_items_write_owner on public.service_items;
create policy service_items_write_owner
  on public.service_items for all
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));
drop policy if exists service_items_select_master on public.service_items;
create policy service_items_select_master
  on public.service_items for select
  to authenticated
  using (public.is_master_aal2());
drop policy if exists service_items_select_public on public.service_items;
create policy service_items_select_public
  on public.service_items for select
  to anon
  using (
    is_active = true
    and exists (
      select 1 from public.properties p
      where p.id = property_id
        and p.published = true
        and p.is_active = true
        and not public.is_operator_suspended(p.owner_id)
    )
  );

-- 부가서비스 신청: 소유 운영자 조회만. 접수·결정은 RPC로만 한다.
drop policy if exists service_requests_select_owner on public.service_requests;
create policy service_requests_select_owner
  on public.service_requests for select
  to authenticated
  using (exists (
    select 1 from public.properties p
    where p.id = property_id and p.owner_id = auth.uid()
  ));

-- 메시지 템플릿: 소유 운영자만. 숙소 지정 시 본인 숙소여야 한다.
drop policy if exists message_templates_owner on public.message_templates;
create policy message_templates_owner
  on public.message_templates for all
  to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (
      property_id is null
      or exists (
        select 1 from public.properties p
        where p.id = property_id and p.owner_id = auth.uid()
      )
    )
  );

-- 예약 발송 큐: 소유 운영자 조회(예약 소유 기준). 쓰기는 RPC/service role만.
drop policy if exists scheduled_messages_select_owner on public.scheduled_messages;
create policy scheduled_messages_select_owner
  on public.scheduled_messages for select
  to authenticated
  using (exists (
    select 1
    from public.reservations r
    join public.properties p on p.id = r.property_id
    where r.id = reservation_id and p.owner_id = auth.uid()
  ));

-- 콘텐츠 번역: 소유 운영자 전체, 마스터(MFA) 조회,
-- 공개+검수 콘텐츠의 번역만 anon 조회(원문 공개 정책과 동일 기준)
drop policy if exists content_translations_write_owner on public.content_translations;
create policy content_translations_write_owner
  on public.content_translations for all
  to authenticated
  using (exists (
    select 1
    from public.content_items c
    join public.properties p on p.id = c.property_id
    where c.id = content_id and p.owner_id = auth.uid()
  ))
  with check (exists (
    select 1
    from public.content_items c
    join public.properties p on p.id = c.property_id
    where c.id = content_id and p.owner_id = auth.uid()
  ));
drop policy if exists content_translations_select_master on public.content_translations;
create policy content_translations_select_master
  on public.content_translations for select
  to authenticated
  using (public.is_master_aal2());
drop policy if exists content_translations_select_public on public.content_translations;
create policy content_translations_select_public
  on public.content_translations for select
  to anon
  using (exists (
    select 1
    from public.content_items c
    join public.properties p on p.id = c.property_id
    where c.id = content_id
      and c.visibility = 'public'
      and c.reviewed_at is not null
      and p.published = true
      and p.is_active = true
      and not public.is_operator_suspended(p.owner_id)
  ));

-- 알림 로그 조회: 서비스 신청 알림도 본인 숙소 건이면 볼 수 있게 넓힌다.
drop policy if exists notification_logs_select_owner_or_master on public.notification_logs;
create policy notification_logs_select_owner_or_master
  on public.notification_logs for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1
      from public.guest_requests r
      join public.properties p on p.id = r.property_id
      where r.id = request_id and p.owner_id = auth.uid()
    )
    or exists (
      select 1
      from public.checkout_reports c
      join public.properties p on p.id = c.property_id
      where c.id = checkout_report_id and p.owner_id = auth.uid()
    )
    or exists (
      select 1
      from public.service_requests s
      join public.properties p on p.id = s.property_id
      where s.id = service_request_id and p.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 12. 테이블·함수 권한
-- ---------------------------------------------------------------------------
revoke all on public.local_places from public, anon, authenticated;
revoke all on public.reservations from public, anon, authenticated;
revoke all on public.reservation_guide_attempts from public, anon, authenticated;
revoke all on public.service_items from public, anon, authenticated;
revoke all on public.service_requests from public, anon, authenticated;
revoke all on public.message_templates from public, anon, authenticated;
revoke all on public.scheduled_messages from public, anon, authenticated;
revoke all on public.content_translations from public, anon, authenticated;

grant select, insert, update, delete on public.local_places to authenticated;
grant select on public.reservations to authenticated;
grant select, insert, update, delete on public.service_items to authenticated;
grant select on public.service_requests to authenticated;
grant select, insert, update, delete on public.message_templates to authenticated;
grant select on public.scheduled_messages to authenticated;
grant select, insert, update, delete on public.content_translations to authenticated;

-- anon은 공개 표시 컬럼만 컬럼 단위로 연다(기존 패턴). 행은 RLS가 제한한다.
grant select (id, property_id, category, name, description, distance_text,
              walk_minutes, map_query, sort_order, is_visible,
              created_at, updated_at)
  on public.local_places to anon;
grant select (id, property_id, name, description, price_krw, payment_guide,
              is_active, sort_order, created_at, updated_at)
  on public.service_items to anon;
grant select (content_id, locale, title, body, created_at, updated_at)
  on public.content_translations to anon;
-- reservations/service_requests/message_templates/scheduled_messages/
-- reservation_guide_attempts는 anon 직접 접근을 열지 않는다(RPC만).

grant all on public.local_places to service_role;
grant all on public.reservations to service_role;
grant all on public.reservation_guide_attempts to service_role;
grant all on public.service_items to service_role;
grant all on public.service_requests to service_role;
grant all on public.message_templates to service_role;
grant all on public.scheduled_messages to service_role;
grant all on public.content_translations to service_role;

-- 게스트용 RPC: anon과 로그인 사용자 모두(운영자가 게스트 링크를 열 수도 있다)
revoke execute on function public.get_reservation_guide(text, text) from public;
revoke execute on function public.submit_service_request(text, uuid, text, text, text) from public;
revoke execute on function public.get_service_request(text, text) from public;
grant execute on function public.get_reservation_guide(text, text) to anon, authenticated;
grant execute on function public.submit_service_request(text, uuid, text, text, text) to anon, authenticated;
grant execute on function public.get_service_request(text, text) to anon, authenticated;

-- 소유 운영자용 RPC
revoke execute on function public.create_reservation(uuid, text, timestamptz, timestamptz)
  from public, anon;
revoke execute on function public.revoke_reservation(uuid) from public, anon;
revoke execute on function public.decide_service_request(uuid, text) from public, anon;
grant execute on function public.create_reservation(uuid, text, timestamptz, timestamptz)
  to authenticated;
grant execute on function public.revoke_reservation(uuid) to authenticated;
grant execute on function public.decide_service_request(uuid, text) to authenticated;

-- 발송 큐 claim/complete와 알림 claim은 service role 전용으로 유지한다.
revoke execute on function public.claim_due_messages(integer)
  from public, anon, authenticated;
revoke execute on function public.complete_scheduled_message(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.claim_due_messages(integer) to service_role;
grant execute on function public.complete_scheduled_message(uuid, boolean, text)
  to service_role;
revoke execute on function public.claim_pending_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;
