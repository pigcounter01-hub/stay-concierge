-- RLS/RPC 통합 검증 스크립트 (psql 전용)
--
-- 실행 방법: 이 디렉터리(supabase/tests)에서 개발 DB에 연결해 실행한다.
--   cd supabase/tests
--   psql "<개발 DB 연결 문자열>" -v ON_ERROR_STOP=1 -f run_all.sql
-- 연결 문자열은 비밀번호를 포함하는 비밀이므로 파일·문서·채팅에
-- 기록하지 않는다. 자세한 절차는 docs/rls-verification.md 참고.
--
-- 절대 운영 DB에서 실행하지 않는다. 각 파일이 자체 트랜잭션으로
-- 롤백해 데이터가 남지 않지만, 테스트 데이터 생성과 역할 전환이
-- 일어나므로 개발 DB 전용이다.
--
-- 전제 조건
-- - 마이그레이션 20261217000000~20261219000000이 모두 적용된 개발 DB.
--   (auth_consent_deletion_test.sql은 07000 적용 후에만 통과한다)
-- - rls_isolation_test.sql은 auth.users에 테스트 사용자 2명이 미리
--   있어야 한다. 파일 안의 UUID(…000a/…000b)를 실제 테스트 사용자
--   UUID로 바꾸거나, 그 UUID로 사용자를 만들어 둔다. 다른 파일들은
--   테스트 사용자를 스스로 만들지만 롤백으로 지워지므로 이 파일의
--   전제를 대신하지 못한다.
-- - week4/week5 테스트는 "대기 중 알림이 정확히 1건"을 전제하므로,
--   개발 DB에 처리되지 않은 pending 알림이 남아 있으면 실패할 수 있다.
--
-- 롤백 확인 (2026-12-17 각 파일 직접 확인)
-- - rls_isolation_test.sql: begin; … rollback; 후 결과 select.
-- - requests_rpc_test.sql: begin; … rollback; 후 결과 select.
-- - week4_master_notifications_test.sql: begin; … rollback; 후 결과 select.
-- - week5_checkout_feedback_test.sql: begin; … rollback; 후 결과 select.
-- - auth_consent_deletion_test.sql: begin; … rollback; (결과 select 없음,
--   오류 없이 끝나면 통과).
-- - competitor_features_test.sql: begin; … rollback; 후 결과 select.
--   claim 확인은 발송 대기 건이 100건을 넘게 쌓인 개발 DB에서는
--   이 파일의 건이 claim 순서에서 밀려 실패할 수 있다.
-- 실패 시: ON_ERROR_STOP=1이면 첫 실패에서 psql이 멈추고, 열려 있던
-- 트랜잭션은 연결 종료와 함께 롤백된다. 실패한 파일과 FAIL 메시지를
-- 기록하고 docs/rls-verification.md의 조치 절차를 따른다.

\echo '== 1/16 rls_isolation_test.sql (운영자 A/B 격리, 역할 상승 차단) =='
\i rls_isolation_test.sql

\echo '== 2/16 requests_rpc_test.sql (공개 접수, 멱등, 토큰, 타 운영자 차단) =='
\i requests_rpc_test.sql

\echo '== 3/16 week4_master_notifications_test.sql (알림 claim/재발송, 마스터 MFA, 감사 로그) =='
\i week4_master_notifications_test.sql

\echo '== 4/16 week5_checkout_feedback_test.sql (퇴실 신고, 만족도, 퇴실 알림) =='
\i week5_checkout_feedback_test.sql

\echo '== 5/16 auth_consent_deletion_test.sql (동의 기록, 탈퇴 준비/익명화, 권한) =='
\i auth_consent_deletion_test.sql

\echo '== 6/16 ops_safety_global_test.sql (오류 로그, 정지, 동영상, 스팸 규칙) =='
\i ops_safety_global_test.sql

\echo '== 7/16 guide_photo_upload_test.sql (안내 사진 버킷·경로·정지·탈퇴 경로) =='
\i guide_photo_upload_test.sql

\echo '== 8/16 cover_photo_upload_test.sql (대표사진 경로·정지·탈퇴 경로) =='
\i cover_photo_upload_test.sql

\echo '== 9/16 competitor_features_test.sql (와이파이·주변 장소·예약 안내·부가서비스·발송 큐·번역) =='
\i competitor_features_test.sql

\echo '== 10/16 board_cover_places_test.sql (주변 장소 20곳, 대표사진 5장·동기화·탈퇴 경로) =='
\i board_cover_places_test.sql

\echo '== 11/16 master_log_purge_test.sql (로그 정리, 전체 숙소·요청 목록, MFA 차단) =='
\i master_log_purge_test.sql

\echo '== 12/16 property_basics_test.sql (숙소 기본 정보 공개 정책·anon 차단) =='
\i property_basics_test.sql

\echo '== 13/16 public_rls_request_fix_test.sql (anon 공개 조회 5종, 도움 요청 접수) =='
\i public_rls_request_fix_test.sql

\echo '== 14/16 request_photo_upload_fix_test.sql (anon 요청 사진 업로드 정책) =='
\i request_photo_upload_fix_test.sql

\echo '== 15/16 cleaning_test.sql (청소 링크·제출 후 차단·반려 재개·사진 정책) =='
\i cleaning_test.sql

\echo '== 16/16 cleaning_notification_test.sql (청소 완료 알림 기록·claim·재제출·재발송) =='
\i cleaning_notification_test.sql

\echo '== 통합 검증 완료: 위 16개 파일이 모두 오류 없이 끝났으면 통과 =='
