-- 20261219060000_guest_recovery_rate_limit.sql 분할 실행 3/5
-- 원본: supabase/migrations/20261219060000_guest_recovery_rate_limit.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다. 권한은 함수·테이블마다 같은 조각에서 적용된다.

begin;
-- ---------------------------------------------------------------------------
-- 5. 게스트 본인 재발급: 접수번호+PIN 확인 후 새 확인 링크 토큰 발급
--    - 실패 사유는 구분하지 않는다. 토큰 null 반환이 단일 오류 신호이며,
--      앱이 하나의 안내 문구로 보여준다. 예외를 던지면 시도 기록까지
--      롤백되므로 실패도 정상 반환으로 처리한다.
--    - 폐기된 요청은 재발급 불가. 만료 후 7일까지 유예하고, 새 만료는
--      least(now+30일, 접수+90일)로 제한한다. 옛 토큰은 즉시 무효다.
--    - 실패 제한: 접수번호당 시간당 5회 실패 시 쿨다운(차단된 시도는
--      실패로 세지 않아 공격자가 쿨다운을 연장할 수 없다),
--      숙소+IP 시간당 실패·차단 10회, 성공은 접수번호당 하루 3회.
-- ---------------------------------------------------------------------------
create or replace function public.reissue_guest_request_token(
  p_slug text,
  p_receipt_code text,
  p_pin text
)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_property_id uuid;
  v_receipt_code text := public.normalize_receipt_code(p_receipt_code);
  v_receipt_hash text;
  v_ip_hash text := public.request_ip_hash_or_null();
  v_request public.guest_requests%rowtype;
  v_pin_hash text;
  v_new_expiry timestamptz;
  v_token text;
  v_failures bigint;
  v_ip_attempts bigint;
  v_successes bigint;
  v_verified boolean := false;
begin
  v_receipt_hash :=
    encode(extensions.digest(v_receipt_code, 'sha256'), 'hex');

  -- 안내가 내려간 숙소라도 기존 요청 재발급은 막지 않는다(토큰 조회와 동일).
  select id into v_property_id
  from public.properties
  where public_slug = p_slug;

  perform pg_advisory_xact_lock(hashtextextended(
    'guest_recovery:' || coalesce(v_property_id::text, v_receipt_hash), 0
  ));

  select count(*) into v_failures
  from public.guest_recovery_attempts
  where receipt_code_hash = v_receipt_hash
    and outcome = 'failure'
    and created_at > now() - interval '1 hour';
  if v_ip_hash is not null then
    select count(*) into v_ip_attempts
    from public.guest_recovery_attempts
    where property_id is not distinct from v_property_id
      and ip_hash = v_ip_hash
      and outcome in ('failure', 'blocked')
      and created_at > now() - interval '1 hour';
  else
    v_ip_attempts := 0;
  end if;
  if v_failures >= 5 or v_ip_attempts >= 10 then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'blocked');
    return query select null::text, null::timestamptz;
    return;
  end if;

  if v_property_id is not null
      and v_receipt_code ~ '^[0-9A-HJKMNP-TV-Z]{10}$' then
    select * into v_request
    from public.guest_requests
    where property_id = v_property_id
      and receipt_code = v_receipt_code
    for update;
    if found then
      select pin_hash into v_pin_hash
      from public.guest_request_recovery
      where request_id = v_request.id;
    end if;
  end if;

  if v_pin_hash is not null and coalesce(p_pin, '') ~ '^[0-9]{6}$' then
    v_new_expiry := least(now() + interval '30 days',
                          v_request.created_at + interval '90 days');
    v_verified :=
      extensions.crypt(p_pin, v_pin_hash) = v_pin_hash
      and v_request.revoked_at is null
      and v_request.expires_at >= now() - interval '7 days'
      and v_new_expiry > now();
  else
    -- 없는 접수번호·구버전 요청도 bcrypt 시간을 써서 존재 여부를
    -- 응답 시간으로 구분할 수 없게 한다.
    perform extensions.crypt(
      case when coalesce(p_pin, '') ~ '^[0-9]{6}$' then p_pin
           else '000000' end,
      extensions.gen_salt('bf', 10)
    );
  end if;

  if not v_verified then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'failure');
    return query select null::text, null::timestamptz;
    return;
  end if;

  select count(*) into v_successes
  from public.guest_recovery_attempts
  where receipt_code_hash = v_receipt_hash
    and outcome = 'success'
    and created_at > now() - interval '1 day';
  if v_successes >= 3 then
    perform public.record_recovery_attempt(
      v_property_id, v_receipt_hash, v_ip_hash, 'blocked');
    return query select null::text, null::timestamptz;
    return;
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.guest_requests
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      expires_at = v_new_expiry
  where id = v_request.id;

  update public.guest_request_recovery
  set reissue_count = reissue_count + 1,
      last_reissued_at = now(),
      updated_at = now()
  where request_id = v_request.id;

  insert into public.request_events (request_id, actor_type, status, message)
  values (v_request.id, 'guest', v_request.status,
          '본인 확인으로 확인 링크 재발급');

  perform public.record_recovery_attempt(
    v_property_id, v_receipt_hash, v_ip_hash, 'success');

  return query select v_token, v_new_expiry;
end;
$$;

revoke execute on function public.reissue_guest_request_token(text, text, text)
  from public;
grant execute on function public.reissue_guest_request_token(text, text, text)
  to anon, authenticated;

commit;
