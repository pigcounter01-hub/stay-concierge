-- Stay Concierge LITE 1주차 초기 스키마
-- 기준: Stay_Concierge_LITE_v1.2.docx 07 데이터 모델, 08 보안
-- 주의: 새 Supabase 프로젝트에만 적용한다. StayInKo DB에 적용 금지.

create extension if not exists pgcrypto;

-- 프로필: 역할 변경은 서버(service role)만 허용한다.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'operator' check (role in ('operator', 'master')),
  display_name text not null default '',
  created_at timestamptz not null default now()
);

-- 구독: 파일럿은 마스터 수동 관리. 자동 결제 없음.
-- 무료 안내서 1개 + 유료 숙소당 월 9,900원 가설 (2026-12-17 결정)
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete cascade,
  status text not null default 'TRIAL' check (status in ('TRIAL', 'ACTIVE', 'EXPIRED')),
  expires_at timestamptz,
  property_limit integer not null default 1 check (property_limit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 숙소: 사업자번호가 아닌 숙소명 단위
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  type text not null check (type in ('원룸', '오피스텔', '투룸', '레지던스')),
  public_slug text not null unique check (char_length(public_slug) between 1 and 80),
  contact_guide text not null default '',
  cover_image_url text not null default '',
  published boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index properties_owner_idx on public.properties (owner_id);

-- 안내 콘텐츠: 복제 시 콘텐츠만 복사한다 (요청·후기·토큰·구독 복사 금지)
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  category text not null,
  title text not null,
  body text not null default '',
  product_name text not null default '',
  link_url text not null default '',
  visibility text not null default 'private' check (visibility in ('public', 'private')),
  sort_order integer not null default 0,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index content_items_property_idx on public.content_items (property_id, sort_order);

-- updated_at 자동 갱신
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();
create trigger properties_set_updated_at
  before update on public.properties
  for each row execute function public.set_updated_at();
create trigger content_items_set_updated_at
  before update on public.content_items
  for each row execute function public.set_updated_at();

-- 마스터 여부: RLS 재귀를 피하기 위해 security definer 사용
create or replace function public.is_master()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master'
  );
$$;

-- 가입 시 프로필과 체험 구독을 서버가 생성한다. 클라이언트가 role을 정할 수 없다.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, role, display_name)
  values (new.id, 'operator', coalesce(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;
  insert into public.subscriptions (owner_id, status, property_limit)
  values (new.id, 'TRIAL', 1)
  on conflict (owner_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.properties enable row level security;
alter table public.content_items enable row level security;

-- profiles: 본인 조회, 마스터 전체 조회(읽기 전용). 삽입/역할 변경 정책 없음 = 서버만 가능.
create policy profiles_select_own_or_master
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_master());

-- 본인 표시 이름만 수정 가능하고 role은 바꿀 수 없다.
create policy profiles_update_own_name
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = 'operator');

-- subscriptions: 본인/마스터 조회만. 상태 변경은 마스터 서버 작업(후속 주차, MFA+감사 로그)으로만.
create policy subscriptions_select_own_or_master
  on public.subscriptions for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master());

-- properties: 운영자는 본인 숙소만 전체 작업, 마스터는 읽기 전용 조회.
create policy properties_select_own_or_master
  on public.properties for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master());

create policy properties_insert_own
  on public.properties for insert
  to authenticated
  with check (owner_id = auth.uid());

create policy properties_update_own
  on public.properties for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy properties_delete_own
  on public.properties for delete
  to authenticated
  using (owner_id = auth.uid());

-- 공개 QR: 발행·활성 숙소의 기본 정보만 익명 조회 가능 (2주차 공개 안내용)
create policy properties_select_published_public
  on public.properties for select
  to anon
  using (published = true and is_active = true);

-- content_items: 숙소 소유자만 작업, 마스터 읽기 전용, 공개 콘텐츠만 익명 조회.
create policy content_items_select_owner_or_master
  on public.content_items for select
  to authenticated
  using (
    public.is_master()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

create policy content_items_write_owner
  on public.content_items for all
  to authenticated
  using (
    exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

create policy content_items_select_public
  on public.content_items for select
  to anon
  using (
    visibility = 'public'
    and exists (
      select 1 from public.properties p
      where p.id = property_id and p.published = true and p.is_active = true
    )
  );
