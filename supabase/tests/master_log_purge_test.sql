-- 관리자 로그 정리 + 전체 숙소·요청 목록 검증
-- 실행 조건: 20261218010000_master_log_purge_and_lists.sql 적용 후 개발 DB에서만 실행.
-- 전체 트랜잭션 롤백으로 데이터가 남지 않는다.
-- 관리자 MFA 세션 흉내: auth.uid/aal 클레임을 set_config로 주입한다.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'purge-master@example.invalid', '{}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e2', 'purge-operator@example.invalid', '{}'::jsonb);

update public.profiles set role = 'master'
where id = '00000000-0000-0000-0000-0000000000e1';

insert into public.properties (id, owner_id, name, type, public_slug, published, is_active)
values ('00000000-0000-0000-0000-0000000000e3',
        '00000000-0000-0000-0000-0000000000e2',
        '정리 테스트 숙소', '원룸', 'purge-test', true, true);

insert into public.guest_requests (property_id, type, body, status, token_hash)
values ('00000000-0000-0000-0000-0000000000e3', '시설', '미처리 요청', 'received',
        repeat('a', 64));

-- 오래된 로그와 최근 로그를 섞어 넣는다.
insert into public.error_logs (event_type, message, created_at) values
  ('window_error', 'old error', now() - interval '100 days'),
  ('window_error', 'recent error', now());
insert into public.audit_logs (actor_id, action, created_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'view_operator', now() - interval '400 days'),
  ('00000000-0000-0000-0000-0000000000e1', 'view_operator', now());

-- 관리자 + MFA(aal2) 세션으로 전환
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","aal":"aal2","role":"authenticated"}',
  true);
set local role authenticated;

do $$
declare
  v_counts jsonb;
  v_result jsonb;
  v_props integer;
  v_requests jsonb;
begin
  v_counts := public.master_log_counts();
  if (v_counts ->> 'error_older_90')::bigint < 1
     or (v_counts ->> 'audit_older_365')::bigint < 1 then
    raise exception 'FAIL: 로그 건수가 맞지 않습니다: %', v_counts;
  end if;

  -- 감사 로그 전체 삭제는 금지
  begin
    perform public.master_purge_logs('audit', 0);
    raise exception 'FAIL: 감사 로그 전체 삭제가 허용됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;

  -- 오류 로그 90일 이전 삭제 후 최근 건은 남는다.
  v_result := public.master_purge_logs('error', 90);
  if (v_result ->> 'deleted')::bigint < 1 then
    raise exception 'FAIL: 오류 로그가 삭제되지 않았습니다.';
  end if;
  if not exists (select 1 from public.error_logs where message = 'recent error') then
    raise exception 'FAIL: 최근 오류 로그까지 삭제됐습니다.';
  end if;

  -- 감사 로그 1년 이전 삭제 후에도 log_purge 기록 1건이 남는다.
  v_result := public.master_purge_logs('audit', 365);
  if not exists (
    select 1 from public.audit_logs
    where action = 'log_purge'
      and actor_id = '00000000-0000-0000-0000-0000000000e1'
  ) then
    raise exception 'FAIL: 로그 정리 감사 기록이 없습니다.';
  end if;

  -- 전체 숙소·요청 목록
  select count(*) into v_props from public.master_list_properties('정리 테스트');
  if v_props <> 1 then
    raise exception 'FAIL: 전체 숙소 목록 검색이 맞지 않습니다: %', v_props;
  end if;
  v_requests := public.master_list_requests('');
  if (v_requests ->> 'open_count')::bigint < 1 then
    raise exception 'FAIL: 미처리 요청 수가 맞지 않습니다: %', v_requests;
  end if;
end $$;

-- MFA 없는 세션(aal1)은 차단
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","aal":"aal1","role":"authenticated"}',
  true);

do $$
begin
  begin
    perform public.master_purge_logs('error', 0);
    raise exception 'FAIL: MFA 없는 세션의 로그 삭제가 허용됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    perform public.master_list_properties('');
    raise exception 'FAIL: MFA 없는 세션의 숙소 목록 조회가 허용됐습니다.';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
end $$;

reset role;
rollback;

select 'master_log_purge_test 통과' as result;
