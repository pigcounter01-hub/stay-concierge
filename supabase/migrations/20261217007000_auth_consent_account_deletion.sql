-- Stay Concierge LITE 회원가입·로그인 보완: 약관·개인정보 동의 기록 + 회원 탈퇴 준비
-- 적용 순서: 20261217006000 적용 후 이 파일을 적용하고, 그 뒤 앱과
-- Edge Function(delete-account)을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 삭제 순서 설계 (기존 FK cascade 확인 결과):
-- - auth.users 삭제 → profiles cascade → subscriptions/properties/operator_settings
--   cascade → content_items/guest_requests/checkout_reports/feedback/
--   self_help_events cascade → request_events/attachments/notification_logs cascade.
-- - 단, storage 객체(request-photos)는 FK cascade로 지워지지 않으므로
--   Edge Function이 경로 목록을 받아 먼저 지운다.
-- - audit_logs: actor_id는 on delete restrict, target_operator_id/property_id는
--   set null. 감사 로그는 운영 기록으로 남기되 탈퇴 회원 식별 내용은 익명화한다.
--   마스터 계정과 감사 로그 작성 이력이 있는 계정은 탈퇴를 차단한다.

-- 동의 기록 컬럼: 가입 시점의 약관·개인정보 버전과 동의 시각.
-- 기존 회원은 null이며, 재동의 정책은 법률 검토 후 확정한다.
alter table public.profiles
  add column if not exists terms_version text
    check (terms_version is null or char_length(terms_version) between 1 and 100),
  add column if not exists terms_agreed_at timestamptz,
  add column if not exists privacy_version text
    check (privacy_version is null or char_length(privacy_version) between 1 and 100),
  add column if not exists privacy_agreed_at timestamptz;

-- 동의 기록은 클라이언트가 직접 고칠 수 없게 표시 이름만 수정 허용한다.
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- 가입 트리거: 클라이언트가 보낸 동의 버전을 기록하고, 동의 시각은
-- 서버 시각(now())으로 남긴다. role은 여전히 서버가 operator로 고정한다.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_terms_version text := nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'terms_version', '')), 100), '');
  v_privacy_version text := nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'privacy_version', '')), 100), '');
begin
  insert into public.profiles (
    id, role, display_name,
    terms_version, terms_agreed_at,
    privacy_version, privacy_agreed_at
  )
  values (
    new.id, 'operator', coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    v_terms_version, case when v_terms_version is null then null else now() end,
    v_privacy_version, case when v_privacy_version is null then null else now() end
  )
  on conflict (id) do nothing;
  insert into public.subscriptions (owner_id, status, property_limit)
  values (new.id, 'TRIAL', 1)
  on conflict (owner_id) do nothing;
  return new;
end;
$$;

-- 탈퇴 준비 (Edge Function 전용): 탈퇴 가능 여부를 확인하고, 공개 안내를
-- 먼저 종료한 뒤 지워야 할 사진 경로 목록을 돌려준다.
-- 이 단계에서 실패하면 계정과 데이터는 그대로 남는다(숙소만 미발행 상태).
create or replace function public.prepare_account_deletion(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_paths jsonb;
  v_property_count integer;
begin
  select role into v_role from public.profiles where id = p_user_id;
  if v_role is null then
    raise exception '계정을 찾을 수 없습니다.';
  end if;
  if v_role = 'master' then
    raise exception '마스터 계정은 탈퇴할 수 없습니다. 권한을 넘긴 뒤 서버에서 처리해 주세요.';
  end if;
  if exists (select 1 from public.audit_logs where actor_id = p_user_id) then
    raise exception '감사 로그 작성 이력이 있는 계정은 탈퇴할 수 없습니다. 운영자에게 문의해 주세요.';
  end if;

  update public.properties
  set published = false, is_active = false
  where owner_id = p_user_id;

  select count(*) into v_property_count
  from public.properties where owner_id = p_user_id;

  select coalesce(jsonb_agg(a.storage_path), '[]'::jsonb) into v_paths
  from public.attachments a
  join public.properties p on p.id = a.property_id
  where p.owner_id = p_user_id;

  return jsonb_build_object(
    'storage_paths', v_paths,
    'property_count', v_property_count
  );
end;
$$;

-- 감사 로그 익명화 (Edge Function 전용): 로그 자체(행위·시각)는 운영 기록으로
-- 남기고, 탈퇴 회원을 식별할 수 있는 대상·사유·전후 값을 지운다.
-- target_operator_id/property_id는 계정 삭제 시 FK가 set null로 만든다.
create or replace function public.anonymize_account_audit(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.audit_logs
  set target_id = '',
      reason = '[탈퇴 회원 익명화]',
      before_value = null,
      after_value = null
  where target_operator_id = p_user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 탈퇴 RPC는 service role(Edge Function)만 호출할 수 있다.
revoke execute on function public.prepare_account_deletion(uuid)
  from public, anon, authenticated;
revoke execute on function public.anonymize_account_audit(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
grant execute on function public.anonymize_account_audit(uuid) to service_role;
