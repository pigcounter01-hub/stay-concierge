-- 엣지 케이스 보완(20261219050000) 검증 스크립트
-- 실행 조건: 20261219050000_edge_case_fixes.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 합격 기준: 확인 링크 재발급(소유자만·옛 토큰 무효), 자동 마감(긴급/물품),
--   후기 동시 공개(상대 작성 전 비공개·양쪽 작성 시 공개·14일 경과 공개),
--   노쇼 신고(당사자만·중복 금지·3회 쓰기 제한·조회 유지),
--   신고 누적 자동 정지(임계값 관리자 변경·MFA), 약관 재동의,
--   내 데이터 내보내기(토큰 해시·비밀번호 제외).

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'edge-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000a2', 'edge-b@example.invalid'),
  ('00000000-0000-0000-0000-0000000000a3', 'edge-c@example.invalid'),
  ('00000000-0000-0000-0000-0000000000a4', 'edge-d@example.invalid'),
  ('00000000-0000-0000-0000-0000000000a5', 'edge-master@example.invalid');

update public.profiles set role = 'master'
where id = '00000000-0000-0000-0000-0000000000a5';

-- A·B·C·D 모두 발행 숙소 보유(인증 운영자)
insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active,
   wifi_password, door_code)
values
  ('00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-0000000000a1',
   '엣지 테스트 A', '원룸', 'edge-test-a', true, true,
   'SECRETWIFI', '9999#'),
  ('00000000-0000-0000-0000-0000000000b2',
   '00000000-0000-0000-0000-0000000000a2',
   '엣지 테스트 B', '원룸', 'edge-test-b', true, true, '', ''),
  ('00000000-0000-0000-0000-0000000000b3',
   '00000000-0000-0000-0000-0000000000a3',
   '엣지 테스트 C', '원룸', 'edge-test-c', true, true, '', ''),
  ('00000000-0000-0000-0000-0000000000b4',
   '00000000-0000-0000-0000-0000000000a4',
   '엣지 테스트 D', '원룸', 'edge-test-d', true, true, '', '');

create temp table edge_ctx (key text primary key, value text);
grant all on edge_ctx to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. 확인 링크 재발급: 만료·폐기된 요청을 소유자가 재발급하면 옛 토큰 무효
-- ---------------------------------------------------------------------------
insert into public.guest_requests
  (id, property_id, type, body, status, token_hash, expires_at, revoked_at)
values
  ('00000000-0000-0000-0000-0000000000c1',
   '00000000-0000-0000-0000-0000000000b1',
   '시설', '엣지 테스트 요청', 'received',
   encode(extensions.digest('old-edge-token', 'sha256'), 'hex'),
   now() - interval '1 day', now() - interval '1 day');

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_token text;
  v_expires timestamptz;
begin
  select token, expires_at into v_token, v_expires
  from public.reissue_request_token(
    '00000000-0000-0000-0000-0000000000c1');
  if char_length(coalesce(v_token, '')) <> 64
     or v_expires < now() + interval '29 days' then
    raise exception 'FAIL: 재발급 토큰·만료가 올바르지 않음';
  end if;
  if public.get_guest_request('old-edge-token') is not null then
    raise exception 'FAIL: 옛 토큰이 여전히 유효함';
  end if;
  if public.get_guest_request(v_token) is null then
    raise exception 'FAIL: 새 토큰으로 조회되지 않음';
  end if;
  insert into edge_ctx values ('new_token', v_token);
end;
$$;

-- B(타 운영자)는 재발급할 수 없다.
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
begin
  begin
    perform public.reissue_request_token(
      '00000000-0000-0000-0000-0000000000c1');
    raise exception 'FAIL: 타 운영자 재발급이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

reset role;
do $$
begin
  if not exists (
    select 1 from public.request_events
    where request_id = '00000000-0000-0000-0000-0000000000c1'
      and actor_type = 'operator' and message = '확인 링크 재발급'
  ) then
    raise exception 'FAIL: 재발급 이벤트가 기록되지 않음';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. 자동 마감: 마감 지난 긴급 글 + 30일 지난 물품 글만 종료
-- ---------------------------------------------------------------------------
insert into public.community_help_posts
  (id, author_id, property_id, category, region, description, reward_krw,
   deadline_at, exact_address, contact_phone, status)
values
  ('00000000-0000-0000-0000-0000000000c2',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'other', '서울 마포구', '마감 지난 긴급 도움 글입니다.', 50000,
   now() - interval '1 hour', '연남로 1길 1', '010-1111-1111', 'open'),
  ('00000000-0000-0000-0000-0000000000c3',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'other', '서울 마포구', '아직 마감 전인 긴급 도움 글입니다.', 50000,
   now() + interval '1 day', '연남로 1길 1', '010-1111-1111', 'open');
insert into public.community_help_applications
  (post_id, applicant_id, eta_minutes, contact_phone, status)
values
  ('00000000-0000-0000-0000-0000000000c2',
   '00000000-0000-0000-0000-0000000000a2', 30, '010-2222-2222', 'pending');

insert into public.community_market_posts
  (id, author_id, property_id, kind, category, condition, title, region,
   exact_address, contact_phone, status, created_at)
values
  ('00000000-0000-0000-0000-0000000000c4',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'free', 'other', 'used', '오래된 나눔 글', '서울 마포구',
   '연남로 1길 1', '010-1111-1111', 'open', now() - interval '31 days'),
  ('00000000-0000-0000-0000-0000000000c5',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'free', 'other', 'used', '최근 나눔 글', '서울 마포구',
   '연남로 1길 1', '010-1111-1111', 'open', now() - interval '1 day');
insert into public.community_market_inquiries
  (post_id, inquirer_id, message, contact_phone, status)
values
  ('00000000-0000-0000-0000-0000000000c4',
   '00000000-0000-0000-0000-0000000000a2',
   '받고 싶어요', '010-2222-2222', 'pending');

do $$
declare
  v_result jsonb;
  v_cron_registered integer;
begin
  v_result := public.community_auto_close();
  if (v_result ->> 'help_closed')::bigint < 1
     or (v_result ->> 'market_closed')::bigint < 1 then
    raise exception 'FAIL: 자동 마감 건수가 맞지 않음: %', v_result;
  end if;
  if not exists (
    select 1 from public.community_help_posts
    where id = '00000000-0000-0000-0000-0000000000c2'
      and status = 'cancelled' and cancelled_at is not null
      and cancel_reason like '자동 마감%'
  ) or not exists (
    select 1 from public.community_market_posts
    where id = '00000000-0000-0000-0000-0000000000c4'
      and status = 'cancelled' and cancel_reason like '자동 마감%'
  ) then
    raise exception 'FAIL: 자동 마감 상태·사유가 기록되지 않음';
  end if;
  if exists (
    select 1 from public.community_help_posts
    where id = '00000000-0000-0000-0000-0000000000c3'
      and status <> 'open'
  ) or exists (
    select 1 from public.community_market_posts
    where id = '00000000-0000-0000-0000-0000000000c5'
      and status <> 'open'
  ) then
    raise exception 'FAIL: 마감 전 글이 자동 마감됨';
  end if;
  if exists (
    select 1 from public.community_help_applications
    where post_id = '00000000-0000-0000-0000-0000000000c2'
      and status = 'pending'
  ) or exists (
    select 1 from public.community_market_inquiries
    where post_id = '00000000-0000-0000-0000-0000000000c4'
      and status = 'pending'
  ) then
    raise exception 'FAIL: 대기 중 지원·문의가 정리되지 않음';
  end if;
  -- pg_cron이 있으면 작업이 등록돼 있어야 한다.
  -- cron 스키마가 없는 DB에서도 파싱 오류가 나지 않게 동적 SQL로 확인한다.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $cron$
      select case when exists (
        select 1 from cron.job
        where jobname = 'stay-concierge-community-auto-close' and active
      ) then 1 else 0 end
    $cron$ into v_cron_registered;
    if v_cron_registered <> 1 then
      raise exception 'FAIL: 자동 마감 pg_cron 작업이 등록되지 않음';
    end if;
  end if;
end;
$$;

-- 앱 역할로는 자동 마감을 실행할 수 없다.
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.community_auto_close();
    raise exception 'FAIL: authenticated 역할의 자동 마감 실행이 허용됨';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 3. 후기 동시 공개: 한쪽만 쓰면 비공개, 양쪽 쓰면 즉시 공개
-- ---------------------------------------------------------------------------
insert into public.community_help_posts
  (id, author_id, property_id, category, region, description, reward_krw,
   deadline_at, exact_address, contact_phone, status, matched_helper_id,
   matched_at, completed_at)
values
  ('00000000-0000-0000-0000-0000000000c6',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'other', '서울 마포구', '완료된 긴급 도움 글입니다.', 50000,
   now() - interval '1 day', '연남로 1길 1', '010-1111-1111',
   'completed', '00000000-0000-0000-0000-0000000000a2', now(), now());

-- A가 먼저 후기 작성
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.community_review(
  'help', '00000000-0000-0000-0000-0000000000c6', 5, '빠르게 와주셨어요');
do $$
declare
  v_detail jsonb;
begin
  -- 작성자 본인에게는 내 후기가 보인다.
  v_detail := public.community_get_help(
    '00000000-0000-0000-0000-0000000000c6');
  if jsonb_array_length(v_detail -> 'reviews') <> 1 then
    raise exception 'FAIL: 작성자에게 내 후기가 보이지 않음';
  end if;
end;
$$;

-- B에게는 미공개 후기가 보이지 않고 평점에도 반영되지 않는다.
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_detail jsonb;
begin
  v_detail := public.community_get_help(
    '00000000-0000-0000-0000-0000000000c6');
  if jsonb_array_length(v_detail -> 'reviews') <> 0 then
    raise exception 'FAIL: 미공개 후기가 상대에게 보임';
  end if;
  if (v_detail -> 'post' -> 'author' ->> 'rating_count')::bigint <> 0 then
    raise exception 'FAIL: 미공개 후기가 평점에 반영됨';
  end if;
  -- 직접 조회로도 미공개 후기는 보이지 않는다.
  if exists (
    select 1 from public.community_reviews
    where help_post_id = '00000000-0000-0000-0000-0000000000c6'
  ) then
    raise exception 'FAIL: 직접 조회로 미공개 후기가 보임';
  end if;
end;
$$;

-- B도 후기를 쓰면 양쪽 동시 공개
select public.community_review(
  'help', '00000000-0000-0000-0000-0000000000c6', 4, '친절하셨어요');
do $$
declare
  v_detail jsonb;
begin
  v_detail := public.community_get_help(
    '00000000-0000-0000-0000-0000000000c6');
  if jsonb_array_length(v_detail -> 'reviews') <> 2 then
    raise exception 'FAIL: 양쪽 후기 작성 후에도 공개되지 않음';
  end if;
end;
$$;
reset role;
do $$
begin
  if exists (
    select 1 from public.community_reviews
    where help_post_id = '00000000-0000-0000-0000-0000000000c6'
      and visible_at > now()
  ) then
    raise exception 'FAIL: 동시 공개 후에도 visible_at이 미래임';
  end if;
end;
$$;

-- 14일 경과 공개: 물품 거래에서 한쪽만 쓰고 공개 시각을 과거로 옮겨 확인
insert into public.community_market_posts
  (id, author_id, property_id, kind, category, condition, title, region,
   exact_address, contact_phone, status, buyer_id, reserved_at, completed_at)
values
  ('00000000-0000-0000-0000-0000000000c7',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'free', 'other', 'used', '완료된 나눔 글', '서울 마포구',
   '연남로 1길 1', '010-1111-1111', 'completed',
   '00000000-0000-0000-0000-0000000000a2', now(), now());

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.community_review(
  'market', '00000000-0000-0000-0000-0000000000c7', 5, '좋은 거래였어요');
reset role;
do $$
begin
  if not exists (
    select 1 from public.community_reviews
    where market_post_id = '00000000-0000-0000-0000-0000000000c7'
      and visible_at > now() + interval '13 days'
  ) then
    raise exception 'FAIL: 첫 후기 공개 예정이 14일 뒤가 아님';
  end if;
  -- 14일이 지난 상황을 흉내 낸다.
  update public.community_reviews
  set visible_at = now() - interval '1 minute'
  where market_post_id = '00000000-0000-0000-0000-0000000000c7';
end;
$$;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_detail jsonb;
begin
  v_detail := public.community_get_market(
    '00000000-0000-0000-0000-0000000000c7');
  if jsonb_array_length(v_detail -> 'reviews') <> 1 then
    raise exception 'FAIL: 14일 경과 후에도 후기가 공개되지 않음';
  end if;
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 4. 노쇼: 당사자만·중복 금지·3회 누적 시 쓰기 제한(조회는 유지)
-- ---------------------------------------------------------------------------
insert into public.community_help_posts
  (id, author_id, property_id, category, region, description, reward_krw,
   deadline_at, exact_address, contact_phone, status, matched_helper_id,
   matched_at)
values
  ('00000000-0000-0000-0000-0000000000d1',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'other', '서울 마포구', '노쇼 테스트 글 1입니다.', 50000,
   now() + interval '1 day', '연남로 1길 1', '010-1111-1111',
   'matched', '00000000-0000-0000-0000-0000000000a2', now()),
  ('00000000-0000-0000-0000-0000000000d2',
   '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000b1',
   'other', '서울 마포구', '노쇼 테스트 글 2입니다.', 50000,
   now() + interval '1 day', '연남로 1길 1', '010-1111-1111',
   'matched', '00000000-0000-0000-0000-0000000000a2', now()),
  ('00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000000a3',
   '00000000-0000-0000-0000-0000000000b3',
   'other', '서울 마포구', '노쇼 테스트 글 3입니다.', 50000,
   now() + interval '1 day', '연남로 3길 3', '010-3333-3333',
   'matched', '00000000-0000-0000-0000-0000000000a2', now());

-- C는 d1의 당사자가 아니라 신고할 수 없다.
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a3',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.report_noshow(
      'help', '00000000-0000-0000-0000-0000000000d1', '안 왔어요');
    raise exception 'FAIL: 비당사자 노쇼 신고가 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- A가 d1·d2, C가 d3에서 B 노쇼 신고 (총 3회)
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.report_noshow(
  'help', '00000000-0000-0000-0000-0000000000d1', '약속 시간에 안 왔어요');
do $$
begin
  begin
    perform public.report_noshow(
      'help', '00000000-0000-0000-0000-0000000000d1', '또 신고');
    raise exception 'FAIL: 노쇼 중복 신고가 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;
select public.report_noshow(
  'help', '00000000-0000-0000-0000-0000000000d2', '연락이 안 됐어요');

reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a3',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.report_noshow(
  'help', '00000000-0000-0000-0000-0000000000d3', '안 나타났어요');

-- B: 글쓰기는 제한되지만 조회·내 상태는 가능하고 노쇼 건수가 보인다.
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.community_create_help(
      '00000000-0000-0000-0000-0000000000b2', 'other', '서울 마포구',
      '노쇼 제한 중 글쓰기 테스트입니다.', 50000,
      now() + interval '1 day', '연남로 2길 2', '010-2222-2222');
    raise exception 'FAIL: 노쇼 3회 후에도 글쓰기가 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
    if sqlerrm not like '%노쇼%' then raise; end if;
  end;
  if public.community_list_help() is null then
    raise exception 'FAIL: 노쇼 제한 중 조회가 막힘';
  end if;
  if (public.community_my_status() ->> 'noshow_count')::bigint <> 3 then
    raise exception 'FAIL: 내 상태 노쇼 건수가 3이 아님';
  end if;
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 5. 신고 누적 자동 정지: 임계값은 MFA 관리자만 변경, 도달 시 자동 정지
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from public.app_settings
    where key = 'community_report_suspend_threshold'
  ) then
    raise exception 'FAIL: 신고 임계값 설정이 없음';
  end if;
end;
$$;

-- 일반 운영자는 임계값을 바꿀 수 없다.
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.master_set_report_threshold(2);
    raise exception 'FAIL: 일반 운영자 임계값 변경이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- 관리자라도 MFA(aal1) 없이는 바꿀 수 없다.
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a5","aal":"aal1","role":"authenticated"}',
  true);
set local role authenticated;
do $$
begin
  begin
    perform public.master_set_report_threshold(2);
    raise exception 'FAIL: MFA 없는 관리자 임계값 변경이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- 관리자 + MFA: 임계값을 2로 낮춰 테스트한다(롤백으로 원복).
reset role;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a5","aal":"aal2","role":"authenticated"}',
  true);
set local role authenticated;
do $$
begin
  if public.master_set_report_threshold(2) <> 2 then
    raise exception 'FAIL: 임계값 변경 결과가 2가 아님';
  end if;
end;
$$;
reset role;

-- D의 글을 A·C가 신고하면 서로 다른 신고자 2명으로 자동 정지
insert into public.community_help_posts
  (id, author_id, property_id, category, region, description, reward_krw,
   deadline_at, exact_address, contact_phone, status)
values
  ('00000000-0000-0000-0000-0000000000d4',
   '00000000-0000-0000-0000-0000000000a4',
   '00000000-0000-0000-0000-0000000000b4',
   'other', '서울 마포구', '신고 테스트 글입니다.', 50000,
   now() + interval '1 day', '연남로 4길 4', '010-4444-4444', 'open');

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.community_report(
  'help', '00000000-0000-0000-0000-0000000000d4', 'spam', '스팸 같아요');
reset role;
do $$
begin
  if exists (
    select 1 from public.profiles
    where id = '00000000-0000-0000-0000-0000000000a4'
      and suspended_at is not null
  ) then
    raise exception 'FAIL: 임계값 도달 전에 자동 정지됨';
  end if;
end;
$$;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a3',
                    'role', 'authenticated')::text, true);
set local role authenticated;
select public.community_report(
  'help', '00000000-0000-0000-0000-0000000000d4', 'fraud', '사기 의심');
reset role;
do $$
begin
  if not exists (
    select 1 from public.profiles
    where id = '00000000-0000-0000-0000-0000000000a4'
      and suspended_at is not null
      and suspension_reason like '신고 누적 자동 정지%'
  ) then
    raise exception 'FAIL: 임계값 도달 후에도 자동 정지되지 않음';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. 약관 재동의 + 7. 내 데이터 내보내기
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_result jsonb;
  v_export jsonb;
begin
  v_result := public.accept_terms('2026-12-19');
  if v_result ->> 'terms_version' <> '2026-12-19'
     or v_result ->> 'terms_agreed_at' is null then
    raise exception 'FAIL: 약관 재동의 결과가 올바르지 않음';
  end if;
  begin
    perform public.accept_terms('');
    raise exception 'FAIL: 빈 약관 버전이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  if not exists (
    select 1 from public.profiles
    where id = '00000000-0000-0000-0000-0000000000a1'
      and terms_version = '2026-12-19' and terms_agreed_at is not null
  ) then
    raise exception 'FAIL: 약관 동의가 프로필에 저장되지 않음';
  end if;

  v_export := public.export_my_data();
  if v_export -> 'profile' ->> 'id'
       <> '00000000-0000-0000-0000-0000000000a1'
     or jsonb_array_length(v_export -> 'properties') <> 1
     or jsonb_array_length(v_export -> 'guest_requests') < 1
     or jsonb_array_length(
          v_export -> 'community' -> 'reviews_written') < 1 then
    raise exception 'FAIL: 내보내기 내용이 부족함';
  end if;
  if v_export::text like '%token_hash%'
     or v_export::text like '%SECRETWIFI%'
     or v_export::text like '%9999#%'
     or v_export::text like '%ip_hash%' then
    raise exception 'FAIL: 내보내기에 민감 정보가 포함됨';
  end if;
end;
$$;

-- B의 내보내기에는 A의 숙소가 들어가지 않는다.
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000a2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if public.export_my_data()::text
       like '%00000000-0000-0000-0000-0000000000b1%' then
    raise exception 'FAIL: 타 운영자 데이터가 내보내기에 포함됨';
  end if;
end;
$$;
reset role;

rollback;

select 'edge_case_fixes_test 통과' as result;
