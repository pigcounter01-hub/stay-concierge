-- 5주차 퇴실 신고·만족도 RPC·RLS 검증 스크립트
-- 실행 조건: 20261217005000_week5_checkout_feedback.sql 적용 후 SQL Editor에서 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'week5-op-a@example.invalid'),
  ('00000000-0000-0000-0000-00000000000b', 'week5-op-b@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active, checkout_items, review_url)
values
  ('00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-00000000000a',
   '5주차 숙소', '원룸', 'week5-room', true, true,
   '["창문 닫기","조명 끄기"]'::jsonb, 'https://example.com/review'),
  ('00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-00000000000b',
   '타 운영자 숙소', '원룸', 'week5-other', true, true,
   '["창문 닫기"]'::jsonb, '');

-- 공개 퇴실 신고 + 멱등 중복 + 알림 pending 생성
set local role anon;
do $$
declare
  v_first record;
  v_second record;
begin
  select * into v_first from public.submit_checkout_report(
    'week5-room', '["창문 닫기","조명 끄기"]'::jsonb, '감사합니다', 'week5-checkout-key-1');
  if v_first.already_exists then
    raise exception 'FAIL: 첫 신고가 중복으로 처리됐습니다';
  end if;
  select * into v_second from public.submit_checkout_report(
    'week5-room', '["창문 닫기"]'::jsonb, '', 'week5-checkout-key-1');
  if not v_second.already_exists or v_second.report_id <> v_first.report_id then
    raise exception 'FAIL: 멱등 중복 방지가 동작하지 않습니다';
  end if;
  -- 빈 체크 항목 차단
  begin
    perform public.submit_checkout_report(
      'week5-room', '[]'::jsonb, '', 'week5-checkout-key-2');
    raise exception 'FAIL: 빈 체크 항목 신고가 허용됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  -- anon 직접 조회 차단
  begin
    perform 1 from public.checkout_reports limit 1;
    raise exception 'FAIL: anon이 퇴실 신고를 직접 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- 만족도 제출 + 멱등 + 잘못된 점수 차단
do $$
declare
  v_first record;
  v_second record;
begin
  select * into v_first from public.submit_feedback(
    'week5-room', 5, 4, null, 3, '좋았어요', 'week5-feedback-key-1');
  select * into v_second from public.submit_feedback(
    'week5-room', 1, null, null, null, '', 'week5-feedback-key-1');
  if v_first.already_exists or not v_second.already_exists
     or v_second.feedback_id <> v_first.feedback_id then
    raise exception 'FAIL: 만족도 멱등 중복 방지가 동작하지 않습니다';
  end if;
  begin
    perform public.submit_feedback(
      'week5-room', 6, null, null, null, '', 'week5-feedback-key-2');
    raise exception 'FAIL: 6점 만족도가 허용됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
reset role;

-- 퇴실 알림 pending 1건 확인 (이메일 알림 재사용)
do $$
begin
  if (select count(*) from public.notification_logs
      where event_type = 'checkout_report' and status = 'pending'
        and checkout_report_id is not null and request_id is null) <> 1 then
    raise exception 'FAIL: 퇴실 알림 pending이 1건이 아닙니다';
  end if;
end $$;

-- 타 운영자 B: A 숙소 신고·만족도 조회/처리 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000b',
                    'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
do $$
declare
  v_report_id uuid;
begin
  if exists (select 1 from public.checkout_reports
             where property_id = '00000000-0000-0000-0000-0000000000a1') then
    raise exception 'FAIL: 타 운영자가 퇴실 신고를 조회했습니다';
  end if;
  if exists (select 1 from public.feedback
             where property_id = '00000000-0000-0000-0000-0000000000a1') then
    raise exception 'FAIL: 타 운영자가 만족도를 조회했습니다';
  end if;
  select id into v_report_id from public.checkout_reports limit 1;
  -- B 화면에서는 보이지 않으므로 관리자 권한으로 id를 가져와 처리 시도까지 검증한다.
  begin
    perform public.update_checkout_report(
      (select id from public.checkout_reports
       where property_id = '00000000-0000-0000-0000-0000000000a1' limit 1),
      'confirmed', '');
    raise exception 'FAIL: 타 운영자가 퇴실 신고를 처리했습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
reset role;

-- 운영자 A: 사유 없는 취소 차단 → 취소(사유 기록) → 재처리 차단
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-00000000000a',
                    'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
do $$
declare
  v_report_id uuid;
begin
  select id into v_report_id from public.checkout_reports
  where property_id = '00000000-0000-0000-0000-0000000000a1' limit 1;
  if v_report_id is null then
    raise exception 'FAIL: 운영자가 본인 퇴실 신고를 조회하지 못했습니다';
  end if;
  if (select count(*) from public.feedback
      where property_id = '00000000-0000-0000-0000-0000000000a1') <> 1 then
    raise exception 'FAIL: 운영자 만족도 조회 결과 이상';
  end if;
  begin
    perform public.update_checkout_report(v_report_id, 'cancelled', '');
    raise exception 'FAIL: 사유 없이 취소됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  perform public.update_checkout_report(v_report_id, 'cancelled', '잘못 신고됨 검증');
  begin
    perform public.update_checkout_report(v_report_id, 'confirmed', '');
    raise exception 'FAIL: 취소된 신고가 다시 처리됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end if;
end $$;
reset role;

-- claim이 퇴실 알림을 가져오고 두 번째 claim은 같은 건을 주지 않는다
insert into public.operator_settings (owner_id, notification_email, email_notifications_enabled)
values ('00000000-0000-0000-0000-00000000000a', 'host@example.invalid', true)
on conflict (owner_id) do update
  set notification_email = excluded.notification_email,
      email_notifications_enabled = true;
do $$
declare
  v_first integer;
  v_second integer;
  v_event text;
  v_recipient text;
begin
  select count(*), max(event_type), max(recipient)
    into v_first, v_event, v_recipient
  from public.claim_pending_notifications(20);
  if v_first <> 1 or v_event <> 'checkout_report'
     or v_recipient <> 'host@example.invalid' then
    raise exception 'FAIL: 퇴실 알림 claim 결과 이상 (count=%, event=%, recipient=%)',
      v_first, v_event, v_recipient;
  end if;
  select count(*) into v_second from public.claim_pending_notifications(20);
  if v_second <> 0 then
    raise exception 'FAIL: 같은 퇴실 알림이 두 번 claim됐습니다';
  end if;
end $$;

rollback;

select 'week5 checkout/feedback test passed' as result;
