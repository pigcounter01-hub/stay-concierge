-- 회원가입·로그인 보완 검증: 동의 기록, 탈퇴 준비/익명화 RPC, 권한
-- 실행 조건: 20261217007000_auth_consent_account_deletion.sql 적용 후
-- SQL Editor에서 실행. 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- auth 계정 삭제 자체는 Edge Function(service role) 몫이라 여기서 검증하지 않는다.

begin;

-- 동의 메타데이터가 있는 가입: profiles에 버전과 서버 동의 시각이 기록돼야 한다.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'consent-op@example.invalid',
   '{"terms_version":"2026-12-17-draft-1","privacy_version":"2026-12-17-draft-1"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000c2', 'no-consent-op@example.invalid', '{}'::jsonb),
  ('00000000-0000-0000-0000-0000000000c3', 'master-op@example.invalid', '{}'::jsonb);

update public.profiles set role = 'master'
where id = '00000000-0000-0000-0000-0000000000c3';

do $$
declare
  v record;
begin
  select * into v from public.profiles
  where id = '00000000-0000-0000-0000-0000000000c1';
  if v.terms_version <> '2026-12-17-draft-1'
     or v.privacy_version <> '2026-12-17-draft-1'
     or v.terms_agreed_at is null
     or v.privacy_agreed_at is null then
    raise exception 'FAIL: 동의 기록이 profiles에 남지 않았습니다';
  end if;

  select * into v from public.profiles
  where id = '00000000-0000-0000-0000-0000000000c2';
  if v.terms_version is not null or v.terms_agreed_at is not null then
    raise exception 'FAIL: 동의 없는 가입에 동의 기록이 생겼습니다';
  end if;
end $$;

-- 탈퇴 준비 대상 숙소·사진·감사 로그
insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values ('00000000-0000-0000-0000-0000000000d1',
        '00000000-0000-0000-0000-0000000000c1',
        '탈퇴 테스트 숙소', '원룸', 'delete-test-room', true, true);

insert into public.attachments (property_id, storage_path, file_name, content_type, size_bytes)
values ('00000000-0000-0000-0000-0000000000d1',
        'delete-test/photo.jpg', 'photo.jpg', 'image/jpeg', 100);

insert into public.audit_logs
  (actor_id, action, target_operator_id, property_id, target_type, target_id, reason, before_value)
values ('00000000-0000-0000-0000-0000000000c3', 'view_operator',
        '00000000-0000-0000-0000-0000000000c1',
        '00000000-0000-0000-0000-0000000000d1',
        'operator', 'consent-op@example.invalid', '에러 수정 확인',
        '{"email":"consent-op@example.invalid"}'::jsonb);

-- service role 경로로 탈퇴 준비 + 익명화 검증
set local role service_role;
do $$
declare
  v_prepared jsonb;
  v_count integer;
  v record;
begin
  v_prepared := public.prepare_account_deletion('00000000-0000-0000-0000-0000000000c1');
  if v_prepared -> 'storage_paths' <> '["delete-test/photo.jpg"]'::jsonb then
    raise exception 'FAIL: 사진 경로 목록이 맞지 않습니다: %', v_prepared;
  end if;
  if (v_prepared ->> 'property_count')::integer <> 1 then
    raise exception 'FAIL: 숙소 수가 맞지 않습니다: %', v_prepared;
  end if;

  select published, is_active into v from public.properties
  where id = '00000000-0000-0000-0000-0000000000d1';
  if v.published or v.is_active then
    raise exception 'FAIL: 탈퇴 준비 후에도 공개 안내가 살아 있습니다';
  end if;

  v_count := public.anonymize_account_audit('00000000-0000-0000-0000-0000000000c1');
  if v_count <> 1 then
    raise exception 'FAIL: 익명화된 감사 로그 수가 맞지 않습니다: %', v_count;
  end if;
  select target_id, reason, before_value into v from public.audit_logs
  where target_operator_id = '00000000-0000-0000-0000-0000000000c1';
  if v.target_id <> '' or v.before_value is not null
     or v.reason <> '[탈퇴 회원 익명화]' then
    raise exception 'FAIL: 감사 로그 익명화가 되지 않았습니다';
  end if;

  -- 마스터 탈퇴 차단
  begin
    perform public.prepare_account_deletion('00000000-0000-0000-0000-0000000000c3');
    raise exception 'FAIL: 마스터 탈퇴가 허용됐습니다';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;
reset role;

-- 클라이언트(authenticated)는 탈퇴 RPC를 직접 호출할 수 없어야 한다.
set local role authenticated;
do $$
begin
  begin
    perform public.prepare_account_deletion('00000000-0000-0000-0000-0000000000c1');
    raise exception 'FAIL: authenticated가 탈퇴 RPC를 호출했습니다';
  exception when insufficient_privilege then
    null; -- 기대한 차단
  end;
end $$;
reset role;

rollback;
