import { supabase } from './supabase'
import { CLEANING_LIST_LIMIT } from './listLimit'
import {
  CLEANING_PHOTOS_BUCKET,
  normalizeChecklist,
  type CleaningChecklistItem,
  type CleaningEvent,
  type CleaningJob,
  type CleaningPhoto,
  type CleaningPhotoKind,
  type CleaningStatus,
  type CleaningTaskView,
} from './cleaning'

/**
 * 청소 API. 쓰기는 전부 서버 RPC(security definer)가 검증하고,
 * 운영자 조회는 RLS(본인 숙소만)로 제한된다.
 * 토큰 원문은 발급 응답으로 한 번만 오고 DB에는 해시만 남는다.
 */

function client() {
  if (!supabase) throw new Error('Supabase가 연결되지 않았습니다.')
  return supabase
}

// token_hash는 가져오지 않는다(컬럼 권한도 운영자에게 주지 않는다).
const JOB_COLUMNS =
  'id,property_id,scheduled_at,assignee_name,assignee_contact,instructions,checklist,share_address,share_access,status,cleaner_memo,started_at,submitted_at,reviewed_at,review_reason,link_issued_at,link_expires_at,link_revoked_at,created_at,updated_at'

interface CleaningJobRow {
  id: string
  property_id: string
  scheduled_at: string
  assignee_name: string
  assignee_contact: string
  instructions: string
  checklist: unknown
  share_address: boolean
  share_access: boolean
  status: CleaningStatus
  cleaner_memo: string
  started_at: string | null
  submitted_at: string | null
  reviewed_at: string | null
  review_reason: string
  link_issued_at: string | null
  link_expires_at: string | null
  link_revoked_at: string | null
  created_at: string
  updated_at: string
}

function toJob(row: CleaningJobRow): CleaningJob {
  return {
    id: row.id,
    propertyId: row.property_id,
    scheduledAt: row.scheduled_at,
    assigneeName: row.assignee_name ?? '',
    assigneeContact: row.assignee_contact ?? '',
    instructions: row.instructions ?? '',
    checklist: normalizeChecklist(row.checklist),
    shareAddress: Boolean(row.share_address),
    shareAccess: Boolean(row.share_access),
    status: row.status,
    cleanerMemo: row.cleaner_memo ?? '',
    startedAt: row.started_at,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    reviewReason: row.review_reason ?? '',
    linkIssuedAt: row.link_issued_at,
    linkExpiresAt: row.link_expires_at,
    linkRevokedAt: row.link_revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** 운영자: 본인 숙소 청소 일정만 RLS로 조회된다. */
export async function fetchCleaningJobs(propertyIds: string[]): Promise<CleaningJob[]> {
  if (propertyIds.length === 0) return []
  const { data, error } = await client()
    .from('cleaning_jobs')
    .select(JOB_COLUMNS)
    .in('property_id', propertyIds)
    .order('scheduled_at', { ascending: false })
    .limit(CLEANING_LIST_LIMIT)
  if (error) throw new Error(error.message)
  return (data as CleaningJobRow[]).map(toJob)
}

export interface CleaningTemplate {
  propertyId: string
  items: string[]
}

/** 숙소별 체크리스트 템플릿. 없으면 null(화면에서 기본 항목을 보여준다). */
export async function fetchCleaningTemplate(
  propertyId: string,
): Promise<CleaningTemplate | null> {
  const { data, error } = await client()
    .from('cleaning_checklist_templates')
    .select('property_id,items')
    .eq('property_id', propertyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as { property_id: string; items: unknown }
  return {
    propertyId: row.property_id,
    items: Array.isArray(row.items)
      ? row.items.filter((item): item is string => typeof item === 'string')
      : [],
  }
}

export async function saveCleaningTemplate(input: {
  propertyId: string
  items: string[]
}): Promise<void> {
  const { error } = await client().rpc('save_cleaning_template', {
    p_property_id: input.propertyId,
    p_items: input.items,
  })
  if (error) throw new Error(error.message)
}

export interface CleaningJobInput {
  propertyId: string
  scheduledAt: string
  assigneeName: string
  assigneeContact: string
  instructions: string
  checklistItems: string[]
  shareAddress: boolean
  shareAccess: boolean
}

/** 일정 등록. 체크리스트는 이 시점 스냅샷으로 저장돼 템플릿 변경에 영향받지 않는다. */
export async function createCleaningJob(input: CleaningJobInput): Promise<string> {
  const { data, error } = await client().rpc('create_cleaning_job', {
    p_property_id: input.propertyId,
    p_scheduled_at: input.scheduledAt,
    p_assignee_name: input.assigneeName.trim(),
    p_assignee_contact: input.assigneeContact.trim(),
    p_instructions: input.instructions.trim(),
    p_checklist: input.checklistItems.map((label) => ({ label, done: false })),
    p_share_address: input.shareAddress,
    p_share_access: input.shareAccess,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function updateCleaningJob(
  jobId: string,
  input: Omit<CleaningJobInput, 'propertyId' | 'checklistItems'>,
): Promise<void> {
  const { error } = await client().rpc('update_cleaning_job', {
    p_job_id: jobId,
    p_scheduled_at: input.scheduledAt,
    p_assignee_name: input.assigneeName.trim(),
    p_assignee_contact: input.assigneeContact.trim(),
    p_instructions: input.instructions.trim(),
    p_share_address: input.shareAddress,
    p_share_access: input.shareAccess,
  })
  if (error) throw new Error(error.message)
}

export interface IssuedCleaningLink {
  token: string
  expiresAt: string
}

/**
 * 비공개 링크 발급/재발급. 재발급하면 이전 링크는 즉시 무효가 된다.
 * expiresAt이 null이면 서버 기본값(일정+48시간, 최소 발급+24시간)을 쓴다.
 */
export async function issueCleaningLink(
  jobId: string,
  expiresAt: string | null,
): Promise<IssuedCleaningLink> {
  const { data, error } = await client().rpc('issue_cleaning_link', {
    p_job_id: jobId,
    p_expires_at: expiresAt,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('링크 발급 결과를 받지 못했어요.')
  return { token: row.token as string, expiresAt: row.expires_at as string }
}

export async function revokeCleaningLink(jobId: string): Promise<void> {
  const { error } = await client().rpc('revoke_cleaning_link', { p_job_id: jobId })
  if (error) throw new Error(error.message)
}

/** 운영자 확인/반려. 반려 사유는 서버에서도 필수로 검증한다. */
export async function reviewCleaningJob(input: {
  jobId: string
  decision: 'confirmed' | 'rejected'
  reason: string
}): Promise<void> {
  const { error } = await client().rpc('review_cleaning_job', {
    p_job_id: input.jobId,
    p_decision: input.decision,
    p_reason: input.reason.trim(),
  })
  if (error) throw new Error(error.message)
}

export async function fetchCleaningEvents(jobId: string): Promise<CleaningEvent[]> {
  const { data, error } = await client()
    .from('cleaning_events')
    .select('actor_type,event_type,message,created_at')
    .eq('job_id', jobId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as Array<Record<string, unknown>>).map((row) => ({
    actorType: row.actor_type as CleaningEvent['actorType'],
    eventType: row.event_type as CleaningEvent['eventType'],
    message: (row.message as string) ?? '',
    createdAt: row.created_at as string,
  }))
}

/** 운영자 사진 조회: 비공개 버킷 단기 서명 URL(10분). */
export async function fetchCleaningPhotos(jobId: string): Promise<CleaningPhoto[]> {
  const db = client()
  const { data, error } = await db
    .from('cleaning_photos')
    .select('id,job_id,kind,storage_path,file_name,created_at')
    .eq('job_id', jobId)
    .not('uploaded_at', 'is', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  const photos: CleaningPhoto[] = []
  for (const row of data as Array<Record<string, unknown>>) {
    const { data: signed, error: signError } = await db.storage
      .from(CLEANING_PHOTOS_BUCKET)
      .createSignedUrl(row.storage_path as string, 600)
    photos.push({
      id: row.id as string,
      jobId: row.job_id as string,
      kind: row.kind as CleaningPhotoKind,
      fileName: (row.file_name as string) ?? '',
      createdAt: row.created_at as string,
      signedUrl: !signError && signed?.signedUrl ? signed.signedUrl : undefined,
    })
  }
  return photos
}

// ---------------------------------------------------------------------------
// 담당자(로그인 없음, 업무 토큰만)
// ---------------------------------------------------------------------------

export type CleaningTaskResult =
  | { state: 'ok'; task: CleaningTaskView }
  | { state: 'invalid' | 'expired' | 'revoked' }

/** 토큰으로 자기 업무 하나만 조회한다. 타 업무·연락처는 응답에 없다. */
export async function fetchCleaningTask(token: string): Promise<CleaningTaskResult> {
  const { data, error } = await client().rpc('get_cleaning_job', { p_token: token })
  if (error) throw new Error(error.message)
  const row = (data ?? { status: 'invalid' }) as Record<string, unknown>
  if (row.status !== 'ok') {
    const state =
      row.status === 'expired' || row.status === 'revoked' ? row.status : 'invalid'
    return { state }
  }
  const photos = Array.isArray(row.photos)
    ? (row.photos as Array<Record<string, unknown>>).map((photo) => ({
        id: photo.id as string,
        jobId: '',
        kind: photo.kind as CleaningPhotoKind,
        fileName: (photo.file_name as string) ?? '',
        createdAt: photo.created_at as string,
      }))
    : []
  return {
    state: 'ok',
    task: {
      propertyName: (row.property_name as string) ?? '',
      scheduledAt: row.scheduled_at as string,
      assigneeName: (row.assignee_name as string) ?? '',
      instructions: (row.instructions as string) ?? '',
      checklist: normalizeChecklist(row.checklist),
      cleanerMemo: (row.cleaner_memo as string) ?? '',
      status: row.job_status as CleaningStatus,
      submittedAt: (row.submitted_at as string | null) ?? null,
      reviewReason: (row.review_reason as string) ?? '',
      address: (row.address as string) ?? '',
      accessGuide: (row.access_guide as string) ?? '',
      doorCode: (row.door_code as string) ?? '',
      photos,
      linkExpiresAt: (row.link_expires_at as string | null) ?? null,
    },
  }
}

export async function startCleaningTask(token: string): Promise<void> {
  const { error } = await client().rpc('start_cleaning_job', { p_token: token })
  if (error) throw new Error(error.message)
}

/** 중간 저장. 서버가 체크리스트 항목 자체는 바꾸지 못하게 검증한다(done만 변경). */
export async function saveCleaningProgress(input: {
  token: string
  checklist: CleaningChecklistItem[]
  memo: string
}): Promise<void> {
  const { error } = await client().rpc('save_cleaning_progress', {
    p_token: input.token,
    p_checklist: input.checklist,
    p_memo: input.memo.trim(),
  })
  if (error) throw new Error(error.message)
}

/** 완료 제출. 제출 뒤에는 반려 전까지 수정할 수 없다. */
export async function submitCleaningTask(input: {
  token: string
  checklist: CleaningChecklistItem[]
  memo: string
}): Promise<void> {
  const { error } = await client().rpc('submit_cleaning_job', {
    p_token: input.token,
    p_checklist: input.checklist,
    p_memo: input.memo.trim(),
  })
  if (error) throw new Error(error.message)
}

/**
 * 사진 업로드: 토큰 검증으로 저장 경로를 발급받은 뒤 비공개 버킷에 올리고
 * 완료를 확인한다. 발급받지 않은 경로에는 업로드 정책이 열리지 않는다.
 * 호출 전에 compressImage로 EXIF 제거·압축을 마친 파일을 넘긴다.
 */
export async function uploadCleaningPhoto(input: {
  token: string
  kind: CleaningPhotoKind
  file: File
}): Promise<string> {
  const db = client()
  const { data, error } = await db.rpc('create_cleaning_photo', {
    p_token: input.token,
    p_kind: input.kind,
    p_file_name: input.file.name,
    p_content_type: input.file.type,
    p_size_bytes: input.file.size,
  })
  if (error) throw new Error(error.message)
  const row = (data as Array<Record<string, unknown>>)[0]
  if (!row) throw new Error('사진 업로드 자리를 받지 못했어요.')
  const photoId = row.photo_id as string
  const storagePath = row.storage_path as string

  const { error: uploadError } = await db.storage
    .from(CLEANING_PHOTOS_BUCKET)
    .upload(storagePath, input.file, { contentType: input.file.type, upsert: false })
  if (uploadError) throw new Error(uploadError.message)

  const { error: confirmError } = await db.rpc('confirm_cleaning_photo', {
    p_token: input.token,
    p_photo_id: photoId,
  })
  if (confirmError) throw new Error(confirmError.message)
  return photoId
}

/** 잘못 올린 사진 제거(제출 전만). 메타데이터를 지워 운영자 조회에서도 사라진다. */
export async function deleteCleaningPhoto(token: string, photoId: string): Promise<void> {
  const { error } = await client().rpc('delete_cleaning_photo', {
    p_token: token,
    p_photo_id: photoId,
  })
  if (error) throw new Error(error.message)
}
