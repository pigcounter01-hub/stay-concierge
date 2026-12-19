-- 데이터 보존 자동 정리(purge_expired_logs) 검증
-- 실행 조건: 20261219010000_data_retention.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- run_all.sql 등록은 PR #39 병합 후(16개 -> 17개)에 한다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'retention-operator@example.invalid', '{}'::jsonb);

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values ('00000000-0000-0000-0000-0000000000f2',
        '00000000-0000-0000-0000-0000000000f1',
        '보존 테스트 숙소', '원룸', 'retention-test', true, true);

insert into public.guest_requests (id, property_id, type, body, status, token_hash)
values ('00000000-0000-0000-0000-0000000000f3',
        '00000000-0000-0000-0000-0000000000f2',
        '시설', '보존 테스트 요청', 'received', repeat('b', 64));

-- 기간을 넘긴 행과 넘기지 않은 행을 섞어 넣는다.
insert into public.error_logs (event_type, message, created_at) values
  ('window_error', 'retention old error', now() - interval '91 days'),
  ('window_error', 'retention recent error', now() - interval '89 days');
insert into public.audit_logs (actor_id, action, created_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'view_operator', now() - interval '366 days'),
  ('00000000-0000-0000-0000-0000000000f1', 'view_operator', now() - interval '364 days');
insert into public.notification_logs (request_id, event_type, channel, status, created_at) values
  ('00000000-0000-0000-0000-0000000000f3', 'retention_sent_old', 'email', 'sent', now() - interval '91 days'),
  ('00000000-0000-0000-0000-0000000000f3', 'retention_sent_recent', 'email', 'sent', now()),
  ('00000000-0000-0000-0000-0000000000f3', 'retention_failed_old', 'email', 'failed', now() - interval '91 days'),
  ('00000000-0000-0000-0000-0000000000f3', 'retention_pending_old', 'email', 'pending', now() - interval '91 days');
insert into public.reservation_guide_attempts (slug, ip_hash, success, created_at) values
  ('retention-test', 'old', false, now() - interval '91 days'),
  ('retention-test', 'recent', false, now());
insert into public.cleaning_access_attempts (ip_hash, success, created_at) values
  ('retention-old', false, now() - interval '91 days'),
  ('retention-recent', false, now());

do $$
declare
  v_result jsonb;
begin
  v_result := public.purge_expired_logs();

  if (v_result ->> 'error_logs')::bigint < 1
     or (v_result ->> 'audit_logs')::bigint < 1
     or (v_result ->> 'notification_logs_sent')::bigint < 1
     or (v_result ->> 'reservation_guide_attempts')::bigint < 1
     or (v_result ->> 'cleaning_access_attempts')::bigint < 1 then
    raise exception 'FAIL: 종류별 삭제 건수가 맞지 않습니다: %', v_result;
  end if;

  if exists (select 1 from public.error_logs where message = 'retention old error')
     or not exists (select 1 from public.error_logs where message = 'retention recent error') then
    raise exception 'FAIL: 오류 로그 90일 경계가 맞지 않습니다.';
  end if;

  if exists (
       select 1 from public.audit_logs
       where actor_id = '00000000-0000-0000-0000-0000000000f1'
         and created_at < now() - interval '365 days'
     )
     or not exists (
       select 1 from public.audit_logs
       where actor_id = '00000000-0000-0000-0000-0000000000f1'
         and created_at >= now() - interval '365 days'
     ) then
    raise exception 'FAIL: 감사 로그 1년 경계가 맞지 않습니다.';
  end if;

  -- 발송 완료만 지우고 대기·실패는 오래돼도 남긴다.
  if exists (select 1 from public.notification_logs where event_type = 'retention_sent_old')
     or not exists (select 1 from public.notification_logs where event_type = 'retention_sent_recent')
     or not exists (select 1 from public.notification_logs where event_type = 'retention_failed_old')
     or not exists (select 1 from public.notification_logs where event_type = 'retention_pending_old') then
    raise exception 'FAIL: 알림 로그 정리 범위가 맞지 않습니다.';
  end if;

  if exists (select 1 from public.reservation_guide_attempts where ip_hash = 'old')
     or not exists (select 1 from public.reservation_guide_attempts where ip_hash = 'recent')
     or exists (select 1 from public.cleaning_access_attempts where ip_hash = 'retention-old')
     or not exists (select 1 from public.cleaning_access_attempts where ip_hash = 'retention-recent') then
    raise exception 'FAIL: 시도 기록 90일 경계가 맞지 않습니다.';
  end if;

  -- 업무 데이터는 건드리지 않는다.
  if not exists (select 1 from public.guest_requests
                 where id = '00000000-0000-0000-0000-0000000000f3') then
    raise exception 'FAIL: 도움 요청이 자동 삭제됐습니다.';
  end if;

  -- cron 작업이 등록돼 있어야 한다.
  if not exists (
    select 1 from cron.job
    where jobname = 'stay-concierge-data-retention' and active
  ) then
    raise exception 'FAIL: pg_cron 작업이 등록되지 않았습니다.';
  end if;
end $$;

-- 앱 역할(authenticated)로는 실행할 수 없어야 한다.
set local role authenticated;
do $$
begin
  begin
    perform public.purge_expired_logs();
    raise exception 'FAIL: authenticated 역할의 자동 정리 실행이 허용됐습니다.';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
reset role;

rollback;

select 'data_retention_test 통과' as result;
