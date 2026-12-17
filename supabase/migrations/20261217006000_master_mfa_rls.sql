-- Stay Concierge LITE 6주차 보안 점검: 마스터 조회 정책에 MFA 강제
-- 적용 순서: 20261217005000 적용 후 이 파일을 적용한다. 배포보다 먼저 적용할 것.
-- 주의: 새 Supabase 프로젝트 stay-concierge에만 적용한다. StayInKo DB에 적용 금지.
--
-- 문제: 1·3주차 RLS 정책이 public.is_master()(역할만 확인)를 사용해,
-- 마스터 계정이 MFA(aal2) 없이 로그인해도 테이블을 직접 조회할 수 있었다.
-- 마스터 RPC의 require_master_aal2와 감사 로그를 우회하는 경로이므로
-- 모든 마스터 조회 정책을 public.is_master_aal2()로 교체한다.
-- 운영자 본인 데이터 조회는 기존과 동일하다.

drop policy if exists profiles_select_own_or_master on public.profiles;
create policy profiles_select_own_or_master
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_master_aal2());

drop policy if exists subscriptions_select_own_or_master on public.subscriptions;
create policy subscriptions_select_own_or_master
  on public.subscriptions for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master_aal2());

drop policy if exists properties_select_own_or_master on public.properties;
create policy properties_select_own_or_master
  on public.properties for select
  to authenticated
  using (owner_id = auth.uid() or public.is_master_aal2());

drop policy if exists content_items_select_owner_or_master on public.content_items;
create policy content_items_select_owner_or_master
  on public.content_items for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists guest_requests_select_owner_or_master on public.guest_requests;
create policy guest_requests_select_owner_or_master
  on public.guest_requests for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists request_events_select_owner_or_master on public.request_events;
create policy request_events_select_owner_or_master
  on public.request_events for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1
      from public.guest_requests r
      join public.properties p on p.id = r.property_id
      where r.id = request_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists attachments_select_owner_or_master on public.attachments;
create policy attachments_select_owner_or_master
  on public.attachments for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

-- 알림 로그: 요청 알림과 퇴실 알림 모두 숙소 운영자가 조회할 수 있게 한다.
-- (기존 정책은 guest_requests 경유만 허용해 퇴실 알림 행이 운영자에게 안 보였다)
drop policy if exists notification_logs_select_owner_or_master on public.notification_logs;
create policy notification_logs_select_owner_or_master
  on public.notification_logs for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1
      from public.guest_requests r
      join public.properties p on p.id = r.property_id
      where r.id = request_id and p.owner_id = auth.uid()
    )
    or exists (
      select 1
      from public.checkout_reports c
      join public.properties p on p.id = c.property_id
      where c.id = checkout_report_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists self_help_select_owner_or_master on public.self_help_events;
create policy self_help_select_owner_or_master
  on public.self_help_events for select
  to authenticated
  using (
    public.is_master_aal2()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.owner_id = auth.uid()
    )
  );

-- 사진 서명 URL 발급 조회도 마스터+MFA로 제한한다.
drop policy if exists request_photos_select_owner_or_master on storage.objects;
create policy request_photos_select_owner_or_master
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'request-photos'
    and (
      public.is_master_aal2()
      or exists (
        select 1
        from public.attachments a
        join public.properties p on p.id = a.property_id
        where a.storage_path = name
          and p.owner_id = auth.uid()
      )
    )
  );
