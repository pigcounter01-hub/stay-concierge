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

commit;
