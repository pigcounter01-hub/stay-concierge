-- 지점 구조 + 커뮤니티 글 등록 버그 수정 (분할 실행 2/2)
-- part1 적용 후 실행한다. StayInKo DB에 적용 금지.
begin;

-- 숙소 저장 시 지점 검증·자동 배정:
-- - 지점을 안 골랐으면 기본 지점(없으면 만들어서) 배정
-- - 남의 지점을 고르면 차단
create or replace function public.properties_assign_branch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch_id uuid;
begin
  if new.branch_id is not null then
    if not exists (
      select 1 from public.branches
      where id = new.branch_id and owner_id = new.owner_id
    ) then
      raise exception '본인 지점만 선택할 수 있습니다.';
    end if;
    return new;
  end if;
  -- 계정 삭제 중이면 기본 지점을 되살리지 않는다.
  if not exists (select 1 from public.profiles where id = new.owner_id) then
    return new;
  end if;
  select id into v_branch_id
  from public.branches
  where owner_id = new.owner_id and is_default
  limit 1;
  if v_branch_id is null then
    insert into public.branches (owner_id, name, sort_order, is_default)
    values (new.owner_id, '기본 지점', 0, true)
    on conflict do nothing
    returning id into v_branch_id;
    if v_branch_id is null then
      select id into v_branch_id
      from public.branches
      where owner_id = new.owner_id and is_default
      limit 1;
    end if;
  end if;
  new.branch_id := v_branch_id;
  return new;
end;
$$;

drop trigger if exists properties_assign_branch on public.properties;
create trigger properties_assign_branch
  before insert or update of branch_id, owner_id on public.properties
  for each row execute function public.properties_assign_branch();

-- ---------------------------------------------------------------------------
-- 3. 커뮤니티 글 등록 숙소 검사 수정
--    함수 이름은 기존 호출부 호환을 위해 유지하고 조건만 자격 기준과 맞춘다.
-- ---------------------------------------------------------------------------
create or replace function public.community_assert_own_published_property(
  p_uid uuid,
  p_property_id uuid
)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.properties
    where id = p_property_id and owner_id = p_uid
      and is_active = true
      and btrim(coalesce(operator_name, '')) <> ''
      and btrim(coalesce(address_area, '')) <> ''
      and btrim(coalesce(operator_phone, '')) <> ''
  ) then
    raise exception '기본 정보(운영자 이름·주소·핸드폰)를 입력한 본인 숙소를 선택해 주세요.';
  end if;
end;
$$;

commit;
