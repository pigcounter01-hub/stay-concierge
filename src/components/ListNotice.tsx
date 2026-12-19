import { useI18n } from '../lib/i18n'
import { mayBeTruncated } from '../lib/listLimit'

/** 목록이 조회 상한만큼 찼을 때 조용히 잘리지 않게 알린다. */
export default function ListTruncatedNotice({
  count,
  limit,
}: {
  count: number
  limit?: number
}) {
  const { t } = useI18n()
  if (!mayBeTruncated(count, limit)) return null
  return (
    <p
      role="note"
      className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 break-words"
    >
      {t('listTruncatedNotice', { count })}
    </p>
  )
}

/** 게스트 로딩 스피너. 텍스트와 함께 보여 스크린리더에도 알린다. */
export function LoadingSpinner({ label }: { label: string }) {
  return (
    <p role="status" className="mt-4 flex items-center gap-2 text-sm text-neutral-600">
      <span
        aria-hidden="true"
        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-900"
      />
      {label}
    </p>
  )
}
