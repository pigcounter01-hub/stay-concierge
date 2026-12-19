-- 부가서비스 확인 링크 만료·폐기
-- 도움 요청 확인 링크(20261217003000: 30일 만료 + revoked_at)와 같은 구조로 맞춘다.
-- 지금까지 부가서비스 확인 링크는 만료도 폐기도 없어, 링크가 새면 신청 내용
-- (이름·메모·결제 안내)을 무기한 볼 수 있었다.
-- 적용 순서: 20261219000000(PR #39) → 20261219010000(PR #41) → 이 파일.
-- 기존 신청은 신청 시각 + 30일로 만료를 채운다. 이미 30일이 지난 신청의
-- 확인 링크는 적용 즉시 만료된다(신청 기록 자체는 지우지 않는다).

alter table public.service_requests
  add column if not exists expires_at timestamptz,
  add column if not exists revoked_at timestamptz;

update public.service_requests
set expires_at = created_at + interval '30 days'
where expires_at is null;

alter table public.service_requests
  alter column expires_at set default (now() + interval '30 days'),
  alter column expires_at set not null;

-- 부가서비스 신청 상태 조회: 토큰 소지자만, 폐기·만료되지 않은 신청 하나만 본다.
create or replace function public.get_service_request(
  p_slug text,
  p_token text
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when sr.id is null then null else jsonb_build_object(
    'id', sr.id,
    'status', sr.status,
    'guest_label', sr.guest_label,
    'note', sr.note,
    'created_at', sr.created_at,
    'decided_at', sr.decided_at,
    'expires_at', sr.expires_at,
    'property_name', p.name,
    'property_slug', p.public_slug,
    'service_item_name', si.name,
    'price_krw', si.price_krw,
    'payment_guide', si.payment_guide
  ) end
  from (
    select s.* from public.service_requests s
    join public.properties pp on pp.id = s.property_id
    where pp.public_slug = p_slug
      and pp.published = true
      and pp.is_active = true
      and not public.is_operator_suspended(pp.owner_id)
      and s.revoked_at is null
      and s.expires_at > now()
      and s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    limit 1
  ) sr
  left join public.properties p on p.id = sr.property_id
  left join public.service_items si on si.id = sr.service_item_id;
$$;

-- 운영자: 본인 숙소 신청의 확인 링크를 폐기한다. 이미 폐기됐으면 그대로 둔다.
create or replace function public.revoke_service_request(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  update public.service_requests sr
  set revoked_at = coalesce(sr.revoked_at, now())
  from public.properties p
  where sr.id = p_id
    and p.id = sr.property_id
    and p.owner_id = auth.uid();
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception '신청을 찾을 수 없습니다.';
  end if;
  return true;
end;
$$;

revoke execute on function public.get_service_request(text, text) from public;
grant execute on function public.get_service_request(text, text) to anon, authenticated;
revoke execute on function public.revoke_service_request(uuid) from public, anon;
grant execute on function public.revoke_service_request(uuid) to authenticated;
