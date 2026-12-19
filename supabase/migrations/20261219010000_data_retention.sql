-- Stay Concierge 데이터 보존 자동 정리 (pg_cron)
-- 적용 순서: 20261219000000_cleaning_notification.sql(PR #39) 적용 후
-- 이 파일을 적용한다. 순서를 바꾸면 마이그레이션 이력이 꼬인다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 보존 정책(docs/data-retention.md, 관리자 수동 정리 기준과 동일):
-- - 오류 로그 error_logs: 90일
-- - 감사 로그 audit_logs: 1년(365일). 전체 삭제는 하지 않는다.
-- - 알림 로그 notification_logs 중 발송 완료(sent): 90일
--   대기(pending)·실패(failed)는 재발송 대상이라 지우지 않는다.
-- - 예약 안내 조회 시도 reservation_guide_attempts: 90일
-- - 청소 링크 접근 시도 cleaning_access_attempts: 90일
-- 업무 데이터(요청·사진·퇴실·만족도·부가서비스·예약·청소)는
-- 보존 기간이 법률 검토 후 확정되기 전까지 자동 삭제하지 않는다.
--
-- 실행: pg_cron 작업 stay-concierge-data-retention이 매일 18:20 UTC
-- (다음 날 03:20 KST)에 purge_expired_logs()를 호출한다.
-- 삭제 행위는 감사 로그에 남기지 않는다(감사 로그를 지우는 작업이라
-- 자기 기록이 1년 규칙과 섞인다). 확인은 cron.job_run_details와
-- 함수 반환 건수로 한다.
--
-- pg_cron 확장이 없으면 여기서 생성을 시도한다. 실패하면 전체가
-- 롤백되므로, 대시보드 Database -> Extensions에서 pg_cron을 켠 뒤
-- 다시 적용한다.

create extension if not exists pg_cron;

-- 정리 조회용 인덱스 (기존 속도 제한 인덱스는 선행 컬럼이 달라 재사용 불가)
create index if not exists notification_logs_status_created_idx
  on public.notification_logs (status, created_at);
create index if not exists reservation_guide_attempts_created_idx
  on public.reservation_guide_attempts (created_at);
create index if not exists cleaning_access_attempts_created_idx
  on public.cleaning_access_attempts (created_at);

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

  return jsonb_build_object(
    'error_logs', v_error,
    'audit_logs', v_audit,
    'notification_logs_sent', v_notification,
    'reservation_guide_attempts', v_reservation_attempts,
    'cleaning_access_attempts', v_cleaning_attempts
  );
end;
$$;

comment on function public.purge_expired_logs() is
  '보존 기간이 지난 로그·시도 기록 삭제 (오류 90일, 감사 365일, 발송 완료 알림 90일, 시도 기록 90일). pg_cron 전용.';

-- 스케줄러(소유자)와 관리자 SQL만 실행한다. 앱 역할에는 권한을 주지 않는다.
revoke all on function public.purge_expired_logs() from public, anon, authenticated;

-- 재적용해도 작업이 중복되지 않게 기존 작업을 먼저 지운다.
do $$
begin
  perform cron.unschedule('stay-concierge-data-retention');
exception
  when others then
    null; -- 작업이 아직 없으면 무시한다.
end;
$$;

select cron.schedule(
  'stay-concierge-data-retention',
  '20 18 * * *',
  'select public.purge_expired_logs()'
);
