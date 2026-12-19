-- 관리자 퇴사자 자동 회수 + QR 외부 공유 대응 + 마이그레이션 적용 상태 기록
-- 적용 순서: 20261219090000 적용 후. StayInKo DB 적용 금지.

begin;

-- 1. 관리자 만료 ------------------------------------------------------------
alter table public.profiles
  add column if not exists master_expires_at timestamptz;

alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry',
    'operator_suspend', 'operator_unsuspend', 'log_purge',
    'view_community', 'moderate_community',
    'master_expiry_change', 'master_auto_revoke', 'migration_status_change'
  ));

-- 만료된 관리자는 크론이 역할을 내리기 전에도 즉시 차단된다.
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
      and (master_expires_at is null or master_expires_at > now())
  );
$$;

-- 만료 관리자 역할 회수 + 감사 로그. 크론과 관리자 목록 조회가 호출한다.
create or replace function public.expire_masters()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  r record;
begin
  for r in
    select id, master_expires_at from public.profiles
    where role = 'master' and master_expires_at is not null
      and master_expires_at <= now()
    for update
  loop
    update public.profiles
      set role = 'operator', master_expires_at = null
      where id = r.id;
    insert into public.audit_logs
      (actor_id, action, target_operator_id, target_type, target_id, reason, before_value, after_value)
    values
      (r.id, 'master_auto_revoke', r.id, 'profile', r.id::text,
       '관리자 만료일 경과로 자동 회수',
       jsonb_build_object('role', 'master', 'master_expires_at', r.master_expires_at),
       jsonb_build_object('role', 'operator'));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.expire_masters() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('stay-concierge-expire-masters');
exception when others then null;
end;
$$;
select cron.schedule(
  'stay-concierge-expire-masters', '10 18 * * *',
  'select public.expire_masters()'
);

create or replace function public.master_list_admins()
returns table (
  id uuid, email text, display_name text, created_at timestamptz,
  master_expires_at timestamptz, last_sign_in_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  perform public.expire_masters();
  return query
    select p.id, coalesce(u.email, ''), p.display_name, p.created_at,
           p.master_expires_at, u.last_sign_in_at
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.role = 'master'
    order by p.created_at;
end;
$$;

create or replace function public.master_set_admin_expiry(
  p_admin_id uuid, p_expires_at timestamptz, p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before timestamptz;
begin
  perform public.require_master_aal2();
  select master_expires_at into v_before from public.profiles
    where id = p_admin_id and role = 'master' for update;
  if not found then raise exception '관리자 계정을 찾을 수 없습니다.'; end if;
  if p_admin_id = auth.uid() and p_expires_at is not null
     and p_expires_at <= now() + interval '1 day' then
    raise exception '본인 만료일은 하루 뒤보다 이르게 설정할 수 없습니다.';
  end if;
  update public.profiles set master_expires_at = p_expires_at where id = p_admin_id;
  insert into public.audit_logs
    (actor_id, action, target_operator_id, target_type, target_id, reason, before_value, after_value)
  values
    (auth.uid(), 'master_expiry_change', p_admin_id, 'profile', p_admin_id::text,
     v_reason,
     jsonb_build_object('master_expires_at', v_before),
     jsonb_build_object('master_expires_at', p_expires_at));
  perform public.expire_masters();
end;
$$;

-- 2. QR 외부 공유 대응 -------------------------------------------------------
alter table public.properties
  add column if not exists guide_visibility text not null default 'public'
    check (guide_visibility in ('public', 'private')),
  add column if not exists share_code text not null default '',
  add column if not exists qr_version integer not null default 1;
update public.properties
  set share_code = upper(substr(md5(id::text), 1, 8))
  where share_code = '';
grant select (guide_visibility, share_code, qr_version) on public.properties to anon;

-- 비공개 모드: 공개 QR 안내만 닫고 예약 전용 링크는 그대로 동작한다.
create or replace function public.is_property_publicly_visible(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.properties p
    join public.profiles pr on pr.id = p.owner_id
    where p.id = p_property_id
      and p.published = true
      and p.is_active = true
      and p.guide_visibility = 'public'
      and pr.suspended_at is null
  );
$$;

-- QR 재발급: 공개 주소를 바꿔 옛 QR·옛 공유 링크를 즉시 무효화한다.
create or replace function public.reissue_property_qr(p_property_id uuid)
returns table (public_slug text, share_code text, qr_version integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.'; end if;
  loop
    v_slug := 'stay-' || lower(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10));
    exit when not exists (select 1 from public.properties where public_slug = v_slug);
  end loop;
  return query
    update public.properties p
      set public_slug = v_slug,
          share_code = upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 8)),
          qr_version = p.qr_version + 1
      where p.id = p_property_id and p.owner_id = auth.uid()
      returning p.public_slug, p.share_code, p.qr_version;
  if not found then raise exception '본인 숙소를 찾을 수 없습니다.'; end if;
end;
$$;

-- 3. 마이그레이션 적용 상태 --------------------------------------------------
create table if not exists public.migration_status (
  version text primary key,
  description text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'applied', 'failed')),
  error_message text not null default '',
  applied_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.migration_status enable row level security;
-- 정책 없음: 관리자 RPC로만 읽고 쓴다.

insert into public.migration_status (version, description, status, applied_at) values
  ('20261217000000', '초기 스키마', 'applied', now()),
  ('20261217001000', '권한 부여', 'applied', now()),
  ('20261217002000', '안내 사진·공개 검수', 'applied', now()),
  ('20261217003000', '도움 요청', 'applied', now()),
  ('20261217004000', '관리자·알림', 'applied', now()),
  ('20261217005000', '퇴실·만족도', 'applied', now()),
  ('20261217006000', '관리자 MFA RLS', 'applied', now()),
  ('20261217007000', '인증·동의·탈퇴', 'applied', now()),
  ('20261217008000', '운영·안전·글로벌', 'applied', now()),
  ('20261217009000', '안내 사진 업로드', 'applied', now()),
  ('20261217010000', '대표사진 업로드', 'applied', now()),
  ('20261217011000', '경쟁사 기능', 'applied', now()),
  ('20261218000000', '게시판·대표사진·장소', 'applied', now()),
  ('20261218010000', '로그 정리·관리자 목록', 'applied', now()),
  ('20261218020000', '숙소 기본 정보', 'applied', now()),
  ('20261218030000', '공개 RLS·요청 수정', 'applied', now()),
  ('20261218040000', '요청 사진 업로드 수정', 'applied', now()),
  ('20261218050000', '청소', 'applied', now()),
  ('20261219000000', '청소 알림', 'applied', now()),
  ('20261219010000', '데이터 보존', 'applied', now()),
  ('20261219020000', '부가서비스 링크 만료', 'applied', now()),
  ('20261219030000', '버그 헌팅 수정', 'applied', now()),
  ('20261219040000', '운영자 커뮤니티', 'applied', now()),
  ('20261219050000', '엣지 케이스', 'applied', now()),
  ('20261219060000', '게스트 재발급·속도 제한', 'applied', now()),
  ('20261219070000', '동영상·사진 검사', 'applied', now()),
  ('20261219080000', '커뮤니티 자격', 'applied', now()),
  ('20261219090000', '지점·커뮤니티 수정', 'applied', now()),
  ('20261219100000', '관리자 만료·QR·마이그레이션 상태', 'applied', now())
on conflict (version) do update
  set status = 'applied', applied_at = now(), updated_at = now(), error_message = '';

create or replace function public.master_list_migrations()
returns table (
  version text, description text, status text,
  error_message text, applied_at timestamptz, updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  return query
    select m.version, m.description, m.status, m.error_message,
           m.applied_at, m.updated_at
    from public.migration_status m
    order by m.version desc;
end;
$$;

-- 실패 기록·재실행 완료 표시. 사유 필수, 감사 로그 남김.
create or replace function public.master_mark_migration(
  p_version text, p_status text, p_error text, p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
begin
  perform public.require_master_aal2();
  if p_status not in ('pending', 'applied', 'failed') then
    raise exception '상태 값이 올바르지 않습니다.';
  end if;
  insert into public.migration_status (version, status, error_message, applied_at, updated_at)
  values (p_version, p_status, coalesce(p_error, ''),
          case when p_status = 'applied' then now() end, now())
  on conflict (version) do update
    set status = excluded.status,
        error_message = excluded.error_message,
        applied_at = case when excluded.status = 'applied' then now()
                          else public.migration_status.applied_at end,
        updated_at = now();
  insert into public.audit_logs
    (actor_id, action, target_type, target_id, reason, after_value)
  values
    (auth.uid(), 'migration_status_change', 'migration', p_version, v_reason,
     jsonb_build_object('status', p_status, 'error', coalesce(p_error, '')));
end;
$$;

revoke execute on function public.master_list_admins() from public, anon;
revoke execute on function public.master_set_admin_expiry(uuid, timestamptz, text) from public, anon;
revoke execute on function public.reissue_property_qr(uuid) from public, anon;
revoke execute on function public.master_list_migrations() from public, anon;
revoke execute on function public.master_mark_migration(text, text, text, text) from public, anon;
grant execute on function public.master_list_admins() to authenticated;
grant execute on function public.master_set_admin_expiry(uuid, timestamptz, text) to authenticated;
grant execute on function public.reissue_property_qr(uuid) to authenticated;
grant execute on function public.master_list_migrations() to authenticated;
grant execute on function public.master_mark_migration(text, text, text, text) to authenticated;

commit;
