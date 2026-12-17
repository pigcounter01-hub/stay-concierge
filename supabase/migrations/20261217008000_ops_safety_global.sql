-- Stay Concierge LITE 미완성 항목 보완: 오류 로그, 운영자 정지, 동영상 안내, 스팸 규칙
-- 적용 순서: 20261217007000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
-- pgcrypto 함수는 extensions 스키마에 있으므로 필요하면 extensions.로 한정한다.

-- 1. 안내 동영상 URL (MP4/WebM/MOV https). 업로드 Storage는 후속이며 URL 방식이다.
alter table public.content_items
  add column if not exists video_url text not null default ''
    check (
      video_url = ''
      or (
        video_url ~ '^https://'
        and lower(video_url) ~ '\.(mp4|webm|mov)(\?.*)?$'
        and char_length(video_url) <= 2000
      )
    );
grant select (video_url) on public.content_items to anon;

-- 2. 운영자 정지. 정지 해제는 suspended_at을 비우는 방식이라 이력은 감사 로그에 남는다.
alter table public.profiles
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text not null default ''
    check (char_length(suspension_reason) <= 500);
-- profiles update 권한은 표시 이름만 허용된 상태(07000)를 유지한다.

create or replace function public.is_operator_suspended(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = p_owner_id and suspended_at is not null
  );
$$;
revoke execute on function public.is_operator_suspended(uuid) from public;
grant execute on function public.is_operator_suspended(uuid) to anon, authenticated;

-- 감사 로그 이벤트 타입 확장: 새 액션은 이 체크에 추가한다.
alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry',
    'operator_suspend', 'operator_unsuspend'
  ));

create or replace function public.master_set_operator_suspension(
  p_operator_id uuid,
  p_suspended boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := public.require_reason(p_reason);
  v_before jsonb;
  v_role text;
begin
  perform public.require_master_aal2();
  select role, jsonb_build_object(
    'suspended_at', suspended_at,
    'suspension_reason', suspension_reason
  )
  into v_role, v_before
  from public.profiles
  where id = p_operator_id;
  if v_role is null then
    raise exception '운영자를 찾을 수 없습니다.';
  end if;
  if v_role = 'master' then
    raise exception '마스터 계정은 정지할 수 없습니다.';
  end if;
  update public.profiles
  set suspended_at = case when p_suspended then now() else null end,
      suspension_reason = case when p_suspended then v_reason else '' end
  where id = p_operator_id;
  perform public.write_audit_log(
    case when p_suspended then 'operator_suspend' else 'operator_unsuspend' end,
    p_operator_id, null, 'operator', p_operator_id::text, v_reason,
    v_before,
    jsonb_build_object('suspended', p_suspended)
  );
end;
$$;
revoke execute on function public.master_set_operator_suspension(uuid, boolean, text)
  from public, anon;
grant execute on function public.master_set_operator_suspension(uuid, boolean, text)
  to authenticated;

-- 운영자 목록에 정지 상태 포함. 반환 타입이 바뀌어 drop 후 재생성한다.
drop function if exists public.master_list_operators(text, text);
create function public.master_list_operators(
  p_search text default '',
  p_status text default ''
)
returns table (
  id uuid,
  email text,
  display_name text,
  role text,
  created_at timestamptz,
  subscription_status text,
  subscription_expires_at timestamptz,
  property_limit integer,
  property_count bigint,
  suspended_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  if coalesce(p_status, '') not in ('', 'TRIAL', 'ACTIVE', 'EXPIRED') then
    raise exception '구독 상태가 올바르지 않습니다.';
  end if;
  return query
  select
    pr.id,
    coalesce(u.email, ''),
    pr.display_name,
    pr.role,
    pr.created_at,
    coalesce(s.status, 'TRIAL'),
    s.expires_at,
    coalesce(s.property_limit, 1),
    (select count(*) from public.properties p where p.owner_id = pr.id),
    pr.suspended_at
  from public.profiles pr
  left join auth.users u on u.id = pr.id
  left join public.subscriptions s on s.owner_id = pr.id
  where (
      coalesce(trim(p_search), '') = ''
      or pr.display_name ilike '%' || trim(p_search) || '%'
      or coalesce(u.email, '') ilike '%' || trim(p_search) || '%'
      or pr.id::text = trim(p_search)
    )
    and (coalesce(p_status, '') = '' or coalesce(s.status, 'TRIAL') = p_status)
  order by pr.created_at desc
  limit 200;
end;
$$;
revoke execute on function public.master_list_operators(text, text) from public, anon;
grant execute on function public.master_list_operators(text, text) to authenticated;

-- 정지된 운영자의 공개 안내 중단: 공개 정책에 정지 여부 추가.
drop policy if exists properties_select_published_public on public.properties;
create policy properties_select_published_public
  on public.properties for select
  to anon
  using (
    published = true
    and is_active = true
    and not public.is_operator_suspended(owner_id)
  );

drop policy if exists content_items_select_public on public.content_items;
create policy content_items_select_public
  on public.content_items for select
  to anon
  using (
    visibility = 'public'
    and reviewed_at is not null
    and exists (
      select 1 from public.properties p
      where p.id = property_id
        and p.published = true
        and p.is_active = true
        and not public.is_operator_suspended(p.owner_id)
    )
  );

-- 3. 공개 접수 스팸 규칙 + 정지 숙소 접수 차단 (요청·퇴실·만족도 공통 트리거).
create or replace function public.reject_spam_text(p_text text)
returns void
language plpgsql
immutable
as $$
declare
  v_links integer;
begin
  select count(*) into v_links
  from regexp_matches(coalesce(p_text, ''), '(https?://|www\.)[^\s]+', 'gi');
  if v_links > 2 then
    raise exception '링크는 최대 2개까지만 넣을 수 있어요.';
  end if;
  if coalesce(p_text, '') ~* '(카지노|바카라|토토|스포츠[[:space:]]*베팅|성인[[:space:]]*(광고|채팅|만남))' then
    raise exception '광고성으로 보이는 내용은 접수할 수 없어요.';
  end if;
end;
$$;

create or replace function public.guard_public_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.properties where id = new.property_id;
  if v_owner is not null and public.is_operator_suspended(v_owner) then
    raise exception '현재 접수가 중단된 숙소입니다.';
  end if;
  if tg_table_name = 'guest_requests' then
    perform public.reject_spam_text(new.body);
  elsif tg_table_name = 'checkout_reports' then
    perform public.reject_spam_text(new.note);
  elsif tg_table_name = 'feedback' then
    perform public.reject_spam_text(new.comment);
  end if;
  return new;
end;
$$;

drop trigger if exists guest_requests_guard_public on public.guest_requests;
create trigger guest_requests_guard_public
  before insert on public.guest_requests
  for each row execute function public.guard_public_submission();
drop trigger if exists checkout_reports_guard_public on public.checkout_reports;
create trigger checkout_reports_guard_public
  before insert on public.checkout_reports
  for each row execute function public.guard_public_submission();
drop trigger if exists feedback_guard_public on public.feedback;
create trigger feedback_guard_public
  before insert on public.feedback
  for each row execute function public.guard_public_submission();

-- 4. 자체 오류 로그. 개인정보를 담지 않는 전제이며, 클라이언트가 정제해 보낸다.
-- event_type은 text라 새 타입 추가 시 마이그레이션이 필요 없다.
create table if not exists public.error_logs (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (char_length(event_type) between 1 and 50),
  message text not null check (char_length(message) between 1 and 500),
  path text not null default '' check (char_length(path) <= 200),
  user_agent text not null default '' check (char_length(user_agent) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists error_logs_created_idx
  on public.error_logs (created_at desc);

alter table public.error_logs enable row level security;

drop policy if exists error_logs_insert_public on public.error_logs;
create policy error_logs_insert_public
  on public.error_logs for insert
  to anon, authenticated
  with check (true);

drop policy if exists error_logs_select_master on public.error_logs;
create policy error_logs_select_master
  on public.error_logs for select
  to authenticated
  using (public.is_master_aal2());

revoke all on public.error_logs from public, anon, authenticated;
grant insert on public.error_logs to anon, authenticated;
grant select on public.error_logs to authenticated;
