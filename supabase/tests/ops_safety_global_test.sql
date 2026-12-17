-- 미완성 항목 보완 검증: 오류 로그, 운영자 정지, 동영상 URL, 스팸 규칙.
-- 개발 DB에서만 실행한다. 전체 롤백되므로 데이터가 남지 않는다.
begin;

-- 오류 로그 테이블·정책 존재
select count(*) as error_logs_table
from information_schema.tables
where table_schema = 'public' and table_name = 'error_logs';

select policyname
from pg_policies
where schemaname = 'public' and tablename = 'error_logs'
order by policyname;

-- 정지 컬럼과 동영상 컬럼 존재
select table_name, column_name
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'profiles' and column_name in ('suspended_at', 'suspension_reason'))
    or (table_name = 'content_items' and column_name = 'video_url')
  )
order by table_name, column_name;

-- 스팸 규칙: 링크 3개는 거부, 정상 문구는 통과
do $$
begin
  begin
    perform public.reject_spam_text('https://a.com https://b.com https://c.com');
    raise exception 'FAIL: 링크 3개가 통과했습니다.';
  exception when others then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  perform public.reject_spam_text('세탁기가 안 돌아가요.');
end;
$$;

-- anon은 오류 로그를 조회할 수 없어야 한다 (insert만 허용)
set local role anon;
do $$
begin
  begin
    perform count(*) from public.error_logs;
    raise exception 'FAIL: anon이 error_logs를 조회했습니다.';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

rollback;
