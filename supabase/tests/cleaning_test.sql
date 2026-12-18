-- 청소 기능(20261218050000) 검증 스크립트
-- 실행 조건: 20261218050000_cleaning.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다. 운영 DB에서 실행 금지.
-- 합격 기준: 타 업무 접근 차단, 완료 제출 후 변경 차단, 반려 시 재개,
--   주소·출입 정보 일정별 공개, 담당자 연락처 비공개, 링크 폐기·만료 차단.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'clean-a@example.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', 'clean-b@example.invalid');

insert into public.properties
  (id, owner_id, name, type, public_slug, published, is_active,
   address_area, address_detail, unit_info, access_guide, door_code)
values
  ('00000000-0000-0000-0000-0000000000d1',
   '00000000-0000-0000-0000-0000000000c1',
   '청소 테스트 숙소', '원룸', 'clean-test-room', true, true,
   '서울특별시 마포구 연남동', '연남로 12길 3', '302호',
   '공동현관 비밀번호는 운영자 안내 참고', '1357#'),
  ('00000000-0000-0000-0000-0000000000d2',
   '00000000-0000-0000-0000-0000000000c2',
   'B 숙소', '원룸', 'clean-test-room-b', true, true,
   '', '', '', '', '');

create temp table cleaning_ctx (key text primary key, value text);
grant all on cleaning_ctx to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 운영자 A: 템플릿 저장, 일정 2개 등록(비공개/공개), 링크 발급
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_job1 uuid;
  v_job2 uuid;
  v_link record;
begin
  perform public.save_cleaning_template(
    '00000000-0000-0000-0000-0000000000d1',
    '["침구 교체", "욕실 청소"]'::jsonb);

  -- 체크리스트를 비우면 템플릿 스냅샷이 들어간다. 주소·출입 기본 비공개.
  v_job1 := public.create_cleaning_job(
    '00000000-0000-0000-0000-0000000000d1',
    now() + interval '1 day', '김청소', '010-1111-2222', '침구 여분 교체',
    '[]'::jsonb, false, false);
  insert into cleaning_ctx values ('job1', v_job1::text);

  -- 주소·출입 공개를 켠 일정
  v_job2 := public.create_cleaning_job(
    '00000000-0000-0000-0000-0000000000d1',
    now() + interval '2 days', '이청소', '010-3333-4444', '',
    '[{"label":"바닥 청소","done":true}]'::jsonb, true, true);
  insert into cleaning_ctx values ('job2', v_job2::text);

  -- 등록 시 done=true로 보내도 새 업무는 미완료에서 시작한다.
  if (select checklist -> 0 ->> 'done' from public.cleaning_jobs
      where id = v_job2) <> 'false' then
    raise exception 'FAIL: 새 업무 체크리스트가 미완료로 시작하지 않습니다';
  end if;

  select * into v_link from public.issue_cleaning_link(v_job1, null);
  if v_link.token is null or char_length(v_link.token) <> 64 then
    raise exception 'FAIL: 청소 링크 토큰이 발급되지 않았습니다';
  end if;
  if v_link.expires_at <= now() + interval '24 hours' then
    raise exception 'FAIL: 기본 만료가 너무 짧습니다: %', v_link.expires_at;
  end if;
  insert into cleaning_ctx values ('token1', v_link.token);

  select * into v_link from public.issue_cleaning_link(v_job2, now() + interval '3 days');
  insert into cleaning_ctx values ('token2', v_link.token);

  -- 템플릿을 바꿔도 이미 만든 일정 스냅샷은 바뀌지 않는다.
  perform public.save_cleaning_template(
    '00000000-0000-0000-0000-0000000000d1',
    '["주방 청소"]'::jsonb);
  if (select checklist::text from public.cleaning_jobs where id = v_job1)
       like '%주방 청소%' then
    raise exception 'FAIL: 템플릿 변경이 기존 일정 스냅샷을 바꿨습니다';
  end if;

  -- 운영자는 token_hash를 조회할 수 없어야 한다.
  begin
    perform token_hash from public.cleaning_jobs limit 1;
    raise exception 'FAIL: 운영자가 token_hash를 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 운영자 B: 타 운영자 업무 조회·링크 발급·확인·등록 차단
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c2',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_job1 uuid := (select value::uuid from cleaning_ctx where key = 'job1');
begin
  if (select count(*) from public.cleaning_jobs where id = v_job1) <> 0 then
    raise exception 'FAIL: 타 운영자가 청소 업무를 조회했습니다';
  end if;
  if (select count(*) from public.cleaning_events where job_id = v_job1) <> 0 then
    raise exception 'FAIL: 타 운영자가 청소 이력을 조회했습니다';
  end if;
  begin
    perform public.issue_cleaning_link(v_job1, null);
    raise exception 'FAIL: 타 운영자가 링크를 발급했습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.review_cleaning_job(v_job1, 'confirmed', '');
    raise exception 'FAIL: 타 운영자가 업무를 확인했습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.create_cleaning_job(
      '00000000-0000-0000-0000-0000000000d1',
      now() + interval '1 day', '', '', '', '[]'::jsonb, false, false);
    raise exception 'FAIL: 타 운영자 숙소에 일정을 등록했습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 담당자(anon): 공개 선택한 정보만, 연락처·타 업무 차단
-- ---------------------------------------------------------------------------
set local role anon;

do $$
declare
  v_task jsonb;
  v_token1 text := (select value from cleaning_ctx where key = 'token1');
  v_token2 text := (select value from cleaning_ctx where key = 'token2');
begin
  -- 비공개 일정: 주소·출입·도어 코드·연락처가 없어야 한다.
  v_task := public.get_cleaning_job(v_token1);
  if v_task ->> 'status' <> 'ok' then
    raise exception 'FAIL: 유효한 토큰으로 업무를 열지 못했습니다: %', v_task;
  end if;
  if v_task ->> 'address' <> '' or v_task ->> 'access_guide' <> ''
     or v_task ->> 'door_code' <> '' then
    raise exception 'FAIL: 비공개 주소·출입 정보가 담당자에게 나갔습니다: %', v_task;
  end if;
  if v_task::text like '%010-1111-2222%' or v_task::text like '%1357#%' then
    raise exception 'FAIL: 연락처·도어 코드가 담당자 응답에 포함됐습니다';
  end if;

  -- 공개 일정: 주소·출입·도어 코드가 나가되 연락처는 여전히 없다.
  v_task := public.get_cleaning_job(v_token2);
  if v_task ->> 'status' <> 'ok'
     or v_task ->> 'address' not like '%연남로 12길 3%'
     or v_task ->> 'door_code' <> '1357#' then
    raise exception 'FAIL: 공개 선택한 주소·출입 정보가 나가지 않았습니다: %', v_task;
  end if;
  if v_task::text like '%010-3333-4444%' then
    raise exception 'FAIL: 담당자 연락처가 담당자 응답에 포함됐습니다';
  end if;

  -- 잘못된 토큰은 invalid, 정보 없음
  v_task := public.get_cleaning_job(repeat('0', 64));
  if v_task ->> 'status' <> 'invalid' or v_task::text like '%1357#%' then
    raise exception 'FAIL: 잘못된 토큰이 차단되지 않았습니다';
  end if;

  -- anon은 청소 테이블을 직접 읽을 수 없다.
  begin
    perform id from public.cleaning_jobs limit 1;
    raise exception 'FAIL: anon이 cleaning_jobs를 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform id from public.cleaning_photos limit 1;
    raise exception 'FAIL: anon이 cleaning_photos를 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 담당자 작업 흐름: 시작 → 저장 → 사진 → 제출 → 제출 후 수정 차단
-- ---------------------------------------------------------------------------
do $$
declare
  v_token1 text := (select value from cleaning_ctx where key = 'token1');
  v_photo record;
  v_task jsonb;
begin
  if public.start_cleaning_job(v_token1) <> 'in_progress' then
    raise exception 'FAIL: 작업 시작이 진행 중으로 바뀌지 않았습니다';
  end if;

  -- 항목 자체를 바꾸면 차단
  begin
    perform public.save_cleaning_progress(
      v_token1, '[{"label":"다른 항목","done":true}]'::jsonb, '');
    raise exception 'FAIL: 담당자가 체크리스트 항목을 바꿨습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  -- 일부만 체크한 제출은 차단
  begin
    perform public.submit_cleaning_job(
      v_token1,
      '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":false}]'::jsonb,
      '');
    raise exception 'FAIL: 미완료 체크리스트로 제출됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  perform public.save_cleaning_progress(
    v_token1,
    '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":false}]'::jsonb,
    '세제 부족');

  -- 사진: 발급 경로만 업로드 가능, 형식·크기 검증
  begin
    perform public.create_cleaning_photo(
      v_token1, 'after', 'x.gif', 'image/gif', 1024);
    raise exception 'FAIL: GIF 사진이 허용됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.create_cleaning_photo(
      v_token1, 'after', 'x.jpg', 'image/jpeg', 6 * 1024 * 1024);
    raise exception 'FAIL: 5MB 초과 사진이 허용됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  select * into v_photo from public.create_cleaning_photo(
    v_token1, 'after', 'after.jpg', 'image/jpeg', 1024);
  insert into cleaning_ctx values ('photo1', v_photo.photo_id::text);
  insert into cleaning_ctx values ('photo1_path', v_photo.storage_path);

  if not public.is_cleaning_photo_upload_path(v_photo.storage_path) then
    raise exception 'FAIL: 발급 경로가 업로드 가능으로 판정되지 않았습니다';
  end if;
  if public.is_cleaning_photo_upload_path('cleaning/nope/nope.jpg') then
    raise exception 'FAIL: 임의 경로가 업로드 가능으로 판정됐습니다';
  end if;
  insert into storage.objects (bucket_id, name)
  values ('cleaning-photos', v_photo.storage_path);
  begin
    insert into storage.objects (bucket_id, name)
    values ('cleaning-photos', 'cleaning/nope/nope.jpg');
    raise exception 'FAIL: 발급받지 않은 경로 업로드가 허용됐습니다';
  exception when insufficient_privilege then
    null;
  end;

  if not public.confirm_cleaning_photo(v_token1, v_photo.photo_id) then
    raise exception 'FAIL: 사진 업로드 확인이 실패했습니다';
  end if;

  -- 전부 체크하고 제출
  if not public.submit_cleaning_job(
    v_token1,
    '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":true}]'::jsonb,
    '완료했어요') then
    raise exception 'FAIL: 완료 제출이 실패했습니다';
  end if;
  v_task := public.get_cleaning_job(v_token1);
  if v_task ->> 'job_status' <> 'submitted'
     or jsonb_array_length(v_task -> 'photos') <> 1 then
    raise exception 'FAIL: 제출 상태·사진이 조회되지 않습니다: %', v_task;
  end if;

  -- 제출 후에는 저장·사진·삭제·재제출 모두 차단
  begin
    perform public.save_cleaning_progress(
      v_token1,
      '[{"label":"침구 교체","done":false},{"label":"욕실 청소","done":true}]'::jsonb,
      '');
    raise exception 'FAIL: 제출 후 체크리스트가 수정됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.create_cleaning_photo(
      v_token1, 'before', 'late.jpg', 'image/jpeg', 1024);
    raise exception 'FAIL: 제출 후 사진이 추가됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.delete_cleaning_photo(
      v_token1, (select value::uuid from cleaning_ctx where key = 'photo1'));
    raise exception 'FAIL: 제출 후 사진이 삭제됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.submit_cleaning_job(
      v_token1,
      '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":true}]'::jsonb,
      '');
    raise exception 'FAIL: 제출된 업무가 다시 제출됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

reset role;

-- 사진 조회 판정: 운영자 A만 true, B는 false
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c1',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if not public.can_view_cleaning_photo(
    (select value from cleaning_ctx where key = 'photo1_path')) then
    raise exception 'FAIL: 운영자가 자기 청소 사진을 볼 수 없습니다';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c2',
                    'role', 'authenticated')::text, true);
set local role authenticated;
do $$
begin
  if public.can_view_cleaning_photo(
    (select value from cleaning_ctx where key = 'photo1_path')) then
    raise exception 'FAIL: 타 운영자가 청소 사진을 볼 수 있습니다';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- 운영자 반려(사유 필수) → 담당자 재작업 → 재제출 → 확인 완료 → 수정 차단
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_job1 uuid := (select value::uuid from cleaning_ctx where key = 'job1');
begin
  begin
    perform public.review_cleaning_job(v_job1, 'rejected', '');
    raise exception 'FAIL: 사유 없이 반려됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  if not public.review_cleaning_job(
    v_job1, 'rejected', '욕실 거울 물때가 남아 있어요') then
    raise exception 'FAIL: 반려가 실패했습니다';
  end if;
end $$;

reset role;
set local role anon;

do $$
declare
  v_token1 text := (select value from cleaning_ctx where key = 'token1');
  v_task jsonb;
begin
  v_task := public.get_cleaning_job(v_token1);
  if v_task ->> 'job_status' <> 'rejected'
     or v_task ->> 'review_reason' not like '%물때%' then
    raise exception 'FAIL: 반려 상태·사유가 담당자에게 보이지 않습니다: %', v_task;
  end if;
  -- 반려 뒤에는 다시 저장·제출할 수 있다.
  perform public.save_cleaning_progress(
    v_token1,
    '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":true}]'::jsonb,
    '다시 닦았어요');
  if not public.submit_cleaning_job(
    v_token1,
    '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":true}]'::jsonb,
    '다시 닦았어요') then
    raise exception 'FAIL: 반려 후 재제출이 실패했습니다';
  end if;
end $$;

reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_job1 uuid := (select value::uuid from cleaning_ctx where key = 'job1');
begin
  if not public.review_cleaning_job(v_job1, 'confirmed', '') then
    raise exception 'FAIL: 확인 완료가 실패했습니다';
  end if;
  -- 확인 완료 뒤에는 링크 재발급·일정 수정 차단
  begin
    perform public.issue_cleaning_link(v_job1, null);
    raise exception 'FAIL: 확인 완료 업무에 링크가 발급됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.update_cleaning_job(
      v_job1, now() + interval '1 day', '', '', '', false, false);
    raise exception 'FAIL: 확인 완료 업무가 수정됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  -- 이력이 순서대로 남았는지
  if (select count(*) from public.cleaning_events where job_id = v_job1) < 6 then
    raise exception 'FAIL: 청소 이력이 충분히 남지 않았습니다';
  end if;
end $$;

reset role;
set local role anon;

do $$
declare
  v_token1 text := (select value from cleaning_ctx where key = 'token1');
begin
  begin
    perform public.save_cleaning_progress(
      v_token1,
      '[{"label":"침구 교체","done":true},{"label":"욕실 청소","done":true}]'::jsonb,
      '');
    raise exception 'FAIL: 확인 완료 후 담당자가 수정했습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- 링크 폐기·재발급·만료, 사진 장수 제한 (업무 2)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-0000000000c1',
                    'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  v_job2 uuid := (select value::uuid from cleaning_ctx where key = 'job2');
  v_link record;
begin
  if not public.revoke_cleaning_link(v_job2) then
    raise exception 'FAIL: 링크 폐기가 실패했습니다';
  end if;
  select * into v_link from public.issue_cleaning_link(v_job2, null);
  insert into cleaning_ctx values ('token2_new', v_link.token);
end $$;

reset role;
set local role anon;

do $$
declare
  v_old text := (select value from cleaning_ctx where key = 'token2');
  v_new text := (select value from cleaning_ctx where key = 'token2_new');
  v_task jsonb;
  i integer;
begin
  -- 재발급하면 옛 링크는 무효, 새 링크만 동작한다.
  if public.get_cleaning_job(v_old) ->> 'status' <> 'invalid' then
    raise exception 'FAIL: 재발급 후 옛 링크가 동작합니다';
  end if;
  v_task := public.get_cleaning_job(v_new);
  if v_task ->> 'status' <> 'ok' then
    raise exception 'FAIL: 재발급한 링크가 동작하지 않습니다';
  end if;

  -- 전 사진 10장까지, 11장째 차단
  for i in 1..10 loop
    perform public.create_cleaning_photo(
      v_new, 'before', 'before-' || i || '.jpg', 'image/jpeg', 1024);
  end loop;
  begin
    perform public.create_cleaning_photo(
      v_new, 'before', 'before-11.jpg', 'image/jpeg', 1024);
    raise exception 'FAIL: 전 사진 11장이 허용됐습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

reset role;

-- 만료: 직접 만료 시각을 과거로 돌리면 조회·수정 모두 차단
update public.cleaning_jobs
set link_expires_at = now() - interval '1 minute'
where id = (select value::uuid from cleaning_ctx where key = 'job2');

set local role anon;
do $$
declare
  v_new text := (select value from cleaning_ctx where key = 'token2_new');
begin
  if public.get_cleaning_job(v_new) ->> 'status' <> 'expired' then
    raise exception 'FAIL: 만료된 링크가 expired로 차단되지 않았습니다';
  end if;
  begin
    perform public.start_cleaning_job(v_new);
    raise exception 'FAIL: 만료된 링크로 작업을 시작했습니다';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
reset role;

-- 폐기 상태 조회 확인
update public.cleaning_jobs
set link_expires_at = now() + interval '1 day', link_revoked_at = now()
where id = (select value::uuid from cleaning_ctx where key = 'job2');

set local role anon;
do $$
declare
  v_new text := (select value from cleaning_ctx where key = 'token2_new');
begin
  if public.get_cleaning_job(v_new) ->> 'status' <> 'revoked' then
    raise exception 'FAIL: 폐기된 링크가 revoked로 차단되지 않았습니다';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 잘못된 토큰 속도 제한: 시간당 30회 실패 뒤에는 유효 토큰도 잠시 막힌다.
-- (SQL Editor에서는 IP 해시가 unknown 기준이라 같은 기준으로 쌓인다.)
-- ---------------------------------------------------------------------------
do $$
declare
  v_token1 text := (select value from cleaning_ctx where key = 'token1');
  i integer;
begin
  for i in 1..30 loop
    perform public.get_cleaning_job(repeat('f', 64));
  end loop;
  if public.get_cleaning_job(v_token1) ->> 'status' <> 'invalid' then
    raise exception 'FAIL: 잘못된 토큰 속도 제한이 동작하지 않습니다';
  end if;
end $$;

reset role;

rollback;

select 'cleaning_test 통과' as result;
