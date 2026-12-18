-- Stay Concierge LITE 운영 DB 버그 수정: 게스트 공개 안내 401 + 도움 요청 400
-- 적용 순서: 20261218020000까지 적용된 DB에 이 파일을 적용한 뒤, 이 PR을
--   병합한다. 앱 코드 변경이 없어 배포 순서는 결과에 영향을 주지 않지만,
--   마이그레이션 적용 전에는 공개 안내·도움 요청이 계속 실패한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- 재실행 안전: create or replace, drop policy if exists + create policy,
--   revoke/grant 반복 가능. 전체를 한 트랜잭션으로 묶어 부분 적용을 막는다.
--
-- 버그 1 (게스트 공개 안내 조회 401 "permission denied for table properties"):
--   공개 RLS 정책 5개(properties/content_items/local_places/service_items/
--   content_translations)가 properties.owner_id를 직접 참조하는데, anon에는
--   owner_id 컬럼 권한이 없다(의도적으로 비공개). 정책 식 평가 때 컬럼
--   권한 검사가 걸려 공개 조회 전체가 실패했다.
--   수정: security definer 헬퍼 is_property_publicly_visible(uuid)가
--   발행·활성·운영자 미정지를 판정하고, 공개 정책은 헬퍼만 호출한다.
--   owner_id를 anon에 grant하는 방식은 쓰지 않는다(운영자 식별자 비공개 유지).
--
-- 버그 2 (도움 요청 제출 400, 42702 "column reference request_id is ambiguous"):
--   submit_guest_request의 OUT 파라미터 request_id가
--   notification_logs의 on conflict (request_id, ...) 대상 컬럼과 충돌했다.
--   수정: 함수 본문 첫 줄에 #variable_conflict use_column을 넣어
--   충돌 시 컬럼을 우선하게 한다. 본문 로직은 20261217003000 원본 그대로다
--   (이후 마이그레이션에서 이 함수를 다시 정의한 적 없음).
--   본문에서 OUT 이름(request_id/token/expires_at/already_exists)을 변수로
--   읽는 곳은 없고, 값은 v_request/v_token으로만 다루므로 안전하다.
--   다른 접수 RPC 점검: create_request_attachment(OUT attachment_id/
--   storage_path), submit_checkout_report(report_id/already_exists),
--   submit_feedback(feedback_id/already_exists)는 on conflict 대상이 없거나
--   OUT 이름과 겹치지 않고, submit_service_request/create_reservation
--   (OUT id/token)은 id 참조를 테이블명으로 한정해 충돌이 없다.

begin;

-- ---------------------------------------------------------------------------
-- 1. 공개 숙소 판정 헬퍼
--    security definer라 anon의 컬럼 권한과 무관하게 owner_id·정지 상태를
--    읽는다. 반환값은 boolean 하나뿐이라 운영자 정보가 새지 않는다.
-- ---------------------------------------------------------------------------
create or replace function public.is_property_publicly_visible(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.properties p
    join public.profiles pr on pr.id = p.owner_id
    where p.id = p_property_id
      and p.published = true
      and p.is_active = true
      and pr.suspended_at is null
  );
$$;

revoke execute on function public.is_property_publicly_visible(uuid) from public;
grant execute on function public.is_property_publicly_visible(uuid)
  to anon, authenticated;

-- owner_id는 anon 비공개를 유지한다. 실수로 부여된 적이 있어도 회수한다
-- (테이블 단위 grant가 없다는 전제, 기존 access_guide/door_code와 같은 방식).
revoke select (owner_id) on public.properties from anon;

-- ---------------------------------------------------------------------------
-- 2. 공개 정책 5개를 헬퍼 호출로 교체 (판정 기준은 기존과 동일:
--    발행·활성·운영자 미정지 + 각 테이블의 공개 조건)
-- ---------------------------------------------------------------------------

-- properties 자체 공개 정책도 owner_id를 직접 참조하고 있었다.
-- id는 anon 조회 권한이 있는 컬럼이라 헬퍼 인자로 넘길 수 있다.
drop policy if exists properties_select_published_public on public.properties;
create policy properties_select_published_public
  on public.properties for select
  to anon
  using (public.is_property_publicly_visible(id));

drop policy if exists content_items_select_public on public.content_items;
create policy content_items_select_public
  on public.content_items for select
  to anon
  using (
    visibility = 'public'
    and reviewed_at is not null
    and public.is_property_publicly_visible(property_id)
  );

drop policy if exists local_places_select_public on public.local_places;
create policy local_places_select_public
  on public.local_places for select
  to anon
  using (
    is_visible = true
    and public.is_property_publicly_visible(property_id)
  );

drop policy if exists service_items_select_public on public.service_items;
create policy service_items_select_public
  on public.service_items for select
  to anon
  using (
    is_active = true
    and public.is_property_publicly_visible(property_id)
  );

-- 번역은 원문(content_items)이 공개+검수일 때만 공개한다.
-- content_items의 id/property_id/visibility/reviewed_at은 anon 조회 권한이
-- 있는 컬럼이라 정책 식에서 직접 참조해도 권한 오류가 나지 않는다.
drop policy if exists content_translations_select_public on public.content_translations;
create policy content_translations_select_public
  on public.content_translations for select
  to anon
  using (exists (
    select 1
    from public.content_items c
    where c.id = content_id
      and c.visibility = 'public'
      and c.reviewed_at is not null
      and public.is_property_publicly_visible(c.property_id)
  ));

-- ---------------------------------------------------------------------------
-- 3. submit_guest_request 재생성: #variable_conflict use_column 한 줄만 추가.
--    본문은 20261217003000_week3_requests.sql 원본과 동일하다.
-- ---------------------------------------------------------------------------
create or replace function public.submit_guest_request(
  p_slug text,
  p_type text,
  p_body text,
  p_idempotency_key text
)
returns table (request_id uuid, token text, expires_at timestamptz, already_exists boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_property_id uuid;
  v_ip_hash text := public.request_ip_hash();
  v_token text;
  v_request public.guest_requests%rowtype;
begin
  if p_type not in ('생활용품', '청결', '시설', '기타') then
    raise exception '요청 유형이 올바르지 않습니다.';
  end if;
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then
    raise exception '요청 내용은 1~1000자로 입력해 주세요.';
  end if;
  if char_length(coalesce(p_idempotency_key, '')) not between 8 and 128 then
    raise exception '중복 제출 방지 키가 올바르지 않습니다.';
  end if;

  select id into v_property_id
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  -- 중복 제출: 같은 키면 새 요청을 만들지 않는다. 토큰은 다시 발급하지 않는다.
  select * into v_request
  from public.guest_requests
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_request.id, null::text, v_request.expires_at, true;
    return;
  end if;

  -- 속도 제한: 같은 IP 해시 기준 숙소당 시간당 5건, 숙소 전체 시간당 30건.
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guest_requests
    (property_id, type, body, token_hash, idempotency_key, ip_hash)
  values
    (v_property_id, p_type, trim(p_body),
     encode(extensions.digest(v_token, 'sha256'), 'hex'), p_idempotency_key, v_ip_hash)
  returning * into v_request;

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', 'received', '');
  insert into public.notification_logs (request_id, event_type, channel, status)
  values (v_request.id, 'new_request', 'email', 'pending')
  on conflict (request_id, event_type, channel) do nothing;

  return query select v_request.id, v_token, v_request.expires_at, false;
end;
$$;

-- create or replace는 기존 권한을 유지하지만, 재실행·부분 적용 복구를 위해
-- 원래 grant를 명시한다(20261217003000과 동일).
grant execute on function public.submit_guest_request(text, text, text, text)
  to anon, authenticated;

commit;
