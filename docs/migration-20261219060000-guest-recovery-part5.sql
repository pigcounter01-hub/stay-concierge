-- 20261219060000_guest_recovery_rate_limit.sql 분할 실행 5/5
-- 원본: supabase/migrations/20261219060000_guest_recovery_rate_limit.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다. 권한은 함수·테이블마다 같은 조각에서 적용된다.

begin;
-- ---------------------------------------------------------------------------
-- 8. 재발급 시도 기록 보존 정리: 다른 시도 기록과 같은 90일.
--    본문은 20261219010000 원본에 guest_recovery_attempts만 추가한 것이다.
--    pg_cron 작업(stay-concierge-data-retention)은 그대로 이 함수를 부른다.
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_logs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_error bigint := 0;
  v_audit bigint := 0;
  v_notification bigint := 0;
  v_reservation_attempts bigint := 0;
  v_cleaning_attempts bigint := 0;
  v_recovery_attempts bigint := 0;
begin
  delete from public.error_logs
  where created_at < now() - interval '90 days';
  get diagnostics v_error = row_count;

  delete from public.audit_logs
  where created_at < now() - interval '365 days';
  get diagnostics v_audit = row_count;

  delete from public.notification_logs
  where status = 'sent'
    and created_at < now() - interval '90 days';
  get diagnostics v_notification = row_count;

  delete from public.reservation_guide_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_reservation_attempts = row_count;

  delete from public.cleaning_access_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_cleaning_attempts = row_count;

  delete from public.guest_recovery_attempts
  where created_at < now() - interval '90 days';
  get diagnostics v_recovery_attempts = row_count;

  return jsonb_build_object(
    'error_logs', v_error,
    'audit_logs', v_audit,
    'notification_logs_sent', v_notification,
    'reservation_guide_attempts', v_reservation_attempts,
    'cleaning_access_attempts', v_cleaning_attempts,
    'guest_recovery_attempts', v_recovery_attempts
  );
end;
$$;

comment on function public.purge_expired_logs() is
  '보존 기간이 지난 로그·시도 기록 삭제 (오류 90일, 감사 365일, 발송 완료 알림 90일, 시도 기록 90일). pg_cron 전용.';

-- 스케줄러(소유자)와 관리자 SQL만 실행한다. 앱 역할에는 권한을 주지 않는다.
revoke all on function public.purge_expired_logs() from public, anon, authenticated;

commit;
