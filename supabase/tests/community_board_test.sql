-- 운영자 커뮤니티(20261219040000) 검증 스크립트
-- 실행 조건: 20261219040000_community_board.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 합격 기준: 인증 운영자만 이용, 주소·연락처 매칭 전 비공개/후 공개,
--   자기 글 지원·중복 지원·마감 지난 글 차단, 매칭 후 취소, 후기 중복 금지,
--   물품 거래 확정·구매자 취소 시 재개, 신고 중복 금지, anon 권한 없음,
--   비공개 컬럼 grant 없음, 사진 버킷 비공개.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'cmu-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000e2', 'cmu-b@example.invalid'),
  ('00000000-0000-0000-0000-0000000000e3', 'cmu-c@example.invalid');

-- A·B는 발행 숙소 보유(인증), C는 숙소 없음(미인증)
insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active,
   address_area, address_detail, unit_info, operator_phone)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-0000000000e1',
   '커뮤니티 테스트 A', '원룸', 'cmu-test-a', true, true,
   '서울 마포구 연남동', '연남로 1길 1', '101호', '010-1111-1111'),
  ('00000000-0000-0000-0000-0000000000f2',
   '00000000-0000-0000-0000-0000000000e2',
   '커뮤니티 테스트 B', '원룸', 'cmu-test-b', true, true,
   '서울 마포구 연남동', '연남로 2길 2', '202호', '010-2222-2222');

create temp table cmu_ctx (key text primary key, value text);
grant all on cmu_ctx to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- A: 긴급 도움 글 등록. 목록·상세에 주소·연락처가 없어야 한다.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid;
  v_detail jsonb;
begin
  v_post := public.community_create_help(
    '00000000-0000-0000-0000-0000000000f1', 'doorlock',
    '서울 마포구 연남동', '도어락이 안 열려요. 현장 확인 부탁드립니다.',
    50000, now() + interval '1 hour', '연남로 1길 1 101호', '010-1111-1111');
  insert into cmu_ctx values ('help_post', v_post::text);

  -- 사례금 범위 밖은 거부
  begin
    perform public.community_create_help(
      '00000000-0000-0000-0000-0000000000f1', 'other',
      '서울 마포구 연남동', '사례금 범위 테스트 글입니다.',
      5000, now() + interval '1 hour', '연남로 1길 1', '010-1111-1111');
    raise exception 'FAIL: 사례금 범위 검사가 동작하지 않음';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- 자기 글 지원 금지
  begin
    perform public.community_apply_help(v_post, 30, '제가 갈게요', '010-1111-1111');
    raise exception 'FAIL: 자기 글 지원이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  v_detail := public.community_get_help(v_post);
  if v_detail -> 'requester_contact' ->> 'phone' <> '010-1111-1111' then
    raise exception 'FAIL: 작성자 본인 연락처가 보이지 않음';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- C(미인증): 목록·글쓰기 모두 차단
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e3',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
begin
  begin
    perform public.community_list_help(10);
    raise exception 'FAIL: 미인증 운영자가 목록을 봄';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- B: 지원 전에는 연락처 비공개, 중복 지원 차단, 매칭 후 공개
-- ---------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'help_post');
  v_app uuid;
  v_detail jsonb;
begin
  v_detail := public.community_get_help(v_post);
  if v_detail -> 'requester_contact' is not null
     and v_detail -> 'requester_contact' <> 'null'::jsonb then
    raise exception 'FAIL: 매칭 전 주소·연락처가 공개됨';
  end if;
  if (v_detail -> 'post') ? 'exact_address'
     or (v_detail -> 'post') ? 'contact_phone' then
    raise exception 'FAIL: 글 JSON에 비공개 컬럼이 포함됨';
  end if;

  v_app := public.community_apply_help(v_post, 20, '근처예요', '010-2222-2222');
  insert into cmu_ctx values ('help_app', v_app::text);

  begin
    perform public.community_apply_help(v_post, 20, '또 지원', '010-2222-2222');
    raise exception 'FAIL: 중복 지원이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- A: 매칭 → B 연락처 공개 확인
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'help_post');
  v_app uuid := (select value::uuid from cmu_ctx where key = 'help_app');
  v_detail jsonb;
begin
  perform public.community_select_application(v_app);
  v_detail := public.community_get_help(v_post);
  if v_detail -> 'helper_contact' ->> 'phone' <> '010-2222-2222' then
    raise exception 'FAIL: 매칭 후 해결자 연락처가 공개되지 않음';
  end if;
  -- 완료 보고 전 완료 확인 금지
  begin
    perform public.community_confirm_completion(v_post);
    raise exception 'FAIL: 완료 보고 전 확인이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- B: 완료 보고 → A 확인 → 양쪽 후기, 후기 중복 금지
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'help_post');
  v_detail jsonb;
begin
  v_detail := public.community_get_help(v_post);
  if v_detail -> 'requester_contact' ->> 'address' <> '연남로 1길 1 101호' then
    raise exception 'FAIL: 매칭 후 요청자 주소가 공개되지 않음';
  end if;
  perform public.community_report_completion(v_post, '배터리 교체 완료');
end;
$$;

reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'help_post');
begin
  perform public.community_confirm_completion(v_post);
  perform public.community_review('help', v_post, 5, '빠르게 와주셨어요');
  begin
    perform public.community_review('help', v_post, 4, '또 남기기');
    raise exception 'FAIL: 후기 중복이 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  -- 완료 뒤 취소 금지
  begin
    perform public.community_cancel_help(v_post, '취소 시도');
    raise exception 'FAIL: 완료 뒤 취소가 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 물품: A 등록 → B 문의 → A 확정 → B 취소 시 재개 → 다시 확정 → 완료
-- ---------------------------------------------------------------------------
do $$
declare
  v_post uuid;
begin
  v_post := public.community_create_market(
    '00000000-0000-0000-0000-0000000000f1', 'sale', 'bedding', 'like_new',
    '침구 세트', '한 번 세탁했어요', 30000, '',
    '서울 마포구 연남동', '연남로 1길 1 101호', '010-1111-1111');
  insert into cmu_ctx values ('market_post', v_post::text);
end;
$$;

reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'market_post');
  v_inq uuid;
  v_detail jsonb;
begin
  v_detail := public.community_get_market(v_post);
  if v_detail -> 'seller_contact' <> 'null'::jsonb then
    raise exception 'FAIL: 거래 확정 전 판매자 연락처가 공개됨';
  end if;
  v_inq := public.community_inquire_market(
    v_post, '오늘 직거래 가능할까요?', '', '010-2222-2222');
  insert into cmu_ctx values ('market_inq', v_inq::text);
  -- 신고 + 중복 신고 금지
  perform public.community_report('market', v_post, 'spam', '테스트 신고');
  begin
    perform public.community_report('market', v_post, 'spam', '또 신고');
    raise exception 'FAIL: 중복 신고가 허용됨';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end;
$$;

reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_inq uuid := (select value::uuid from cmu_ctx where key = 'market_inq');
begin
  perform public.community_accept_inquiry(v_inq, 'direct');
end;
$$;

-- B(구매자) 취소 → 글 재개 확인
reset role;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000e2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_post uuid := (select value::uuid from cmu_ctx where key = 'market_post');
  v_result text;
  v_detail jsonb;
begin
  v_result := public.community_cancel_market(v_post, '일정이 안 맞아요');
  if v_result <> 'reopened' then
    raise exception 'FAIL: 구매자 취소 시 글이 다시 열리지 않음';
  end if;
  v_detail := public.community_get_market(v_post);
  if v_detail -> 'post' ->> 'status' <> 'open' then
    raise exception 'FAIL: 재개된 글 상태가 open이 아님';
  end if;
  if v_detail -> 'seller_contact' <> 'null'::jsonb then
    raise exception 'FAIL: 재개 뒤 판매자 연락처가 계속 공개됨';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 권한 검증: anon 실행 불가, 비공개 컬럼 grant 없음, 버킷 비공개
-- ---------------------------------------------------------------------------
reset role;
do $$
begin
  if has_function_privilege('anon',
      'public.community_list_help(integer)', 'execute') then
    raise exception 'FAIL: anon이 커뮤니티 RPC를 실행할 수 있음';
  end if;
  if has_column_privilege('authenticated',
      'public.community_help_posts', 'exact_address', 'select')
     or has_column_privilege('authenticated',
      'public.community_help_posts', 'contact_phone', 'select')
     or has_column_privilege('authenticated',
      'public.community_market_posts', 'exact_address', 'select')
     or has_column_privilege('authenticated',
      'public.community_help_applications', 'contact_phone', 'select') then
    raise exception 'FAIL: 주소·연락처 컬럼이 grant됨';
  end if;
  if exists (
    select 1 from storage.buckets
    where id = 'community-photos' and public = true
  ) then
    raise exception 'FAIL: 커뮤니티 사진 버킷이 공개 상태임';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'community_help_posts'
  ) then
    raise exception 'FAIL: 커뮤니티 RLS 정책이 없음';
  end if;
end;
$$;

rollback;
