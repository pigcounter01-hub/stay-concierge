-- 4주차 마스터/알림 RPC·RLS 검증 스크립트
-- 실행 조건: 20261217004000_week4_master_notifications.sql 적용 후 SQL Editor에서 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 주의: claim/complete는 service role 전용이라 SQL Editor(관리자 권한)에서만 직접 호출한다.

begin;

-- 테스트 운영자 + 마스터 (가입 트리거가 profiles/subscriptions 생성)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'week4-op@example.invalid'),
  ('00000000-0000-0000-0000-00000000000m', 'week4-master@example.invalid');
update public.profiles set role = 'master'
where id = '00000000-0000-0000-0000-00000000000m';

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values ('00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-00000000000a',
        '4주차 숙소', '원룸', 'week4-room', true, true);
insert into public.operator_settings (owner_id, notification_email, email_notifications_enabled)
values ('00000000-0000-0000-0000-00000000000a', 'host@example.invalid', true);

-- 공개 접수로 pending 알림 생성
set local role anon;
select request_id from public.submit_guest_request(
  'week4-room', '시설', '온수가 안 나와요', 'week4-idem-key-1');
reset role;

-- claim: 한 번만 가져가고, 두 번째 claim은 같은 건을 다시 주지 않는다(중복 방지)
do $$
declare
  v_first integer;
  v_second integer;
  v_recipient text;
begin
  select count(*), max(recipient) into v_first, v_recipient
  from public.claim_pending_notifications(20);
  if v_first <> 1 or v_recipient <> 'host@example.invalid' then
    raise exception 'FAIL: claim 결과 이상 (count=%, recipient=%)', v_first, v_recipient;
  end if;
  select count(*) into v_second from public.claim_pending_notifications(20);
  if v_second <> 0 then
    raise exception 'FAIL: 같은 알림이 두 번 claim됐습니다';
  end if;
end $$;

-- 발송 실패 기록 후 운영자 재발송 → 다시 pending
select public.complete_notification(id, false, null, 'email_not_configured: 테스트')
from public.notification_logs limit 1;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
select public.retry_notification(id, '') from public.notification_logs limit 1;
do $$
begin
  if not exists (select 1 from public.notification_logs where status = 'pending') then
    raise exception 'FAIL: 재발송 후 pending이 아닙니다';
  end if;
  -- 일반 운영자는 마스터 목록을 볼 수 없다
  begin
    perform public.master_list_operators('', '');
    raise exception 'FAIL: 운영자가 마스터 목록을 조회했습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
reset role;

-- 마스터라도 MFA(aal1) 미충족이면 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000m',
                    'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.master_list_operators('', '');
    raise exception 'FAIL: MFA 없이 마스터 목록이 조회됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm not like '%MFA%' then raise; end if;
  end;
end $$;
reset role;

-- 마스터 + aal2: 목록·상세·사유 없는 수정 차단·구독 변경·감사 로그
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000m',
                    'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.master_list_operators('week4-op', '')) <> 1 then
    raise exception 'FAIL: 마스터 운영자 검색 결과 이상';
  end if;
  perform public.master_get_operator(
    '00000000-0000-0000-0000-00000000000a', '검증 열람');
  begin
    perform public.master_update_subscription(
      '00000000-0000-0000-0000-00000000000a', 'ACTIVE', 5, null, '');
    raise exception 'FAIL: 사유 없이 구독이 변경됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  perform public.master_update_subscription(
    '00000000-0000-0000-0000-00000000000a', 'ACTIVE', 5,
    now() + interval '30 days', '파일럿 유료 전환 검증');
  if (select count(*) from public.master_list_audit_logs(100)) < 2 then
    raise exception 'FAIL: 감사 로그가 남지 않았습니다';
  end if;
  -- 감사 로그 임의 삭제 차단
  begin
    delete from public.audit_logs;
    raise exception 'FAIL: 감사 로그가 삭제됐습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

rollback;

select '4주차 마스터/알림 테스트 통과' as result;
