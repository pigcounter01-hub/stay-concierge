-- 20261219050000_edge_case_fixes.sql 분할 실행 6/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

-- ---------------------------------------------------------------------------
-- 5. 신고 누적 자동 정지
--    app_settings 키-값 테이블에 임계값을 둔다(기본 5). 신고 접수 시 글
--    작성자에 대한 미처리(open) 신고의 서로 다른 신고자 수가 임계값 이상이면
--    profiles.suspended_at을 설정한다. 이미 정지된 계정은 건드리지 않는다.
--    정지 해제는 기존 관리자 RPC(master_set_operator_suspension)로 한다.
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key check (char_length(key) between 1 and 100),
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from public, anon, authenticated;
-- 직접 조회 정책·grant 없음: 값은 RPC 내부에서만 읽는다.

insert into public.app_settings (key, value)
values ('community_report_suspend_threshold', '5'::jsonb)
on conflict (key) do nothing;

-- 신고 재정의: 기존 검증·속도 제한에 자동 정지를 추가한다.
-- 노쇼 제한 중에도 신고는 가능하게 viewer 확인을 쓴다.
create or replace function public.community_report(
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_detail text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.community_assert_viewer();
  v_author uuid;
  v_threshold integer;
  v_reporters bigint;
begin
  if p_reason not in (
    'spam', 'fraud', 'prohibited_item', 'abuse', 'privacy', 'other') then
    raise exception '신고 사유를 선택해 주세요.';
  end if;
  if char_length(coalesce(p_detail, '')) > 1000 then
    raise exception '내용이 너무 길어요. 줄여서 입력해 주세요.';
  end if;
  if p_target_type = 'help' then
    select author_id into v_author
    from public.community_help_posts where id = p_target_id;
  elsif p_target_type = 'market' then
    select author_id into v_author
    from public.community_market_posts where id = p_target_id;
  else
    raise exception '신고 대상이 올바르지 않아요.';
  end if;
  if v_author is null then
    raise exception '글을 찾을 수 없습니다.';
  end if;
  if v_author = v_uid then
    raise exception '내 글은 신고할 수 없어요.';
  end if;
  perform pg_advisory_xact_lock(hashtext('community:report:' || v_uid::text));
  if exists (
    select 1 from public.community_reports
    where reporter_id = v_uid and target_type = p_target_type
      and target_id = p_target_id
  ) then
    raise exception '이미 신고한 글이에요.';
  end if;
  if (
    select count(*) from public.community_reports
    where reporter_id = v_uid and created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception '신고가 너무 많아요. 잠시 뒤 다시 시도해 주세요.';
  end if;
  insert into public.community_reports (
    reporter_id, target_type, target_id, reason, detail)
  values (v_uid, p_target_type, p_target_id, p_reason,
    trim(coalesce(p_detail, '')));

  -- 작성자 기준 서로 다른 신고자 수(미처리 신고만, 긴급·물품 합산).
  select case
           when value #>> '{}' ~ '^[0-9]+$'
             then (value #>> '{}')::integer
           else 5
         end
  into v_threshold
  from public.app_settings
  where key = 'community_report_suspend_threshold';
  v_threshold := greatest(coalesce(v_threshold, 5), 1);

  select count(distinct r.reporter_id) into v_reporters
  from public.community_reports r
  where r.status = 'open'
    and (
      (r.target_type = 'help' and exists (
        select 1 from public.community_help_posts h
        where h.id = r.target_id and h.author_id = v_author))
      or (r.target_type = 'market' and exists (
        select 1 from public.community_market_posts m
        where m.id = r.target_id and m.author_id = v_author))
    );

  if v_reporters >= v_threshold then
    update public.profiles
    set suspended_at = now(),
        suspension_reason =
          '신고 누적 자동 정지: 서로 다른 신고자 ' || v_reporters::text
          || '명 (임계값 ' || v_threshold::text || ')'
    where id = v_author and suspended_at is null;
  end if;
end;
$$;

revoke execute on function public.community_report(text, uuid, text, text)
  from public, anon;
grant execute on function public.community_report(text, uuid, text, text)
  to authenticated;

-- 관리자(MFA): 신고 자동 정지 임계값 변경. 감사 로그를 남긴다.
create or replace function public.master_set_report_threshold(
  p_threshold integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_before jsonb;
begin
  perform public.require_master_aal2();
  if p_threshold is null or p_threshold not between 1 and 100 then
    raise exception '임계값은 1~100 사이로 입력해 주세요.';
  end if;
  select value into v_before
  from public.app_settings
  where key = 'community_report_suspend_threshold';
  insert into public.app_settings (key, value, updated_by, updated_at)
  values ('community_report_suspend_threshold',
          to_jsonb(p_threshold), v_uid, now())
  on conflict (key) do update
    set value = excluded.value,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason,
    before_value, after_value)
  values (v_uid, 'moderate_community', 'app_settings',
    'community_report_suspend_threshold',
    '신고 자동 정지 임계값 변경', v_before, to_jsonb(p_threshold));
  return p_threshold;
end;
$$;

revoke execute on function public.master_set_report_threshold(integer)
  from public, anon;
grant execute on function public.master_set_report_threshold(integer)
  to authenticated;

commit;
