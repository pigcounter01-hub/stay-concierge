-- 공개 안내 401 + 도움 요청 400 수정 검증
-- 실행 조건: 20261218030000_public_rls_and_request_fix.sql 적용 후
--   개발 DB에서만 실행. 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 수정 전에는 anon 조회 5종이 "permission denied for table properties"로,
-- submit_guest_request가 42702 ambiguous 오류로 실패해야 한다.

begin;

-- 테스트 운영자 2명 (정상 1명, 정지 1명)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'pubfix-ok@example.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', 'pubfix-suspended@example.invalid');
update public.profiles
set suspended_at = now(), suspension_reason = '테스트 정지'
where id = '00000000-0000-0000-0000-0000000000c2';

-- 숙소 3개: 공개 / 미발행 / 정지 운영자의 발행 숙소
insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000d1',
   '00000000-0000-0000-0000-0000000000c1',
   '공개 숙소', '원룸', 'pubfix-public', true, true),
  ('00000000-0000-0000-0000-0000000000d2',
   '00000000-0000-0000-0000-0000000000c1',
   '미발행 숙소', '원룸', 'pubfix-draft', false, true),
  ('00000000-0000-0000-0000-0000000000d3',
   '00000000-0000-0000-0000-0000000000c2',
   '정지 숙소', '원룸', 'pubfix-suspended', true, true);

-- 안내 항목: 공개+검수 / 비공개 / 공개+미검수 / 정지 숙소 공개+검수
insert into public.content_items
  (id, property_id, category, title, body, visibility, reviewed_at)
values
  ('00000000-0000-0000-0000-0000000000e1',
   '00000000-0000-0000-0000-0000000000d1',
   '안내', '공개 항목', '본문', 'public', now()),
  ('00000000-0000-0000-0000-0000000000e2',
   '00000000-0000-0000-0000-0000000000d1',
   '안내', '비공개 항목', '본문', 'private', now()),
  ('00000000-0000-0000-0000-0000000000e3',
   '00000000-0000-0000-0000-0000000000d1',
   '안내', '미검수 항목', '본문', 'public', null),
  ('00000000-0000-0000-0000-0000000000e4',
   '00000000-0000-0000-0000-0000000000d3',
   '안내', '정지 숙소 항목', '본문', 'public', now());

insert into public.local_places (id, property_id, name, is_visible)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-0000000000d1', '공개 장소', true),
  ('00000000-0000-0000-0000-0000000000f2',
   '00000000-0000-0000-0000-0000000000d1', '숨김 장소', false),
  ('00000000-0000-0000-0000-0000000000f3',
   '00000000-0000-0000-0000-0000000000d3', '정지 숙소 장소', true);

insert into public.service_items (id, property_id, name, is_active)
values
  ('00000000-0000-0000-0000-000000000101',
   '00000000-0000-0000-0000-0000000000d1', '공개 서비스', true),
  ('00000000-0000-0000-0000-000000000102',
   '00000000-0000-0000-0000-0000000000d1', '비활성 서비스', false),
  ('00000000-0000-0000-0000-000000000103',
   '00000000-0000-0000-0000-0000000000d3', '정지 숙소 서비스', true);

insert into public.content_translations (content_id, locale, title, body)
values
  ('00000000-0000-0000-0000-0000000000e1', 'en', 'Public item', 'Body'),
  ('00000000-0000-0000-0000-0000000000e2', 'en', 'Private item', 'Body'),
  ('00000000-0000-0000-0000-0000000000e4', 'en', 'Suspended item', 'Body');

-- ---------------------------------------------------------------------------
-- anon 공개 조회: 앱이 쓰는 컬럼 목록 그대로 조회한다.
-- 권한 오류 없이 공개 행만 나와야 한다.
-- ---------------------------------------------------------------------------
set local role anon;

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from (
    select id, name, type, public_slug, cover_image_url, cover_image_urls,
           published, is_active, created_at, updated_at, checkout_items, review_url
    from public.properties
    where public_slug in ('pubfix-public', 'pubfix-draft', 'pubfix-suspended')
  ) rows;
  if v_count <> 1 then
    raise exception 'FAIL: anon 숙소 조회가 공개 숙소 1건이 아닙니다: %건', v_count;
  end if;

  select count(*) into v_count
  from (
    select id, property_id, category, title, body, product_name, link_url,
           image_url, video_url, visibility, sort_order, reviewed_at,
           created_at, updated_at
    from public.content_items
    where property_id in (
      '00000000-0000-0000-0000-0000000000d1',
      '00000000-0000-0000-0000-0000000000d3')
  ) rows;
  if v_count <> 1 then
    raise exception 'FAIL: anon 안내 조회가 공개+검수 1건이 아닙니다: %건', v_count;
  end if;

  select count(*) into v_count
  from (
    select id, property_id, category, name, description, distance_text,
           walk_minutes, map_query, sort_order, is_visible
    from public.local_places
    where property_id in (
      '00000000-0000-0000-0000-0000000000d1',
      '00000000-0000-0000-0000-0000000000d3')
  ) rows;
  if v_count <> 1 then
    raise exception 'FAIL: anon 장소 조회가 공개 1건이 아닙니다: %건', v_count;
  end if;

  select count(*) into v_count
  from (
    select id, property_id, name, description, price_krw, payment_guide,
           sort_order, is_active
    from public.service_items
    where property_id in (
      '00000000-0000-0000-0000-0000000000d1',
      '00000000-0000-0000-0000-0000000000d3')
  ) rows;
  if v_count <> 1 then
    raise exception 'FAIL: anon 서비스 조회가 활성 1건이 아닙니다: %건', v_count;
  end if;

  select count(*) into v_count
  from (
    select content_id, locale, title, body
    from public.content_translations
    where content_id in (
      '00000000-0000-0000-0000-0000000000e1',
      '00000000-0000-0000-0000-0000000000e2',
      '00000000-0000-0000-0000-0000000000e4')
  ) rows;
  if v_count <> 1 then
    raise exception 'FAIL: anon 번역 조회가 공개 원문 1건이 아닙니다: %건', v_count;
  end if;

  -- 헬퍼 직접 호출도 anon에서 동작하고 판정이 맞아야 한다.
  if not public.is_property_publicly_visible(
       '00000000-0000-0000-0000-0000000000d1')
     or public.is_property_publicly_visible(
       '00000000-0000-0000-0000-0000000000d2')
     or public.is_property_publicly_visible(
       '00000000-0000-0000-0000-0000000000d3') then
    raise exception 'FAIL: is_property_publicly_visible 판정이 올바르지 않습니다';
  end if;

  -- owner_id는 여전히 anon이 읽을 수 없어야 한다.
  begin
    perform owner_id from public.properties limit 1;
    raise exception 'FAIL: anon이 owner_id를 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- anon 도움 요청 제출: ambiguous 오류 없이 접수되고, 알림 로그가 생기고,
-- 같은 멱등 키 재제출은 already_exists로 돌아와야 한다.
-- ---------------------------------------------------------------------------
do $$
declare
  v record;
begin
  select * into v
  from public.submit_guest_request(
    'pubfix-public', '시설', '온수가 안 나와요', 'pubfix-idem-key-1');
  if v.request_id is null or v.token is null or v.already_exists then
    raise exception 'FAIL: 도움 요청 접수가 올바르지 않습니다: %', v;
  end if;

  select * into v
  from public.submit_guest_request(
    'pubfix-public', '시설', '온수가 안 나와요', 'pubfix-idem-key-1');
  if not v.already_exists or v.token is not null then
    raise exception 'FAIL: 중복 제출이 새 요청을 만들거나 토큰을 재발급했습니다';
  end if;
end $$;

reset role;

-- 접수 건의 이벤트·알림 로그가 실제로 생겼는지 확인한다.
do $$
begin
  if not exists (
    select 1
    from public.guest_requests r
    join public.request_events e on e.request_id = r.id
    join public.notification_logs n
      on n.request_id = r.id
     and n.event_type = 'new_request'
     and n.channel = 'email'
     and n.status = 'pending'
    where r.property_id = '00000000-0000-0000-0000-0000000000d1'
      and r.idempotency_key = 'pubfix-idem-key-1'
  ) then
    raise exception 'FAIL: 요청 이벤트/알림 로그가 생성되지 않았습니다';
  end if;
end $$;

rollback;

select '공개 안내·도움 요청 수정 테스트 통과' as result;
