-- 게스트 요청 사진 업로드 수정 검증
-- 실행 조건: 20261218040000_request_photo_upload_fix.sql 적용 후
--   개발 DB에서만 실행. 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 수정 전에는 anon이 storage.objects에 insert할 때
-- "permission denied for table attachments"로 실패해야 한다.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c3', 'reqphoto-ok@example.invalid');

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000d4',
   '00000000-0000-0000-0000-0000000000c3',
   '요청 사진 숙소', '원룸', 'reqphoto-public', true, true);

-- 요청 접수 + 첨부 경로 발급 (anon RPC 경로 그대로)
set local role anon;

do $$
declare
  v record;
  v_att record;
begin
  select * into v
  from public.submit_guest_request(
    'reqphoto-public', '시설', '사진 첨부 테스트', 'reqphoto-idem-key-1');
  if v.token is null then
    raise exception 'FAIL: 도움 요청 토큰이 발급되지 않았습니다';
  end if;

  select * into v_att
  from public.create_request_attachment(
    v.token, 'test.png', 'image/png', 1024);
  if v_att.storage_path is null then
    raise exception 'FAIL: 첨부 경로가 발급되지 않았습니다';
  end if;

  -- 헬퍼 판정: 발급 경로는 true, 임의 경로는 false
  if not public.is_request_photo_upload_path(v_att.storage_path) then
    raise exception 'FAIL: 발급 경로가 업로드 가능으로 판정되지 않았습니다';
  end if;
  if public.is_request_photo_upload_path('requests/nope/nope.png') then
    raise exception 'FAIL: 임의 경로가 업로드 가능으로 판정됐습니다';
  end if;

  -- 실제 업로드(insert 정책) 통과: 권한 오류 없이 들어가야 한다.
  insert into storage.objects (bucket_id, name)
  values ('request-photos', v_att.storage_path);

  -- 발급받지 않은 경로는 정책에 막혀야 한다.
  begin
    insert into storage.objects (bucket_id, name)
    values ('request-photos', 'requests/nope/nope.png');
    raise exception 'FAIL: 발급받지 않은 경로 업로드가 허용됐습니다';
  exception when insufficient_privilege then
    null;
  end;

  -- anon은 여전히 attachments를 직접 읽을 수 없어야 한다.
  begin
    perform id from public.attachments limit 1;
    raise exception 'FAIL: anon이 attachments를 조회했습니다';
  exception when insufficient_privilege then
    null;
  end;
end $$;

reset role;

rollback;

select '요청 사진 업로드 수정 테스트 통과' as result;
