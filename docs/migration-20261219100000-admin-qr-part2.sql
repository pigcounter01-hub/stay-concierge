-- 관리자 만료·QR·마이그레이션 상태 (2/2)
begin;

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
