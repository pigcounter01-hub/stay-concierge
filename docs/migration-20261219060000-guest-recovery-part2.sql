-- 20261219060000_guest_recovery_rate_limit.sql 분할 실행 2/5
-- 원본: supabase/migrations/20261219060000_guest_recovery_rate_limit.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다. 권한은 함수·테이블마다 같은 조각에서 적용된다.

begin;
-- ---------------------------------------------------------------------------
-- 4. 도움 요청 접수 v2: PIN 필수, 접수번호 발급, 버킷별 속도 제한
--    - 기기 키(숙소+client_key) 시간당 5건
--    - IP(숙소+IP) 시간당 20건. IP를 모르면 이 버킷은 건너뛴다.
--    - 숙소 전체 시간당 clamp(30, max_guests*6, 120)건
--    - 동일 본문(숙소+body_hash) 시간당 3건
--    숙소 단위 advisory lock으로 동시 제출에도 개수가 정확하다.
--    멱등 중복이면 토큰 없이 접수번호만 다시 돌려준다(응답 유실 복구).
-- ---------------------------------------------------------------------------
create or replace function public.submit_guest_request_v2(
  p_slug text,
  p_type text,
  p_body text,
  p_idempotency_key text,
  p_pin text,
  p_client_key text
)
returns table (
  request_id uuid,
  token text,
  expires_at timestamptz,
  already_exists boolean,
  receipt_code text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_property_id uuid;
  v_max_guests integer;
  v_ip_hash text := public.request_ip_hash_or_null();
  v_client_key_hash text;
  v_body_hash text;
  v_property_limit integer;
  v_token text;
  v_receipt_code text;
  v_request public.guest_requests%rowtype;
  v_inserted boolean;
  v_constraint text;
  v_attempt integer;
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
  if coalesce(p_pin, '') !~ '^[0-9]{6}$' then
    raise exception '재발급 PIN은 숫자 6자리로 정해 주세요.';
  end if;
  if public.is_weak_recovery_pin(p_pin) then
    raise exception '너무 쉬운 PIN이에요. 연속·반복 숫자는 피해 주세요.';
  end if;
  if coalesce(p_client_key, '') !~ '^[A-Za-z0-9_-]{16,128}$' then
    raise exception '기기 키가 올바르지 않습니다.';
  end if;

  select id, max_guests into v_property_id, v_max_guests
  from public.properties
  where public_slug = p_slug and published = true and is_active = true;
  if v_property_id is null then
    raise exception '안내가 발행되지 않은 숙소입니다.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('guest_request_submit:' || v_property_id::text, 0)
  );

  -- 중복 제출: 새 요청을 만들지 않고 접수번호만 다시 알려준다.
  -- 토큰은 재발급하지 않으며, 링크를 잃었으면 접수번호+PIN으로 재발급한다.
  select * into v_request
  from public.guest_requests
  where property_id = v_property_id and idempotency_key = p_idempotency_key;
  if found then
    return query select v_request.id, null::text, v_request.expires_at,
                        true, v_request.receipt_code;
    return;
  end if;

  v_client_key_hash :=
    encode(extensions.digest(p_client_key, 'sha256'), 'hex');
  v_body_hash := encode(extensions.digest(
    regexp_replace(lower(trim(p_body)), '\s+', ' ', 'g'), 'sha256'
  ), 'hex');
  v_property_limit :=
    least(120, greatest(30, coalesce(v_max_guests, 0) * 6));

  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and client_key_hash = v_client_key_hash
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if v_ip_hash is not null and (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and ip_hash = v_ip_hash
      and created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and created_at > now() - interval '1 hour'
  ) >= v_property_limit then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;
  if (
    select count(*) from public.guest_requests
    where property_id = v_property_id
      and body_hash = v_body_hash
      and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception '요청이 너무 많습니다. 잠시 뒤 다시 시도하거나 운영자에게 직접 연락해 주세요.';
  end if;

  -- 접수번호·토큰 충돌은 다시 뽑아 재시도하고, 멱등 키 충돌(구 RPC와의
  -- 동시 제출)은 기존 요청을 중복으로 돌려준다.
  v_inserted := false;
  for v_attempt in 1..5 loop
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_receipt_code := public.generate_receipt_code();
    begin
      insert into public.guest_requests
        (property_id, type, body, token_hash, idempotency_key, ip_hash,
         receipt_code, client_key_hash, body_hash)
      values
        (v_property_id, p_type, trim(p_body),
         encode(extensions.digest(v_token, 'sha256'), 'hex'),
         p_idempotency_key, v_ip_hash,
         v_receipt_code, v_client_key_hash, v_body_hash)
      returning * into v_request;
      v_inserted := true;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'guest_requests_idempotency_idx' then
        select * into v_request
        from public.guest_requests
        where property_id = v_property_id
          and idempotency_key = p_idempotency_key;
        return query select v_request.id, null::text, v_request.expires_at,
                            true, v_request.receipt_code;
        return;
      elsif v_constraint not in ('guest_requests_receipt_code_idx',
                                 'guest_requests_token_hash_key') then
        raise;
      end if;
    end;
    exit when v_inserted;
  end loop;
  if not v_inserted then
    raise exception '요청 접수에 실패했어요. 잠시 뒤 다시 시도해 주세요.';
  end if;

  insert into public.guest_request_recovery (request_id, pin_hash)
  values (v_request.id,
          extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', 'received', '');
  insert into public.notification_logs (request_id, event_type, channel, status)
  values (v_request.id, 'new_request', 'email', 'pending')
  on conflict (request_id, event_type, channel) do nothing;

  return query select v_request.id, v_token, v_request.expires_at,
                      false, v_request.receipt_code;
end;
$$;

revoke execute on function public.submit_guest_request_v2(
  text, text, text, text, text, text) from public;
grant execute on function public.submit_guest_request_v2(
  text, text, text, text, text, text) to anon, authenticated;

commit;
