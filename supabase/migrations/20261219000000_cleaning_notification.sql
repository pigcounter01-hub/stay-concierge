-- Stay Concierge LITE 청소 완료 제출 이메일 알림
-- 적용 순서: 20261218050000(청소)까지 적용된 DB에 이 파일을 적용한 뒤,
--   send-notifications Edge Function(청소 이벤트 제목 포함 버전)을 배포한다.
--   앱의 청소 알림 상태 표시는 이 마이그레이션 적용 후에만 동작하고,
--   적용 전에는 조회 실패를 흡수해 표시만 빠진다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- 재실행 안전: add column if not exists, create or replace,
--   drop policy if exists + create policy, revoke/grant 반복 가능.
--   전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
--
-- 동작
-- - 담당자가 청소를 완료 제출(submit_cleaning_job)하면 운영자 이메일 알림
--   기록(notification_logs, event_type='cleaning_submitted')이 pending으로 쌓인다.
-- - 반려 후 재제출하면 기존 기록이 sent/failed일 때 pending으로 되돌려
--   다시 알린다. pending/sending이면 그대로 둔다(중복 알림 방지).
-- - claim/retry/조회 정책은 기존 도움 요청·퇴실·부가서비스와 같은 기준으로 넓힌다.
-- - 알림 본문에 담당자 연락처는 넣지 않는다(이름·예정 시각·메모만).

begin;

-- ---------------------------------------------------------------------------
-- 1. 알림 로그를 청소 업무에도 연결
-- ---------------------------------------------------------------------------
alter table public.notification_logs
  add column if not exists cleaning_job_id uuid
    references public.cleaning_jobs (id) on delete cascade;
alter table public.notification_logs
  drop constraint if exists notification_logs_source_check;
alter table public.notification_logs
  add constraint notification_logs_source_check
  check (
    (request_id is not null)::integer
    + (checkout_report_id is not null)::integer
    + (service_request_id is not null)::integer
    + (cleaning_job_id is not null)::integer = 1
  );
create unique index if not exists notification_logs_cleaning_unique_idx
  on public.notification_logs (cleaning_job_id, event_type, channel)
  where cleaning_job_id is not null;

-- ---------------------------------------------------------------------------
-- 2. 청소 완료 제출 시 알림 기록 (기존 submit_cleaning_job에 기록만 추가)
-- ---------------------------------------------------------------------------
create or replace function public.submit_cleaning_job(
  p_token text,
  p_checklist jsonb,
  p_memo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_checklist jsonb;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if char_length(trim(coalesce(p_memo, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  v_checklist := public.cleaning_assert_same_items(v_job.checklist, p_checklist);
  if exists (
    select 1 from jsonb_array_elements(v_checklist) as item
    where coalesce((item ->> 'done')::boolean, false) = false
  ) then
    raise exception '체크리스트를 모두 완료한 뒤 제출해 주세요.';
  end if;

  update public.cleaning_jobs
  set checklist = v_checklist,
      cleaner_memo = trim(coalesce(p_memo, '')),
      status = 'submitted',
      started_at = coalesce(started_at, now()),
      submitted_at = now(),
      reviewed_at = null,
      review_reason = ''
  where id = v_job.id;

  perform public.cleaning_log_event(v_job.id, 'cleaner', 'submitted', '');

  -- 운영자 이메일 알림 기록. 재제출이면 끝난 기록을 다시 대기로 되돌린다.
  insert into public.notification_logs
    (cleaning_job_id, event_type, channel, status)
  values (v_job.id, 'cleaning_submitted', 'email', 'pending')
  on conflict (cleaning_job_id, event_type, channel)
    where cleaning_job_id is not null
  do update set
    status = 'pending',
    claimed_at = null,
    error_message = null,
    provider_id = null,
    sent_at = null
  where public.notification_logs.status in ('sent', 'failed');

  return true;
end;
$$;

revoke execute on function public.submit_cleaning_job(text, jsonb, text) from public;
grant execute on function public.submit_cleaning_job(text, jsonb, text)
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. 알림 claim: 청소 알림도 함께 가져온다(반환 컬럼은 기존과 동일).
-- ---------------------------------------------------------------------------
create or replace function public.claim_pending_notifications(p_limit integer default 20)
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
             where c.id = n.checkout_report_id),
            (select s.property_id from public.service_requests s
             where s.id = n.service_request_id),
            (select cj.property_id from public.cleaning_jobs cj
             where cj.id = n.cleaning_job_id)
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
    case
      when cl.event_type = 'checkout_report' then '퇴실 신고'
      when cl.event_type = 'service_request' then '부가서비스 신청'
      when cl.event_type = 'cleaning_submitted' then '청소 완료 제출'
      else r.type
    end,
    case
      when cl.event_type = 'checkout_report' then
        '퇴실 체크: ' || coalesce(
          (select string_agg(item, ', ')
           from jsonb_array_elements_text(co.checked_items) as item),
          ''
        ) || case when co.note <> '' then E'\n메모: ' || co.note else '' end
      when cl.event_type = 'service_request' then
        coalesce(si.name, '부가서비스')
        || ' 신청 (' || coalesce(sr.guest_label, '') || ')'
        || case when coalesce(sr.note, '') <> '' then E'\n메모: ' || sr.note else '' end
      when cl.event_type = 'cleaning_submitted' then
        '담당자: ' || coalesce(nullif(cj.assignee_name, ''), '미지정')
        || E'\n예정 시각: ' || to_char(cj.scheduled_at, 'YYYY-MM-DD HH24:MI')
        || case when coalesce(cj.cleaner_memo, '') <> ''
             then E'\n메모: ' || cj.cleaner_memo else '' end
      else r.body
    end,
    coalesce(r.created_at, co.created_at, sr.created_at, cj.submitted_at, cl.created_at)
  from claimed cl
  left join public.guest_requests r on r.id = cl.request_id
  left join public.checkout_reports co on co.id = cl.checkout_report_id
  left join public.service_requests sr on sr.id = cl.service_request_id
  left join public.service_items si on si.id = sr.service_item_id
  left join public.cleaning_jobs cj on cj.id = cl.cleaning_job_id
  join public.properties p
    on p.id = coalesce(r.property_id, co.property_id, sr.property_id, cj.property_id)
  order by cl.created_at;
end;
$$;

revoke execute on function public.claim_pending_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_pending_notifications(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. 알림 재발송: 청소 알림도 본인 숙소 건이면 재발송할 수 있다.
-- ---------------------------------------------------------------------------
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
  left join public.service_requests sr on sr.id = n.service_request_id
  left join public.cleaning_jobs cj on cj.id = n.cleaning_job_id
  join public.properties p
    on p.id = coalesce(r.property_id, co.property_id, sr.property_id, cj.property_id)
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

revoke execute on function public.retry_notification(uuid, text) from public, anon;
grant execute on function public.retry_notification(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 알림 로그 조회 정책: 청소 알림도 본인 숙소 건이면 볼 수 있게 넓힌다.
-- ---------------------------------------------------------------------------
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
    or exists (
      select 1
      from public.cleaning_jobs cj
      join public.properties p on p.id = cj.property_id
      where cj.id = cleaning_job_id and p.owner_id = auth.uid()
    )
  );

commit;
