import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { friendlyErrorMessage } from '../lib/friendlyError'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import Logo from './Logo'
import { formatDateTime } from '../lib/format'
import { compressImage } from '../lib/image'
import { isSupabaseConfigured } from '../lib/supabase'
import { isTokenFormat } from '../lib/requests'
import {
  MAX_CLEANING_PHOTOS_PER_KIND,
  CLEANING_STATUS_LABEL_KEYS,
  checkedCount,
  cleaningTone,
  isChecklistComplete,
  isCleanerEditable,
  validateCleanerMemo,
  validateCleaningPhotos,
  type CleaningChecklistItem,
  type CleaningPhotoKind,
  type CleaningTaskView,
} from '../lib/cleaning'
import {
  deleteCleaningPhoto,
  fetchCleaningTask,
  saveCleaningProgress,
  startCleaningTask,
  submitCleaningTask,
  uploadCleaningPhoto,
  type CleaningTaskResult,
} from '../lib/cleaningApi'
import { Badge } from './dashboardUi'
import Toast from './Toast'

interface SessionPreview {
  photoId: string
  kind: CleaningPhotoKind
  name: string
  url: string
}

/**
 * 청소 담당자 화면. 로그인 없이 업무 전용 링크(토큰은 URL 해시)로만 연다.
 * 주소·출입 정보는 운영자가 이 일정에 공개 선택한 것만 서버가 내려준다.
 * 제출 뒤에는 수정할 수 없고, 반려되면 같은 링크에서 다시 작업한다.
 */
export default function CleaningTaskPage() {
  const { locale, t } = useI18n()
  const [token] = useState(() => window.location.hash.replace(/^#/, ''))
  const [result, setResult] = useState<CleaningTaskResult | null>(null)
  const [loadError, setLoadError] = useState('')
  const [checklist, setChecklist] = useState<CleaningChecklistItem[]>([])
  const [memo, setMemo] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploadingKind, setUploadingKind] = useState<CleaningPhotoKind | null>(null)
  const [previews, setPreviews] = useState<SessionPreview[]>([])
  const previewsRef = useRef<SessionPreview[]>([])
  useEffect(() => {
    previewsRef.current = previews
  }, [previews])

  const reload = useCallback(async () => {
    if (!isSupabaseConfigured || !isTokenFormat(token)) {
      setResult({ state: 'invalid' })
      return
    }
    try {
      const next = await fetchCleaningTask(token)
      setResult(next)
      if (next.state === 'ok') {
        setChecklist(next.task.checklist)
        setMemo(next.task.cleanerMemo)
      }
      setLoadError('')
    } catch (e) {
      setLoadError(t('clnTaskLoadFailed', { message: friendlyErrorMessage(e, locale) }))
    }
  }, [token, t, locale])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(
    () => () => {
      previewsRef.current.forEach((preview) => URL.revokeObjectURL(preview.url))
    },
    [],
  )

  const task: CleaningTaskView | null = result?.state === 'ok' ? result.task : null
  const editable = task ? isCleanerEditable(task.status) : false

  async function handleStart() {
    if (busy) return
    setBusy(true)
    try {
      await startCleaningTask(token)
      await reload()
      setMessage(t('clnTaskStarted'))
    } catch (e) {
      setMessage(t('clnTaskSaveFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleSave() {
    if (busy) return
    const validation = validateCleanerMemo(memo, locale)
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    try {
      await saveCleaningProgress({ token, checklist, memo })
      await reload()
      setMessage(t('clnTaskSaved'))
    } catch (e) {
      setMessage(t('clnTaskSaveFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit() {
    if (busy) return
    if (!isChecklistComplete(checklist)) {
      setMessage(t('clnTaskAllCheckedRequired'))
      return
    }
    const validation = validateCleanerMemo(memo, locale)
    if (validation) {
      setMessage(validation)
      return
    }
    setBusy(true)
    try {
      await submitCleaningTask({ token, checklist, memo })
      await reload()
      setMessage(t('clnTaskSubmittedTitle'))
    } catch (e) {
      setMessage(t('clnTaskSaveFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  async function handlePhotoSelect(
    kind: CleaningPhotoKind,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!task || files.length === 0 || uploadingKind) return
    const existing = task.photos.filter((photo) => photo.kind === kind).length
    // 압축 전 원본은 형식만 먼저 보고, 크기 검사는 압축 뒤 파일로 한다.
    const typeError = validateCleaningPhotos(
      files.map((file) => ({ type: file.type, size: 1 })),
      existing,
      locale,
    )
    if (typeError) {
      setMessage(typeError)
      return
    }
    setUploadingKind(kind)
    setMessage('')
    // 파일별로 처리한다. 한 장이 형식 검사·업로드에 실패해도
    // 나머지 사진은 올리고, 실패한 파일만 이름과 함께 경고한다.
    const warnings: string[] = []
    let uploaded = 0
    try {
      for (const file of files) {
        try {
          const prepared = await compressImage(file, locale)
          const sizeError = validateCleaningPhotos(
            [{ type: prepared.type, size: prepared.size }],
            0,
            locale,
          )
          if (sizeError) throw new Error(sizeError)
          const photoId = await uploadCleaningPhoto({ token, kind, file: prepared })
          uploaded += 1
          setPreviews((prev) => [
            ...prev,
            { photoId, kind, name: prepared.name, url: URL.createObjectURL(prepared) },
          ])
        } catch (e) {
          warnings.push(`${file.name}: ${friendlyErrorMessage(e, locale)}`)
        }
      }
      await reload()
      if (warnings.length > 0) {
        setMessage(
          t('clnTaskPhotoPartialWarning', { warnings: warnings.join(' / ') }),
        )
      } else if (uploaded > 0) {
        setMessage(t('clnTaskPhotoUploaded'))
      }
    } catch (e) {
      setMessage(t('clnTaskPhotoFailed', { message: friendlyErrorMessage(e, locale) }))
      await reload()
    } finally {
      setUploadingKind(null)
    }
  }

  async function handleDeletePhoto(photoId: string) {
    if (busy) return
    setBusy(true)
    try {
      await deleteCleaningPhoto(token, photoId)
      setPreviews((prev) => {
        const target = prev.find((preview) => preview.photoId === photoId)
        if (target) URL.revokeObjectURL(target.url)
        return prev.filter((preview) => preview.photoId !== photoId)
      })
      await reload()
      setMessage(t('clnTaskPhotoDeleted'))
    } catch (e) {
      setMessage(t('clnTaskPhotoFailed', { message: friendlyErrorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  if (!result && !loadError) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10" aria-busy="true">
        <div className="h-6 w-40 animate-pulse rounded bg-neutral-200" />
        <div className="mt-4 h-24 animate-pulse rounded-xl bg-neutral-100" />
        <p className="mt-3 text-sm text-neutral-700">{t('clnTaskLoading')}</p>
      </main>
    )
  }

  if (loadError || !task) {
    const state = result?.state ?? 'invalid'
    const title =
      state === 'expired'
        ? t('clnTaskExpiredTitle')
        : state === 'revoked'
          ? t('clnTaskRevokedTitle')
          : t('clnTaskInvalidTitle')
    const body =
      state === 'expired'
        ? t('clnTaskExpiredBody')
        : state === 'revoked'
          ? t('clnTaskRevokedBody')
          : t('clnTaskInvalidBody')
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-extrabold tracking-tight text-neutral-950">
            {title}
          </h1>
          <LanguageSwitcher />
        </div>
        <p className="mt-3 text-[15px] leading-relaxed text-neutral-700">
          {loadError || body}
        </p>
        {loadError && (
          <button
            type="button"
            onClick={() => void reload()}
            className="mt-4 min-h-11 rounded-lg border border-neutral-300 px-4 py-2 font-bold"
          >
            {t('retry')}
          </button>
        )}
      </main>
    )
  }

  const previewIds = new Set(previews.map((preview) => preview.photoId))

  return (
    <main className="mx-auto max-w-xl px-4 py-8 pb-28 sm:px-5">
      <Toast message={message} onClose={() => setMessage('')} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Logo size="sm" />
          <p className="mt-2 text-sm font-semibold text-neutral-500">{t('clnTaskTitle')}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight break-words text-neutral-950">
            {task.propertyName}
          </h1>
        </div>
        <LanguageSwitcher />
      </div>
      <p className="mt-2 text-[15px] text-neutral-600">{t('clnTaskIntro')}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone={cleaningTone(task.status)}>
          {t(CLEANING_STATUS_LABEL_KEYS[task.status])}
        </Badge>
        <span className="text-sm font-semibold text-neutral-600">
          {t('clnTaskScheduledAt')} · {formatDateTime(task.scheduledAt, locale)}
        </span>
        {task.assigneeName && (
          <span className="text-sm font-semibold text-neutral-600">
            · {task.assigneeName}
          </span>
        )}
      </div>

      {task.status === 'submitted' && (
        <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-[15px] font-semibold text-amber-950">
          {t('clnTaskSubmittedTitle')} — {t('clnTaskSubmittedBody')} {t('clnTaskReadOnly')}
        </p>
      )}
      {task.status === 'confirmed' && (
        <p className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-[15px] font-semibold text-emerald-950">
          {t('clnTaskConfirmedTitle')} — {t('clnTaskConfirmedBody')}
        </p>
      )}
      {task.status === 'rejected' && (
        <p className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-950">
          {t('clnTaskRejectedTitle')}
          {task.reviewReason
            ? ` — ${t('clnTaskRejectedBody', { reason: task.reviewReason })}`
            : ''}
        </p>
      )}

      {(task.address || task.accessGuide || task.doorCode || task.instructions) && (
        <section className="mt-5 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
          {task.address && (
            <div className="py-1.5">
              <p className="text-sm font-bold text-neutral-500">{t('clnTaskAddress')}</p>
              <p className="mt-0.5 text-[15px] font-semibold break-words text-neutral-950">
                {task.address}
              </p>
            </div>
          )}
          {task.accessGuide && (
            <div className="py-1.5">
              <p className="text-sm font-bold text-neutral-500">{t('clnTaskAccess')}</p>
              <p className="mt-0.5 text-[15px] font-semibold whitespace-pre-wrap text-neutral-950">
                {task.accessGuide}
              </p>
            </div>
          )}
          {task.doorCode && (
            <div className="py-1.5">
              <p className="text-sm font-bold text-neutral-500">{t('clnTaskDoorCode')}</p>
              <p className="mt-0.5 text-lg font-extrabold tracking-wide text-neutral-950">
                {task.doorCode}
              </p>
            </div>
          )}
          {task.instructions && (
            <div className="py-1.5">
              <p className="text-sm font-bold text-neutral-500">
                {t('clnTaskInstructions')}
              </p>
              <p className="mt-0.5 text-[15px] font-semibold whitespace-pre-wrap text-neutral-950">
                {task.instructions}
              </p>
            </div>
          )}
        </section>
      )}

      <section className="mt-5 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">
          {t('clnTaskProgress', {
            done: checkedCount(checklist),
            total: checklist.length,
          })}
        </h2>
        <ul className="mt-3 space-y-1">
          {checklist.map((item, index) => (
            <li key={`${index}-${item.label}`}>
              <label
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${
                  item.done ? 'bg-emerald-50 text-neutral-950' : 'bg-neutral-50 text-neutral-800'
                } ${editable ? 'cursor-pointer' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={!editable || busy}
                  onChange={(e) =>
                    setChecklist((prev) =>
                      prev.map((entry, i) =>
                        i === index ? { ...entry, done: e.target.checked } : entry,
                      ),
                    )
                  }
                  className="h-6 w-6 shrink-0"
                />
                <span className={item.done ? 'line-through opacity-70' : ''}>
                  {item.label}
                </span>
              </label>
            </li>
          ))}
        </ul>

        <label className="mt-4 block text-sm font-bold text-neutral-700">
          {t('clnTaskMemo')}
          <textarea
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder={t('clnTaskMemoPlaceholder')}
            rows={3}
            maxLength={1000}
            disabled={!editable || busy}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-[15px] disabled:bg-neutral-50"
          />
        </label>
      </section>

      <section className="mt-5 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-extrabold tracking-tight text-neutral-950">
          {t('clnPhotosTitle')}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {t('clnTaskPhotosHint', { max: MAX_CLEANING_PHOTOS_PER_KIND })}
        </p>

        {(['before', 'after'] as const).map((kind) => {
          const kindPhotos = task.photos.filter((photo) => photo.kind === kind)
          const kindPreviews = previews.filter((preview) => preview.kind === kind)
          return (
            <div key={kind} className="mt-4">
              <p className="text-sm font-extrabold text-neutral-700">
                {kind === 'before' ? t('clnPhotoBefore') : t('clnPhotoAfter')} (
                {kindPhotos.length}/{MAX_CLEANING_PHOTOS_PER_KIND})
              </p>
              {kindPreviews.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {kindPreviews.map((preview) => (
                    <span key={preview.photoId} className="relative block">
                      <img
                        src={preview.url}
                        alt={kind === 'before' ? t('clnPhotoBefore') : t('clnPhotoAfter')}
                        loading="lazy"
                        decoding="async"
                        className="aspect-square w-full rounded-xl border border-neutral-200 object-cover"
                      />
                      {editable && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePhoto(preview.photoId)}
                          aria-label={`${t('clnTaskPhotoDelete')}: ${preview.name}`}
                          className="absolute top-1 right-1 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-neutral-900/80 px-2 text-sm font-bold text-white"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {kindPhotos.filter((photo) => !previewIds.has(photo.id)).length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {kindPhotos
                    .filter((photo) => !previewIds.has(photo.id))
                    .map((photo) => (
                      <li
                        key={photo.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-700"
                      >
                        <span className="min-w-0 truncate">{photo.fileName}</span>
                        {editable && (
                          <button
                            type="button"
                            onClick={() => void handleDeletePhoto(photo.id)}
                            className="min-h-11 shrink-0 rounded-lg border border-neutral-300 px-3 py-1.5 font-bold"
                          >
                            {t('clnTaskPhotoDelete')}
                          </button>
                        )}
                      </li>
                    ))}
                </ul>
              )}
              {editable && (
                <label className="mt-2 block">
                  <span className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-dashed border-neutral-400 px-4 py-2.5 text-[15px] font-bold text-neutral-800">
                    {uploadingKind === kind
                      ? t('clnTaskPhotoUploading')
                      : kind === 'before'
                        ? t('clnTaskAddBefore')
                        : t('clnTaskAddAfter')}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploadingKind !== null}
                    onChange={(e) => void handlePhotoSelect(kind, e)}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          )
        })}
      </section>

      {editable && (
        <div className="fixed inset-x-0 bottom-0 border-t border-neutral-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto max-w-xl px-4 py-3">
            <p className="mb-2 text-center text-[13px] font-semibold text-neutral-500">
              {t('clnTaskSubmitHint')}
            </p>
            <div className="flex gap-2">
              {(task.status === 'scheduled' || task.status === 'rejected') && (
                <button
                  type="button"
                  onClick={() => void handleStart()}
                  disabled={busy}
                  className="min-h-11 flex-1 rounded-lg border border-neutral-300 px-3 py-2.5 font-bold disabled:opacity-50"
                >
                  {t('clnTaskStart')}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={busy}
                className="min-h-11 flex-1 rounded-lg border border-neutral-300 px-3 py-2.5 font-bold disabled:opacity-50"
              >
                {t('clnTaskSave')}
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={busy}
                className="min-h-11 flex-[1.4] rounded-lg bg-neutral-900 px-3 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {busy ? t('clnTaskSubmitting') : t('clnTaskSubmit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
