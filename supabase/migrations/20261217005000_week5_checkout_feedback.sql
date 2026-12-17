-- Stay Concierge LITE 5주차: 퇴실 체크·신고, 만족도, 후기 안내
-- 적용 순서: 20261217004000 적용 후 이 파일을 적용하고, 그 뒤 앱/Edge Function을 배포한다.
-- (앱이 아래 테이블/RPC와 properties.checkout_items·review_url을 호출하므로
--  순서가 바뀌면 퇴실·만족도·숙소 조회가 실패한다)
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- pgcrypto 함수는 extensions 스키마에 있으므로 extensions.로 한정한다.
-- 청소 기능은 수요 확인 후 조건부라 이번 범위에 포함하지 않는다.

-- 숙소별 퇴실 체크 항목과 외부 후기 링크.
-- 체크 항목은 운영자가 편집하고, 후기 링크는 점수와 무관하게 동일하게 안내한다.
alter table public.properties
  add column if not exists checkout_items jsonb not null default
    '["개인 물품을 모두 챙겼어요","쓰레기와 분리수거를 정리했어요","창문을 닫았어요","냉난방을 껐어요","조명을 껐어요","열쇠·카드를 정해진 곳에 반납했어요"]'::jsonb,
  add column if not exists review_url text not null default ''
    check (char_length(review_url) <= 500);

-- 공개(anon) 조회 컬럼 권한: 퇴실 체크 항목과 후기 링크만 추가 공개한다.
grant select (checkout_items, review_url) on public.properties to anon;

-- 퇴실 신고: 운영자 확인 전에는 숙소 상태를 바꾸지 않는다(자동 공실 전환 금지).
create table if not exists public.checkout_reports (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  status text not null default 'reported'
    check (status in ('reported', 'confirmed', 'cancelled')),
  checked_items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(checked_items) = 'array'),
  note text not null default '' check (char_length(note) <= 500),
  ip_hash text,
  idempotency_key text,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text not null default '' check (char_length(cancel_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists checkout_reports_idempotency_idx
  on public.checkout_reports (property_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists checkout_reports_property_status_idx
  on public.checkout_reports (property_id, status, created_at desc);
create index if not exists checkout_reports_rate_idx
  on public.checkout_reports (property_id, ip_hash, created_at desc);

-- 만족도: 익명·미검증 응답. 신원이나 예약 정보는 수집하지 않는다.
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  overall_score integer not null check (overall_score between 1 and 5),
  cleanliness_score integer check (cleanliness_score between 1 and 5),
  guide_score integer check (guide_score between 1 and 5),
  convenience_score integer check (convenience_score between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  ip_hash text,
  idempotency_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists feedback_idempotency_idx
  on public.feedback (property_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists feedback_property_idx
  on public.feedback (property_id, created_at desc);
create index if not exists feedback_rate_idx
  on public.feedback (property_id, ip_hash, created_at desc);

drop trigger if exists checkout_reports_set_updated_at on public.checkout_reports;
create trigger checkout_reports_set_updated_at
  before update on public.checkout_reports
  for each row execute function public.set_updated_at();

-- 알림 로그를 퇴실 신고에도 연결한다(4주차 이메일 알림 재사용).
-- 기존 unique(request_id, event_type, channel)는 그대로 둔다.
-- (submit_guest_request의 on conflict 대상이 이 제약이라 바꾸면 요청 접수가 깨진다.
--  request_id가 null인 퇴실 알림은 unique에서 서로 다른 값으로 취급되므로
--  퇴실 쪽 중복 방지는 아래 부분 unique 인덱스로 따로 건다.)
alter table public.notification_logs
  add column if not exists checkout_report_id uuid
    references public.checkout_reports (id) on delete cascade;
alter table public.notification_logs
  alter column request_id drop not null;
alter table public.notification_logs
  drop constraint if exists notification_logs_source_check;
alter table public.notification_logs
  add constraint notification_logs_source_check
  check ((request_id is null) <> (checkout_report_id is null));
create unique index if not exists notification_logs_checkout_unique_idx
  on public.notification_logs (checkout_report_id, event_type, channel)
  where checkout_report_id is not null;

-- 공개 퇴실 신고: anon 직접 insert를 막고 이 RPC로만 접수한다.
create or replace function public.submit_checkout_report(
  p_slug text,
  p_checked_items jsonb,
  p_note text,
  p_idempotency_key text
)
returns table (report_id uuid, already_exists boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id uuid;
  v_ip_hash text := public.request_ip_hash();
  v_report public.checkout_reports%rowtype;
  v_item text;
begin
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_note, ''))) > 500 then
    raise exception '메모는 500자 이하로 입력해 주세요.';
  end if;
  if p_checked_items is null
     or jsonb_typeof(p_checked_items) <> 'array'
     or jsonb_array_length(p_checked_items) not between 1 and 20 then
    raise exception '퇴실 체크 항목을 하나 이상 확인해 주세요.';
  end if;
  for v_item in select jsonb_array_elements_text(p_checked_items) loop
    if char_length(trim(v_item)) not between 1 and 100 then
      raise exception '체크 항목이 올바르지 않습니다.';
    end if;
  end loop;

  select id into v_property_id
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  select * into v_report
  from public.checkout_reports
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_report.id, true;
    return;
  end if;

  -- 속도 제한: 같은 IP 해시 기준 숙소당 시간당 3건, 숙소 전체 시간당 20건.
  if (
    select count(*) from public.checkout_reports
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception '퇴실 신고가 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.checkout_reports
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception '퇴실 신고가 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  insert into public.checkout_reports
    (property_id, checked_items, note, ip_hash, idempotency_key)
  values
    (v_property_id, p_checked_items, trim(coalesce(p_note, '')),
     v_ip_hash, p_idempotency_key)
  returning * into v_report;

  insert into public.notification_logs
    (checkout_report_id, event_type, channel, status)
  values (v_report.id, 'checkout_report', 'email', 'pending')
  on conflict do nothing;

  return query select v_report.id, false;
end;
$$;

-- 운영자 확인·취소: 본인 숙소만, 신고 접수 상태에서만 전이 가능.
-- 취소는 사유 기록이 필수다. 마스터는 읽기 전용이라 이 RPC로 바꿀 수 없다.
create or replace function public.update_checkout_report(
  p_report_id uuid,
  p_status text,
  p_reason text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report public.checkout_reports%rowtype;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_status not in ('confirmed', 'cancelled') then
    raise exception '퇴실 신고 상태가 올바르지 않습니다.';
  end if;
  if p_status = 'cancelled' then
    perform public.require_reason(p_reason);
  end if;

  select r.* into v_report
  from public.checkout_reports r
  join public.properties p on p.id = r.property_id
  where r.id = p_report_id and p.owner_id = auth.uid()
  for update of r;
  if not found then
    raise exception '퇴실 신고를 찾을 수 없습니다.';
  end if;
  if v_report.status <> 'reported' then
    raise exception '이미 처리된 퇴실 신고입니다.';
  end if;

  update public.checkout_reports
  set status = p_status,
      confirmed_at = case when p_status = 'confirmed' then now() else confirmed_at end,
      cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
      cancel_reason = case when p_status = 'cancelled' then trim(p_reason) else cancel_reason end
  where id = p_report_id;
  return true;
end;
$$;

-- 익명 만족도 제출: 점수 검증과 속도 제한. 중복은 멱등 키 + IP 제한으로 줄인다.
-- 익명이라 같은 사람이 다른 기기/IP로 다시 남기는 것까지는 막을 수 없다.
create or replace function public.submit_feedback(
  p_slug text,
  p_overall_score integer,
  p_cleanliness_score integer,
  p_guide_score integer,
  p_convenience_score integer,
  p_comment text,
  p_idempotency_key text
)
returns table (feedback_id uuid, already_exists boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id uuid;
  v_ip_hash text := public.request_ip_hash();
  v_feedback public.feedback%rowtype;
begin
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;
  if p_overall_score is null or p_overall_score not between 1 and 5 then
    raise exception '전체 만족도를 1~5점으로 선택해 주세요.';
  end if;
  if (p_cleanliness_score is not null and p_cleanliness_score not between 1 and 5)
     or (p_guide_score is not null and p_guide_score not between 1 and 5)
     or (p_convenience_score is not null and p_convenience_score not between 1 and 5) then
    raise exception '항목별 점수는 1~5점으로 선택해 주세요.';
  end if;
  if char_length(trim(coalesce(p_comment, ''))) > 1000 then
    raise exception '의견은 1000자 이하로 입력해 주세요.';
  end if;

  select id into v_property_id
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  select * into v_feedback
  from public.feedback
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_feedback.id, true;
    return;
  end if;

  if (
    select count(*) from public.feedback
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception '만족도 응답이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.';
  end if;
  if (
    select count(*) from public.feedback
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '만족도 응답이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.';
  end if;

  insert into public.feedback
    (property_id, overall_score, cleanliness_score, guide_score,
     convenience_score, comment, ip_hash, idempotency_key)
  values
    (v_property_id, p_overall_score, p_cleanliness_score, p_guide_score,
     p_convenience_score, trim(coalesce(p_comment, '')), v_ip_hash,
     p_idempotency_key)
  returning * into v_feedback;

  return query select v_feedback.id, false;
end;
$$;

-- 알림 claim: 퇴실 신고 알림도 함께 가져온다(반환 컬럼 추가라 재생성).
drop function if exists public.claim_pending_notifications(integer);
create function public.claim_pending_notifications(p_limit integer default 20)
returns table (
  notification_id uuid,
  request_id uuid,
  checkout_report_id uuid,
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
          from public.properties p
          left join public.operator_settings os on os.owner_id = p.owner_id
          where p.id = coalesce(
            (select r.property_id from public.guest_requests r where r.id = n.request_id),
            (select c.property_id from public.checkout_reports c
             where c.id = n.checkout_report_id)
          )
        )
    from candidates c
    where n.id = c.id
    returning n.*
  )
  select
    cl.id,
    cl.request_id,
    cl.checkout_report_id,
    cl.event_type,
    cl.recipient,
    p.name,
    p.public_slug,
    case when cl.event_type = 'checkout_report' then '퇴실 신고' else r.type end,
    case
      when cl.event_type = 'checkout_report' then
        '퇴실 체크: ' || coalesce(
          (select string_agg(item, ', ')
           from jsonb_array_elements_text(co.checked_items) as item),
          ''
        ) || case when co.note <> '' then E'\n메모: ' || co.note else '' end
      else r.body
    end,
    coalesce(r.created_at, co.created_at)
  from claimed cl
  left join public.guest_requests r on r.id = cl.request_id
  left join public.checkout_reports co on co.id = cl.checkout_report_id
  join public.properties p on p.id = coalesce(r.property_id, co.property_id)
  order by cl.created_at;
end;
$$;

-- 알림 재발송: 퇴실 신고 알림도 본인 숙소 건이면 재발송할 수 있다.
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
  left join public.guest_requests r on r.id = n.request_id
  left join public.checkout_reports co on co.id = n.checkout_report_id
  join public.properties p on p.id = coalesce(r.property_id, co.property_id)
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

-- RLS: 운영자는 본인 숙소만, 마스터는 MFA 세션에서 읽기 전용.
-- 마스터 화면에서 퇴실·만족도를 열람하게 되면 감사 로그 기록 RPC를 먼저 붙인다.
alter table public.checkout_reports enable row level security;
alter table public.feedback enable row level security;

drop policy if exists checkout_reports_select_owner_or_master on public.checkout_reports;
create policy checkout_reports_select_owner_or_master
  on public.checkout_reports for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists feedback_select_owner_or_master on public.feedback;
create policy feedback_select_owner_or_master
  on public.feedback for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

grant select on public.checkout_reports to authenticated;
grant select on public.feedback to authenticated;
revoke all on public.checkout_reports from anon;
revoke all on public.feedback from anon;

grant execute on function public.submit_checkout_report(text, jsonb, text, text)
  to anon, authenticated;
grant execute on function public.submit_feedback(text, integer, integer, integer, integer, text, text)
  to anon, authenticated;
grant execute on function public.update_checkout_report(uuid, text, text)
  to authenticated;
revoke execute on function public.update_checkout_report(uuid, text, text) from anon;

revoke execute on function public.claim_pending_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;
