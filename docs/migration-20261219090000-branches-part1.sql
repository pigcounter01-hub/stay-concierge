-- 지점 구조 + 커뮤니티 글 등록 버그 수정.
-- 적용 순서: 이 마이그레이션(분할본 part1→part2 (이 파일은 1/2)) 운영 적용 → PR 병합 → 배포.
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

commit;
