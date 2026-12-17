-- 숙소 대표사진 직접 업로드 검증: 경로 검증·소유권·정지·탈퇴 경로
-- 실행 조건: 20261217010000_cover_photo_upload.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 실제 Storage 업로드/공개 URL 조회는 라이브 검증이 따로 필요하다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'cover-photo-a@example.invalid', '{}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e2', 'cover-photo-b@example.invalid', '{}'::jsonb);

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000f1',
   '00000000-0000-0000-0000-0000000000e1',
   '대표사진 테스트 숙소 A', '원룸', 'cover-photo-a', true, true),
  ('00000000-0000-0000-0000-0000000000f2',
   '00000000-0000-0000-0000-0000000000e2',
   '대표사진 테스트 숙소 B', '원룸', 'cover-photo-b', true, true);

-- 올바른 대표사진 경로는 저장되고, 다른 운영자 경로는 트리거가 막는다.
update public.properties
set cover_image_storage_path =
      '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/cover/00000000-0000-0000-0000-0000000000b1.jpg',
    cover_image_url =
      'https://example.supabase.co/storage/v1/object/public/guide-photos/00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/cover/00000000-0000-0000-0000-0000000000b1.jpg'
where id = '00000000-0000-0000-0000-0000000000f1';

do $$
begin
  begin
    update public.properties
    set cover_image_storage_path =
          '00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/cover/00000000-0000-0000-0000-0000000000b2.jpg',
        cover_image_url =
          'https://example.supabase.co/storage/v1/object/public/guide-photos/00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/cover/00000000-0000-0000-0000-0000000000b2.jpg'
    where id = '00000000-0000-0000-0000-0000000000f1';
    raise exception 'FAIL: 다른 운영자 대표사진 경로가 저장됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  begin
    update public.properties
    set cover_image_url = 'https://example.com/other.jpg'
    where id = '00000000-0000-0000-0000-0000000000f1';
    raise exception 'FAIL: 경로와 어긋난 대표사진 주소가 저장됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- 경로 소유권 함수: 본인 대표사진만 업로드 가능, 타 운영자는 불가.
select set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '00000000-0000-0000-0000-0000000000e1',
    'role', 'authenticated',
    'aal', 'aal1'
  )::text,
  true
);
set local role authenticated;
do $$
begin
  if not public.can_manage_guide_photo(
    '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/cover/00000000-0000-0000-0000-0000000000b1.jpg',
    true,
    true
  ) then
    raise exception 'FAIL: 본인 대표사진 경로가 거부됐습니다.';
  end if;
  if public.can_manage_guide_photo(
    '00000000-0000-0000-0000-0000000000e2/00000000-0000-0000-0000-0000000000f2/cover/00000000-0000-0000-0000-0000000000b2.jpg',
    true,
    true
  ) then
    raise exception 'FAIL: 타 운영자 대표사진 경로가 허용됐습니다.';
  end if;
end $$;
reset role;

-- 정지된 운영자는 대표사진 업로드가 막히지만 삭제 정리 경로는 열린다.
update public.profiles
set suspended_at = now(), suspension_reason = '테스트'
where id = '00000000-0000-0000-0000-0000000000e1';

select set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '00000000-0000-0000-0000-0000000000e1',
    'role', 'authenticated',
    'aal', 'aal1'
  )::text,
  true
);
set local role authenticated;
do $$
declare
  v_path text :=
    '00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/cover/00000000-0000-0000-0000-0000000000b1.jpg';
begin
  if public.can_manage_guide_photo(v_path, true, true) then
    raise exception 'FAIL: 정지 운영자의 대표사진 업로드가 허용됐습니다.';
  end if;
  if not public.can_manage_guide_photo(v_path, false, false) then
    raise exception 'FAIL: 정지 운영자의 대표사진 정리가 막혔습니다.';
  end if;
end $$;
reset role;

update public.profiles
set suspended_at = null, suspension_reason = ''
where id = '00000000-0000-0000-0000-0000000000e1';

-- 탈퇴 준비 결과에 대표사진 경로가 포함돼야 한다.
set local role service_role;
do $$
declare
  v_prepared jsonb;
begin
  v_prepared := public.prepare_account_deletion(
    '00000000-0000-0000-0000-0000000000e1'
  );
  if not (v_prepared -> 'guide_storage_paths') @>
     '["00000000-0000-0000-0000-0000000000e1/00000000-0000-0000-0000-0000000000f1/cover/00000000-0000-0000-0000-0000000000b1.jpg"]'::jsonb then
    raise exception 'FAIL: 탈퇴 대표사진 경로가 맞지 않습니다: %', v_prepared;
  end if;
end $$;
reset role;

rollback;

select '대표사진 업로드 검증 통과' as result;
