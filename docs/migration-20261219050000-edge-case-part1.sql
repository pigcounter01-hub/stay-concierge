-- 20261219050000_edge_case_fixes.sql 분할 실행 1/8
-- 원본: supabase/migrations/20261219050000_edge_case_fixes.sql (브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part8. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part8까지 끝나기 전에는 PR을 병합하지 않는다. 권한은 함수마다 같은 조각에서 적용된다.

begin;

-- ---------------------------------------------------------------------------
-- 1. 도움 요청 확인 링크 재발급 (숙소 소유 운영자만)
--    기존 토큰은 즉시 무효가 되고, 폐기(revoked_at)·만료 상태도 함께 풀린다.
--    원문 토큰은 이 반환값으로 한 번만 전달하고 DB에는 해시만 남긴다.
-- ---------------------------------------------------------------------------
create or replace function public.reissue_request_token(p_request_id uuid)
returns table (token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_token text;
  v_expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select gr.status into v_status
  from public.guest_requests gr
  join public.properties p on p.id = gr.property_id
  where gr.id = p_request_id and p.owner_id = auth.uid()
  for update of gr;
  if not found then
    raise exception '요청을 찾을 수 없습니다.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.guest_requests gr
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      expires_at = now() + interval '30 days',
      revoked_at = null
  where gr.id = p_request_id
  returning gr.expires_at into v_expires_at;

  insert into public.request_events (request_id, actor_type, status, message)
  values (p_request_id, 'operator', v_status, '확인 링크 재발급');

  return query select v_token, v_expires_at;
end;
$$;

revoke execute on function public.reissue_request_token(uuid)
  from public, anon;
grant execute on function public.reissue_request_token(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 커뮤니티 자동 마감 (pg_cron 전용, 앱 역할 실행 금지)
--    - 마감(deadline_at)이 지난 open 긴급 도움 글: cancelled로 종료하고
--      대기 중(pending) 지원을 rejected로 정리한다(수동 취소와 동일).
--    - 등록 후 30일이 지난 open 물품 글: cancelled로 종료하고
--      대기 중 문의를 rejected로 정리한다.
--    matched/reserved 글은 진행 중 거래라 건드리지 않는다.
-- ---------------------------------------------------------------------------
create or replace function public.community_auto_close()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_help bigint := 0;
  v_market bigint := 0;
begin
  with closed as (
    update public.community_help_posts
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = null,
        cancel_reason = '자동 마감: 마감 시간이 지났습니다.'
    where status = 'open' and deadline_at <= now()
    returning id
  ), rejected as (
    update public.community_help_applications a
    set status = 'rejected'
    from closed c
    where a.post_id = c.id and a.status = 'pending'
    returning a.id
  )
  select count(*) into v_help from closed;

  with closed as (
    update public.community_market_posts
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = null,
        cancel_reason = '자동 마감: 등록 후 30일이 지났습니다.'
    where status = 'open' and created_at < now() - interval '30 days'
    returning id
  ), rejected as (
    update public.community_market_inquiries i
    set status = 'rejected'
    from closed c
    where i.post_id = c.id and i.status = 'pending'
    returning i.id
  )
  select count(*) into v_market from closed;

  return jsonb_build_object(
    'help_closed', v_help,
    'market_closed', v_market
  );
end;
$$;

comment on function public.community_auto_close() is
  '마감 지난 open 긴급 도움 글과 30일 지난 open 물품 글을 cancelled로 자동 마감. pg_cron 전용.';

revoke all on function public.community_auto_close()
  from public, anon, authenticated;

-- pg_cron 등록: 확장이 있을 때만 등록한다(20261219010000에서 이미 켰다).
-- 확장이 없으면 마이그레이션을 실패시키지 않고 건너뛴다. 그 경우 대시보드
-- Database -> Extensions에서 pg_cron을 켠 뒤 이 파일을 다시 적용하면 된다.
-- 실행 시각: 매일 18:40 UTC(다음 날 03:40 KST, 보존 정리 18:20 뒤).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('stay-concierge-community-auto-close');
    exception
      when others then
        null; -- 작업이 아직 없으면 무시한다.
    end;
    perform cron.schedule(
      'stay-concierge-community-auto-close',
      '40 18 * * *',
      'select public.community_auto_close()'
    );
  else
    raise notice 'pg_cron 확장이 없어 자동 마감 스케줄 등록을 건너뜁니다.';
  end if;
end;
$$;

commit;
