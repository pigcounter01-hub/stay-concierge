-- 청소 완료 제출 알림(20261219000000) 검증 스크립트
-- 실행 조건: 20261219000000_cleaning_notification.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 합격 기준: 제출 시 알림 pending 기록, claim 수신처·본문(연락처 제외),
--   반려 후 재제출 시 같은 기록 pending 복귀, 타 운영자 조회 차단, 재발송.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'clean-notify-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000e2', 'clean-notify-b@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-0000000000e1',
   '청소 알림 숙소', '원룸', 'clean-notify-room', true, true);

insert into public.operator_settings
  (owner_id, notification_email, email_notifications_enabled)
values
  ('00000000-0000-0000-0000-0000000000e1', 'host@example.invalid', true);

create temp table cleaning_notify_ctx (key text primary key, value text);
grant all on cleaning_notify_ctx to anon, authenticated, service_role;

-- 운영자 A: 일정 등록 + 링크 발급
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_job uuid;
  v_link record;
begin
  v_job := public.create_cleaning_job(
    '00000000-0000-0000-0000-0000000000f1',
    now() + interval '1 day', '김청소', '010-1111-2222', '',
    '["침구 교체"]'::jsonb, false, false);
  insert into cleaning_notify_ctx values ('job', v_job::text);
  select * into v_link from public.issue_cleaning_link(v_job, null);
  insert into cleaning_notify_ctx values ('token', v_link.token);
end $$;
reset role;

-- 담당자(anon): 완료 제출하면 알림 기록이 pending으로 쌓인다
set local role anon;
do $$
declare
  v_token text := (select value from cleaning_notify_ctx where key = 'token');
begin
  if not public.submit_cleaning_job(
    v_token, '[{"label":"침구 교체","done":true}]'::jsonb, '완료했어요') then
    raise exception 'FAIL: 완료 제출이 실패했습니다';
  end if;
end $$;
reset role;

do $$
declare
  v_job uuid := (select value::uuid from cleaning_notify_ctx where key = 'job');
  v_log record;
begin
  select * into v_log from public.notification_logs
  where cleaning_job_id = v_job;
  if not found or v_log.event_type <> 'cleaning_submitted'
     or v_log.channel <> 'email' or v_log.status <> 'pending' then
    raise exception 'FAIL: 청소 알림 기록이 pending으로 쌓이지 않았습니다: %', v_log;
  end if;
  insert into cleaning_notify_ctx values ('log', v_log.id::text);
end $$;

-- 워커(service_role): claim하면 수신처·제목 유형·본문이 채워지고 연락처는 없다
set local role service_role;
do $$
declare
  v_log uuid := (select value::uuid from cleaning_notify_ctx where key = 'log');
  v_claimed record;
begin
  select * into v_claimed
  from public.claim_pending_notifications(100)
  where notification_id = v_log;
  if not found then
    raise exception 'FAIL: 청소 알림이 claim되지 않았습니다';
  end if;
  if v_claimed.recipient <> 'host@example.invalid'
     or v_claimed.request_type <> '청소 완료 제출'
     or v_claimed.request_body not like '%김청소%'
     or v_claimed.request_body like '%010-1111-2222%' then
    raise exception 'FAIL: claim 내용이 올바르지 않습니다: %', v_claimed;
  end if;
  if not public.complete_notification(v_log, true, 'provider-test', null) then
    raise exception 'FAIL: 알림 완료 기록이 실패했습니다';
  end if;
end $$;
reset role;

-- 운영자 A: 반려 후 담당자 재제출하면 같은 기록이 pending으로 돌아온다
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_job uuid := (select value::uuid from cleaning_notify_ctx where key = 'job');
begin
  if not public.review_cleaning_job(v_job, 'rejected', '욕실 다시 해주세요') then
    raise exception 'FAIL: 반려가 실패했습니다';
  end if;
  -- 본인 숙소 알림은 조회된다
  if (select count(*) from public.notification_logs
      where cleaning_job_id = v_job) <> 1 then
    raise exception 'FAIL: 운영자가 자기 청소 알림을 조회하지 못했습니다';
  end if;
end $$;
reset role;

set local role anon;
do $$
declare
  v_token text := (select value from cleaning_notify_ctx where key = 'token');
begin
  if not public.submit_cleaning_job(
    v_token, '[{"label":"침구 교체","done":true}]'::jsonb, '다시 했어요') then
    raise exception 'FAIL: 재제출이 실패했습니다';
  end if;
end $$;
reset role;

do $$
declare
  v_job uuid := (select value::uuid from cleaning_notify_ctx where key = 'job');
begin
  if (select count(*) from public.notification_logs
      where cleaning_job_id = v_job and status = 'pending') <> 1 then
    raise exception 'FAIL: 재제출 알림이 pending으로 돌아오지 않았습니다';
  end if;
  -- 실패 상태로 만들어 재발송 경로를 확인한다
  update public.notification_logs
  set status = 'failed', error_message = 'test'
  where cleaning_job_id = v_job;
end $$;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_log uuid := (select value::uuid from cleaning_notify_ctx where key = 'log');
begin
  if not public.retry_notification(v_log, '') then
    raise exception 'FAIL: 청소 알림 재발송이 실패했습니다';
  end if;
  if (select status from public.notification_logs where id = v_log) <> 'pending' then
    raise exception 'FAIL: 재발송 후 pending이 아닙니다';
  end if;
end $$;
reset role;

-- 운영자 B: 타 운영자 청소 알림 조회 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_job uuid := (select value::uuid from cleaning_notify_ctx where key = 'job');
begin
  if (select count(*) from public.notification_logs
      where cleaning_job_id = v_job) <> 0 then
    raise exception 'FAIL: 타 운영자가 청소 알림을 조회했습니다';
  end if;
end $$;
reset role;

select 'cleaning_notification_test 통과' as result;

rollback;
