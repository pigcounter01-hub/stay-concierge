-- 20261218050000_cleaning.sql 분할 실행 4/5: 담당자 RPC(시작·저장·제출·사진)
-- 원본: supabase/migrations/20261218050000_cleaning.sql (1221줄, 브라우저 붙여넣기 한계로 분할)
-- 실행 순서: part1 → part2 → part3 → part4 → part5. 순서를 바꾸지 않는다.
-- 각 조각은 독립 트랜잭션이고 재실행 안전(멱등)하다. 중간에 실패하면 그 조각부터 다시 실행한다.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB 적용 금지.
-- part5까지 끝나기 전에는 앱을 배포하지 않는다(권한 grant가 part5에 있다).

begin;

create or replace function public.start_cleaning_job(p_token text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if v_job.status = 'in_progress' then
    return v_job.status;
  end if;
  update public.cleaning_jobs
  set status = 'in_progress',
      started_at = coalesce(started_at, now())
  where id = v_job.id;
  perform public.cleaning_log_event(
    v_job.id, 'cleaner',
    case when v_job.status = 'rejected' then 'resumed' else 'started' end,
    ''
  );
  return 'in_progress';
end;
$$;

-- 중간 저장: 체크 상태와 메모만 바꾼다. 예정/반려 상태면 진행 중으로 넘어간다.
create or replace function public.save_cleaning_progress(
  p_token text,
  p_checklist jsonb,
  p_memo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_checklist jsonb;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if char_length(trim(coalesce(p_memo, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  v_checklist := public.cleaning_assert_same_items(v_job.checklist, p_checklist);

  update public.cleaning_jobs
  set checklist = v_checklist,
      cleaner_memo = trim(coalesce(p_memo, '')),
      status = 'in_progress',
      started_at = coalesce(started_at, now())
  where id = v_job.id;

  if v_job.status in ('scheduled', 'rejected') then
    perform public.cleaning_log_event(
      v_job.id, 'cleaner',
      case when v_job.status = 'rejected' then 'resumed' else 'started' end,
      ''
    );
  end if;
  return true;
end;
$$;

-- 완료 제출: 체크리스트 전부 완료가 조건이다. 제출 뒤에는 반려 전까지 수정 불가.
create or replace function public.submit_cleaning_job(
  p_token text,
  p_checklist jsonb,
  p_memo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_checklist jsonb;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  if char_length(trim(coalesce(p_memo, ''))) > 1000 then
    raise exception '메모는 1000자 이하로 입력해 주세요.';
  end if;
  v_checklist := public.cleaning_assert_same_items(v_job.checklist, p_checklist);
  if exists (
    select 1 from jsonb_array_elements(v_checklist) as item
    where coalesce((item ->> 'done')::boolean, false) = false
  ) then
    raise exception '체크리스트를 모두 완료한 뒤 제출해 주세요.';
  end if;

  update public.cleaning_jobs
  set checklist = v_checklist,
      cleaner_memo = trim(coalesce(p_memo, '')),
      status = 'submitted',
      started_at = coalesce(started_at, now()),
      submitted_at = now(),
      reviewed_at = null,
      review_reason = ''
  where id = v_job.id;

  perform public.cleaning_log_event(v_job.id, 'cleaner', 'submitted', '');
  return true;
end;
$$;

-- 사진 업로드 자리 발급: 토큰이 유효하고 수정 가능한 상태일 때만 경로를 만든다.
-- Storage 업로드 정책은 이 경로가 존재할 때만 anon 업로드를 허용한다.
create or replace function public.create_cleaning_photo(
  p_token text,
  p_kind text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer
)
returns table (photo_id uuid, storage_path text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_photo public.cleaning_photos%rowtype;
  v_ext text;
begin
  if p_kind not in ('before', 'after') then
    raise exception '사진 구분이 올바르지 않습니다.';
  end if;
  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception '사진은 JPEG, PNG, WebP만 올릴 수 있습니다.';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 5242880 then
    raise exception '사진은 장당 5MB 이하만 올릴 수 있습니다.';
  end if;

  v_job := public.cleaning_assert_token_job(p_token, true);

  -- 업로드하다 만 자리(1시간 지난 미완료)는 정리해 장수 제한을 막지 않게 한다.
  delete from public.cleaning_photos
  where job_id = v_job.id
    and uploaded_at is null
    and created_at < now() - interval '1 hour';

  if (
    select count(*) from public.cleaning_photos
    where job_id = v_job.id and kind = p_kind
  ) >= 10 then
    raise exception '사진은 전/후 각각 최대 10장까지 올릴 수 있습니다.';
  end if;

  v_ext := case p_content_type
    when 'image/jpeg' then 'jpg'
    when 'image/png' then 'png'
    else 'webp'
  end;
  insert into public.cleaning_photos
    (job_id, property_id, kind, storage_path, file_name, content_type, size_bytes)
  values
    (v_job.id, v_job.property_id, p_kind,
     'cleaning/' || v_job.id::text || '/' || gen_random_uuid()::text || '.' || v_ext,
     left(coalesce(p_file_name, ''), 200), p_content_type, p_size_bytes)
  returning * into v_photo;

  return query select v_photo.id, v_photo.storage_path;
end;
$$;

create or replace function public.confirm_cleaning_photo(
  p_token text,
  p_photo_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_count integer;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  update public.cleaning_photos
  set uploaded_at = coalesce(uploaded_at, now())
  where id = p_photo_id and job_id = v_job.id;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 잘못 올린 사진 제거(제출 전만). 메타데이터를 지우면 운영자 서명 URL 조회와
-- 담당자 목록에서 사라진다. 버킷 객체는 정책상 누구도 열 수 없게 된다.
create or replace function public.delete_cleaning_photo(
  p_token text,
  p_photo_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.cleaning_jobs%rowtype;
  v_count integer;
begin
  v_job := public.cleaning_assert_token_job(p_token, true);
  delete from public.cleaning_photos
  where id = p_photo_id and job_id = v_job.id;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;


-- 중간 상태 보안: 담당자 RPC 실행 권한은 part5에서 grant한다.
revoke execute on function public.start_cleaning_job(text) from public, anon, authenticated;
revoke execute on function public.save_cleaning_progress(text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.submit_cleaning_job(text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.create_cleaning_photo(text, text, text, text, integer) from public, anon, authenticated;
revoke execute on function public.confirm_cleaning_photo(text, uuid) from public, anon, authenticated;
revoke execute on function public.delete_cleaning_photo(text, uuid) from public, anon, authenticated;

commit;
