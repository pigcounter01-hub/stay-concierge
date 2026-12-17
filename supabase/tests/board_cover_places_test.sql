-- 게시판 보완 검증: 주변 장소 20곳 상한, 대표사진 5장·동기화·탈퇴 경로
-- 실행 조건: 20261218000000_board_cover_places.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'board-a@example.invalid', '{}'::jsonb);

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values
  ('00000000-0000-0000-0000-0000000000d2',
   '00000000-0000-0000-0000-0000000000d1',
   '게시판 테스트 숙소', '원룸', 'board-test', true, true);

-- 주변 장소 20곳까지는 되고 21번째는 트리거가 막는다.
insert into public.local_places (property_id, category, name, sort_order)
select '00000000-0000-0000-0000-0000000000d2', '맛집', '장소 ' || n, n * 10
from generate_series(1, 20) as n;

do $$
begin
  begin
    insert into public.local_places (property_id, category, name)
    values ('00000000-0000-0000-0000-0000000000d2', '맛집', '장소 21');
    raise exception 'FAIL: 주변 장소 21번째가 등록됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- 기존 장소 수정은 20곳이어도 된다.
update public.local_places set name = '장소 1 수정'
where property_id = '00000000-0000-0000-0000-0000000000d2' and sort_order = 10;

-- 대표사진 5장 저장 시 첫 장이 단일 컬럼과 동기화된다.
update public.properties
set cover_image_urls = array[
      'https://example.supabase.co/storage/v1/object/public/guide-photos/00000000-0000-0000-0000-0000000000d1/00000000-0000-0000-0000-0000000000d2/cover/00000000-0000-0000-0000-0000000000a1.jpg',
      'https://example.com/ext.jpg'
    ],
    cover_image_storage_paths = array[
      '00000000-0000-0000-0000-0000000000d1/00000000-0000-0000-0000-0000000000d2/cover/00000000-0000-0000-0000-0000000000a1.jpg',
      ''
    ]
where id = '00000000-0000-0000-0000-0000000000d2';

do $$
declare
  v_row public.properties%rowtype;
begin
  select * into v_row from public.properties
  where id = '00000000-0000-0000-0000-0000000000d2';
  if v_row.cover_image_url <> v_row.cover_image_urls[1]
     or v_row.cover_image_storage_path <> v_row.cover_image_storage_paths[1] then
    raise exception 'FAIL: 대표사진 첫 장 동기화가 맞지 않습니다.';
  end if;

  -- 6장은 막힌다.
  begin
    update public.properties
    set cover_image_urls = array[
          'https://example.com/1.jpg', 'https://example.com/2.jpg',
          'https://example.com/3.jpg', 'https://example.com/4.jpg',
          'https://example.com/5.jpg', 'https://example.com/6.jpg'
        ],
        cover_image_storage_paths = array['', '', '', '', '', '']
    where id = '00000000-0000-0000-0000-0000000000d2';
    raise exception 'FAIL: 대표사진 6장이 저장됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- 다른 운영자 경로는 막힌다.
  begin
    update public.properties
    set cover_image_urls = array[
          'https://example.supabase.co/storage/v1/object/public/guide-photos/00000000-0000-0000-0000-0000000000d9/00000000-0000-0000-0000-0000000000d2/cover/00000000-0000-0000-0000-0000000000a9.jpg'
        ],
        cover_image_storage_paths = array[
          '00000000-0000-0000-0000-0000000000d9/00000000-0000-0000-0000-0000000000d2/cover/00000000-0000-0000-0000-0000000000a9.jpg'
        ]
    where id = '00000000-0000-0000-0000-0000000000d2';
    raise exception 'FAIL: 다른 운영자 대표사진 경로가 저장됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

-- 탈퇴 준비 결과에 대표사진 경로가 포함돼야 한다.
set local role service_role;
do $$
declare
  v_prepared jsonb;
begin
  v_prepared := public.prepare_account_deletion(
    '00000000-0000-0000-0000-0000000000d1'
  );
  if not (v_prepared -> 'guide_storage_paths') @>
     '["00000000-0000-0000-0000-0000000000d1/00000000-0000-0000-0000-0000000000d2/cover/00000000-0000-0000-0000-0000000000a1.jpg"]'::jsonb then
    raise exception 'FAIL: 탈퇴 대표사진 경로가 맞지 않습니다: %', v_prepared;
  end if;
end $$;
reset role;

rollback;

select '게시판·대표사진·주변 장소 검증 통과' as result;
