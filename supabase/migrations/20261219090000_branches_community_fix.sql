-- 지점 구조 + 커뮤니티 글 등록 버그 수정.
-- 적용 순서: 이 마이그레이션(분할본 part1→part2) 운영 적용 → PR 병합 → 배포.
-- StayInKo DB에 적용 금지. Stay Concierge 프로젝트 전용이다.
--
-- 1) 커뮤니티: 자격은 등록+기본정보 완료로 완화됐는데 글 등록·수정 RPC의
--    숙소 검사가 옛 "발행 숙소" 기준이라 미발행 숙소 운영자가 등록에 실패했다.
--    검사를 자격 기준과 같은 조건으로 맞춘다.
-- 2) 지점: 아이디 하나로 여러 숙소를 지점(브랜드/그룹)으로 나눠 운영한다.
--    기존 숙소는 기본 지점에 자동 배정하고, 새 숙소도 지점을 안 고르면
--    기본 지점으로 들어간다. 지점 삭제 시 숙소는 기본 지점으로 이동한다(FK set null + 트리거).
begin;

-- ---------------------------------------------------------------------------
-- 1. 지점 테이블
-- ---------------------------------------------------------------------------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists branches_owner_idx
  on public.branches (owner_id, sort_order, created_at);

-- 운영자당 기본 지점은 하나만.
create unique index if not exists branches_one_default_idx
  on public.branches (owner_id) where is_default;

-- 같은 운영자 안에서 지점 이름 중복 방지(대소문자·공백 무시).
create unique index if not exists branches_owner_name_idx
  on public.branches (owner_id, lower(btrim(name)));

drop trigger if exists branches_set_updated_at on public.branches;
create trigger branches_set_updated_at
  before update on public.branches
  for each row execute function public.set_updated_at();

alter table public.branches enable row level security;

drop policy if exists branches_select_own_or_master on public.branches;
create policy branches_select_own_or_master
  on public.branches for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master_aal2());

drop policy if exists branches_insert_own on public.branches;
create policy branches_insert_own
  on public.branches for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists branches_update_own on public.branches;
create policy branches_update_own
  on public.branches for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists branches_delete_own on public.branches;
create policy branches_delete_own
  on public.branches for delete
  to authenticated
  using (owner_id = auth.uid());

revoke all on public.branches from public, anon;
grant select, insert, update, delete on public.branches to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 숙소의 지점 소속
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists branch_id uuid
  references public.branches (id) on delete set null;

create index if not exists properties_branch_idx
  on public.properties (branch_id);

-- 지점 소속은 운영 내부 정보라 공개(anon) 조회에서 제외한다.
revoke select (branch_id) on public.properties from anon;

-- 기존 운영자에게 기본 지점을 만들고 기존 숙소를 전부 배정한다.
insert into public.branches (owner_id, name, sort_order, is_default)
select distinct p.owner_id, '기본 지점', 0, true
from public.properties p
where not exists (
  select 1 from public.branches b
  where b.owner_id = p.owner_id and b.is_default
);

update public.properties p
set branch_id = b.id
from public.branches b
where b.owner_id = p.owner_id
  and b.is_default
  and p.branch_id is null;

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

-- 자격 완화(080000)가 빠뜨린 노쇼 쓰기 제한을 복원하고 안내 문구를 새 기준으로 맞춘다.
create or replace function public.community_assert_verified()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if public.is_operator_suspended(v_uid) then
    raise exception '정지된 계정은 커뮤니티를 이용할 수 없습니다.';
  end if;
  if not public.community_is_verified(v_uid) then
    raise exception '숙소를 등록하고 기본 정보(운영자 이름·주소·핸드폰)를 입력한 운영자만 이용할 수 있습니다.';
  end if;
  if (
    select count(*) from public.community_noshow_reports
    where reported_id = v_uid
  ) >= 3 then
    raise exception '노쇼가 3회 이상 누적되어 커뮤니티 글쓰기·지원이 제한됐어요. 관리자에게 문의해 주세요.';
  end if;
  return v_uid;
end;
$$;

revoke execute on function public.community_assert_verified()
  from public, anon, authenticated;

create or replace function public.community_assert_viewer()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if public.is_master_aal2() then
    return v_uid;
  end if;
  if public.is_operator_suspended(v_uid) then
    raise exception '정지된 계정은 커뮤니티를 이용할 수 없습니다.';
  end if;
  if not public.community_is_verified(v_uid) then
    raise exception '숙소를 등록하고 기본 정보(운영자 이름·주소·핸드폰)를 입력한 운영자만 이용할 수 있습니다.';
  end if;
  return v_uid;
end;
$$;

revoke execute on function public.community_assert_viewer()
  from public, anon, authenticated;

commit;
