-- 20261219040000_community_board.sql 분할 실행 11/13
-- 원본: supabase/migrations/20261219040000_community_board.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part13. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part13까지 끝나기 전에는 PR을 병합하지 않는다. 마지막 조각 전까지 테이블·RPC는 잠긴 상태다.

begin;

-- 조회(서명 URL) 판정: 글 사진은 인증 운영자, 완료 사진은 당사자·관리자만.
create or replace function public.can_view_community_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.community_photos ph
    left join public.community_help_posts h on h.id = ph.help_post_id
    left join public.community_market_posts m on m.id = ph.market_post_id
    where ph.storage_path = p_name
      and ph.uploaded_at is not null
      and (
        ph.owner_id = auth.uid()
        or public.is_master_aal2()
        or (
          ph.kind = 'post'
          and public.community_is_verified(auth.uid())
          and coalesce(h.hidden_at, m.hidden_at) is null
          and not public.community_blocked_pair(
            coalesce(h.author_id, m.author_id), auth.uid())
        )
        or (
          ph.kind = 'completion'
          and h.id is not null
          and (h.author_id = auth.uid() or h.matched_helper_id = auth.uid())
        )
      )
  );
$$;

drop policy if exists community_photos_upload_issued_path on storage.objects;
create policy community_photos_upload_issued_path
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'community-photos'
    and public.is_community_photo_upload_path(name)
  );

drop policy if exists community_photos_select_viewer on storage.objects;
create policy community_photos_select_viewer
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'community-photos'
    and public.can_view_community_photo(name)
  );

drop policy if exists community_photos_delete_owner on storage.objects;
create policy community_photos_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'community-photos'
    and split_part(name, '/', 1) = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- 9. 관리자 RPC (전체 글·신고, 숨김/처리) + 감사 로그
-- ---------------------------------------------------------------------------
alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry',
    'operator_suspend', 'operator_unsuspend', 'log_purge',
    'view_community', 'moderate_community'
  ));

create or replace function public.master_community_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  perform public.require_master_aal2();
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason)
  values (v_uid, 'view_community', 'community', '', '');
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'open_help_count', (
        select count(*) from public.community_help_posts
        where status = 'open' and deadline_at > now()
          and hidden_at is null),
      'open_market_count', (
        select count(*) from public.community_market_posts
        where status = 'open' and hidden_at is null),
      'open_report_count', (
        select count(*) from public.community_reports where status = 'open'),
      'completed_count',
        (select count(*) from public.community_help_posts
          where status = 'completed')
        + (select count(*) from public.community_market_posts
          where status = 'completed')
    ),
    'help_posts', coalesce((
      select jsonb_agg(public.community_help_json(h, v_uid)
        order by h.created_at desc)
      from (
        select * from public.community_help_posts
        order by created_at desc limit 200
      ) h
    ), '[]'::jsonb),
    'market_posts', coalesce((
      select jsonb_agg(public.community_market_json(m, v_uid)
        order by m.created_at desc)
      from (
        select * from public.community_market_posts
        order by created_at desc limit 200
      ) m
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'target_type', r.target_type,
        'target_id', r.target_id,
        'target_title', coalesce(
          (select left(description, 80) from public.community_help_posts
           where id = r.target_id),
          (select title from public.community_market_posts
           where id = r.target_id),
          ''),
        'reporter_name', coalesce(
          (select display_name from public.profiles
           where id = r.reporter_id), ''),
        'reason', r.reason,
        'detail', r.detail,
        'status', r.status,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from (
        select * from public.community_reports
        order by created_at desc limit 200
      ) r
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.master_community_moderate(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public.require_master_aal2();
  if p_target_type not in ('help', 'market') then
    raise exception '대상이 올바르지 않아요.';
  end if;
  if p_action = 'hide' then
    if char_length(v_reason) < 2 then
      raise exception '숨김 사유를 2자 이상 입력해 주세요.';
    end if;
    if p_target_type = 'help' then
      update public.community_help_posts
      set hidden_at = now(), hidden_reason = v_reason
      where id = p_target_id;
    else
      update public.community_market_posts
      set hidden_at = now(), hidden_reason = v_reason
      where id = p_target_id;
    end if;
    if not found then
      raise exception '글을 찾을 수 없습니다.';
    end if;
  elsif p_action = 'unhide' then
    if p_target_type = 'help' then
      update public.community_help_posts
      set hidden_at = null, hidden_reason = ''
      where id = p_target_id;
    else
      update public.community_market_posts
      set hidden_at = null, hidden_reason = ''
      where id = p_target_id;
    end if;
    if not found then
      raise exception '글을 찾을 수 없습니다.';
    end if;
  elsif p_action in ('resolve_report', 'dismiss_report') then
    update public.community_reports
    set status = case
          when p_action = 'resolve_report' then 'resolved' else 'dismissed' end,
        resolved_at = now(),
        resolved_by = v_uid,
        resolution_reason = v_reason
    where id = p_target_id and target_type = p_target_type;
    if not found then
      raise exception '신고를 찾을 수 없습니다.';
    end if;
  else
    raise exception '처리 종류가 올바르지 않아요.';
  end if;
  insert into public.audit_logs (
    actor_id, action, target_type, target_id, reason)
  values (v_uid, 'moderate_community', p_target_type,
    p_target_id::text, p_action || ': ' || v_reason);
end;
$$;

commit;
