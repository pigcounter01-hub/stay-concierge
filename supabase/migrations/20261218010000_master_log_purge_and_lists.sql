-- Stay Concierge 관리자: 로그 정리(삭제) + 전체 숙소·도움 요청 목록
-- 적용 순서: 20261218000000 적용 후 이 파일을 적용하고, 그 뒤 앱을 배포한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 로그 정리 규칙(서버 강제):
-- - 오류 로그: 30일/90일 이전, 전체 삭제 허용
-- - 감사 로그: 90일/1년(365일) 이전만, 전체 삭제 금지
-- - 알림 로그: 발송 완료(sent) 90일 이전만 (대기·실패 건은 재발송 대상이라 보존)
-- 삭제 행위 자체는 감사 로그에 'log_purge'로 1건 남긴다.
-- 감사 로그를 정리해도 그 기록은 삭제 뒤에 쓰이므로 남는다.
--
-- 전체 목록 정책: 운영자 목록과 같은 목록 조회라 감사 로그를 남기지 않는다.
-- 숙소·운영자 상세 열람(master_get_*)은 기존대로 감사 로그에 기록된다.

-- 감사 로그 액션에 log_purge 추가
alter table public.audit_logs
  drop constraint if exists audit_logs_action_check;
alter table public.audit_logs
  add constraint audit_logs_action_check check (action in (
    'view_operator', 'view_property', 'update_property', 'update_content',
    'subscription_change', 'notification_retry',
    'operator_suspend', 'operator_unsuspend', 'log_purge'
  ));

-- 로그 건수: 화면 표시와 삭제 확인 모달의 예정 건수에 쓴다.
create or replace function public.master_log_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.require_master_aal2();
  select jsonb_build_object(
    'error_total', (select count(*) from public.error_logs),
    'error_older_30', (select count(*) from public.error_logs
      where created_at < now() - interval '30 days'),
    'error_older_90', (select count(*) from public.error_logs
      where created_at < now() - interval '90 days'),
    'audit_total', (select count(*) from public.audit_logs),
    'audit_older_90', (select count(*) from public.audit_logs
      where created_at < now() - interval '90 days'),
    'audit_older_365', (select count(*) from public.audit_logs
      where created_at < now() - interval '365 days'),
    'notification_sent_total', (select count(*) from public.notification_logs
      where status = 'sent'),
    'notification_sent_older_90', (select count(*) from public.notification_logs
      where status = 'sent' and created_at < now() - interval '90 days')
  ) into v_result;
  return v_result;
end;
$$;

-- 로그 정리: p_older_than_days 0은 전체 삭제(오류 로그만 허용).
-- 대량 삭제도 한 번의 delete로 처리하고 삭제 건수를 돌려준다.
create or replace function public.master_purge_logs(
  p_kind text,
  p_older_than_days integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted bigint := 0;
  v_cutoff timestamptz;
begin
  perform public.require_master_aal2();

  if p_kind = 'error' then
    if p_older_than_days not in (0, 30, 90) then
      raise exception '오류 로그는 30일/90일 이전 또는 전체만 삭제할 수 있습니다.';
    end if;
    if p_older_than_days = 0 then
      delete from public.error_logs;
    else
      v_cutoff := now() - make_interval(days => p_older_than_days);
      delete from public.error_logs where created_at < v_cutoff;
    end if;
    get diagnostics v_deleted = row_count;
  elsif p_kind = 'audit' then
    if p_older_than_days not in (90, 365) then
      raise exception '감사 로그는 90일/1년 이전만 삭제할 수 있습니다. 전체 삭제는 금지입니다.';
    end if;
    v_cutoff := now() - make_interval(days => p_older_than_days);
    delete from public.audit_logs where created_at < v_cutoff;
    get diagnostics v_deleted = row_count;
  elsif p_kind = 'notification' then
    if p_older_than_days <> 90 then
      raise exception '알림 로그는 발송 완료 90일 이전만 삭제할 수 있습니다.';
    end if;
    v_cutoff := now() - interval '90 days';
    delete from public.notification_logs
    where status = 'sent' and created_at < v_cutoff;
    get diagnostics v_deleted = row_count;
  else
    raise exception '로그 종류가 올바르지 않습니다.';
  end if;

  -- 삭제 기록은 삭제 뒤에 남긴다(감사 로그 정리 시에도 이 1건은 남는다).
  perform public.write_audit_log(
    'log_purge', null, null, 'log', p_kind,
    case
      when p_older_than_days = 0 then '전체 삭제'
      else p_older_than_days::text || '일 이전 삭제'
    end,
    null,
    jsonb_build_object(
      'kind', p_kind,
      'older_than_days', p_older_than_days,
      'deleted', v_deleted
    )
  );

  return jsonb_build_object(
    'kind', p_kind,
    'older_than_days', p_older_than_days,
    'deleted', v_deleted
  );
end;
$$;

-- 전체 숙소 목록: 운영자 이메일과 미처리 요청 수를 함께 돌려준다.
create or replace function public.master_list_properties(
  p_search text default '',
  p_limit integer default 200
)
returns table (
  id uuid,
  owner_id uuid,
  operator_email text,
  name text,
  type text,
  public_slug text,
  contact_guide text,
  cover_image_url text,
  cover_image_storage_path text,
  cover_image_urls text[],
  cover_image_storage_paths text[],
  published boolean,
  is_active boolean,
  checkout_items jsonb,
  review_url text,
  created_at timestamptz,
  unprocessed_requests bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_master_aal2();
  return query
  select
    p.id,
    p.owner_id,
    coalesce(u.email, ''),
    p.name,
    p.type,
    p.public_slug,
    p.contact_guide,
    p.cover_image_url,
    p.cover_image_storage_path,
    p.cover_image_urls,
    p.cover_image_storage_paths,
    p.published,
    p.is_active,
    p.checkout_items,
    p.review_url,
    p.created_at,
    (select count(*) from public.guest_requests r
      where r.property_id = p.id and r.status <> 'completed')
  from public.properties p
  left join auth.users u on u.id = p.owner_id
  where coalesce(trim(p_search), '') = ''
    or p.name ilike '%' || trim(p_search) || '%'
    or coalesce(u.email, '') ilike '%' || trim(p_search) || '%'
    or p.public_slug ilike '%' || trim(p_search) || '%'
  order by p.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

-- 전체 도움 요청 목록: 상태 필터와 미처리 수(전체 기준)를 함께 돌려준다.
-- 본문은 목록 표시용으로 200자까지만 자른다. 상세는 숙소 상세 열람에서 본다.
create or replace function public.master_list_requests(
  p_status text default '',
  p_limit integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.require_master_aal2();
  if coalesce(p_status, '') not in ('', 'received', 'in_progress', 'completed') then
    raise exception '요청 상태가 올바르지 않습니다.';
  end if;
  select jsonb_build_object(
    'open_count', (select count(*) from public.guest_requests
      where status <> 'completed'),
    'total_count', (select count(*) from public.guest_requests),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'property_id', r.property_id,
        'property_name', p.name,
        'operator_email', coalesce(u.email, ''),
        'type', r.type,
        'body', left(r.body, 200),
        'status', r.status,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      ) order by r.created_at desc)
      from (
        select * from public.guest_requests
        where coalesce(p_status, '') = '' or status = p_status
        order by created_at desc
        limit least(greatest(coalesce(p_limit, 200), 1), 500)
      ) r
      join public.properties p on p.id = r.property_id
      left join auth.users u on u.id = p.owner_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.master_log_counts() from public, anon;
revoke execute on function public.master_purge_logs(text, integer) from public, anon;
revoke execute on function public.master_list_properties(text, integer) from public, anon;
revoke execute on function public.master_list_requests(text, integer) from public, anon;
grant execute on function public.master_log_counts() to authenticated;
grant execute on function public.master_purge_logs(text, integer) to authenticated;
grant execute on function public.master_list_properties(text, integer) to authenticated;
grant execute on function public.master_list_requests(text, integer) to authenticated;
