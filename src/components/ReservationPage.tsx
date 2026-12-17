import { useEffect, useState } from 'react'
import { fetchReservationGuide, type ReservationGuide } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { LanguageSwitcher, useI18n, type Locale } from '../lib/i18n'
import { guideUrl, servicesUrl } from '../lib/publicGuide'
import { isTokenFormat, requestFormUrl } from '../lib/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import { CopyButton, WifiCard } from './GuestExtras'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

const LABELS: Record<
  Locale,
  {
    title: string
    loading: string
    invalidLink: string
    notFound: string
    demo: string
    before: string
    after: string
    revoked: string
    period: string
    accessGuide: string
    doorCode: string
    keepPrivate: string
    help: string
    services: string
  }
> = {
  ko: {
    title: '예약자 전용 안내',
    loading: '예약 안내를 불러오는 중…',
    invalidLink: '전용 링크가 올바르지 않아요. 운영자에게 받은 링크 전체를 열어 주세요.',
    notFound: '예약을 찾을 수 없어요. 링크가 만료됐거나 폐기됐을 수 있습니다. 운영자에게 문의해 주세요.',
    demo: '데모 모드에서는 예약자 전용 안내를 확인할 수 없어요.',
    before: '아직 안내 공개 기간이 아니에요. 출입 안내와 도어 코드는 체크인 24시간 전부터 이 링크에서 볼 수 있습니다.',
    after: '체크아웃 기간이 지나 출입 안내가 종료됐어요. 도움이 필요하면 운영자에게 문의해 주세요.',
    revoked: '이 전용 링크는 운영자가 폐기했어요. 운영자에게 문의해 주세요.',
    period: '숙박 기간',
    accessGuide: '출입 안내',
    doorCode: '도어 코드',
    keepPrivate: '이 링크와 도어 코드는 다른 사람과 공유하지 마세요.',
    help: '도움 요청하기',
    services: '부가서비스 신청하기',
  },
  en: {
    title: 'Your stay guide',
    loading: 'Loading your stay guide…',
    invalidLink: 'This private link is not valid. Please open the full link from your host.',
    notFound: 'Reservation not found. The link may have expired or been revoked. Please contact your host.',
    demo: 'The private stay guide is not available in demo mode.',
    before: 'Your guide is not open yet. Entry instructions and the door code will appear here from 24 hours before check-in.',
    after: 'Your stay has ended, so entry instructions are no longer shown. Please contact your host if you need help.',
    revoked: 'This private link was revoked by the host. Please contact your host.',
    period: 'Stay dates',
    accessGuide: 'Entry instructions',
    doorCode: 'Door code',
    keepPrivate: 'Please do not share this link or the door code with anyone.',
    help: 'Ask for help',
    services: 'Request an extra service',
  },
  ja: {
    title: '宿泊者専用案内',
    loading: '宿泊案内を読み込んでいます…',
    invalidLink: '専用リンクが正しくありません。ホストから受け取ったリンク全体を開いてください。',
    notFound: '予約が見つかりません。リンクが期限切れか無効化された可能性があります。ホストにお問い合わせください。',
    demo: 'デモモードでは宿泊者専用案内を確認できません。',
    before: 'まだチェックイン期間ではありません。入室案内とドアコードはチェックイン日からこのリンクで確認できます。',
    after: 'チェックアウト期間が過ぎ、入室案内は終了しました。必要な場合はホストにお問い合わせください。',
    revoked: 'この専用リンクはホストにより無効化されました。ホストにお問い合わせください。',
    period: '宿泊期間',
    accessGuide: '入室案内',
    doorCode: 'ドアコード',
    keepPrivate: 'このリンクとドアコードを他の人と共有しないでください。',
    help: 'ヘルプを依頼する',
    services: '追加サービスを申し込む',
  },
  zh: {
    title: '住客专属指南',
    loading: '正在加载住宿指南…',
    invalidLink: '专属链接无效。请打开房东发给您的完整链接。',
    notFound: '找不到预订。链接可能已过期或被撤销。请联系房东。',
    demo: '演示模式下无法查看住客专属指南。',
    before: '尚未到入住期间。入住说明和门锁密码将从入住日起在此链接显示。',
    after: '住宿已结束，入住说明不再显示。如需帮助请联系房东。',
    revoked: '该专属链接已被房东撤销。请联系房东。',
    period: '住宿期间',
    accessGuide: '入住说明',
    doorCode: '门锁密码',
    keepPrivate: '请勿与他人分享此链接和门锁密码。',
    help: '请求帮助',
    services: '申请附加服务',
  },
}

/**
 * 예약자 전용 안내 (/g/:slug/stay#토큰).
 * 토큰은 해시에 있어 서버 로그에 남지 않고, 기간 판정은 서버 RPC가 한다.
 * 기간 밖·폐기 상태에서는 출입 안내·도어 코드를 표시하지 않는다.
 */
export default function ReservationPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const labels = LABELS[locale]
  const token = window.location.hash.replace(/^#/, '')
  const [guide, setGuide] = useState<ReservationGuide | null>(null)
  const [loading, setLoading] = useState(
    () => isTokenFormat(token) && isSupabaseConfigured,
  )
  const [error, setError] = useState(() =>
    !isTokenFormat(token) ? labels.invalidLink : !isSupabaseConfigured ? labels.demo : '',
  )

  useEffect(() => {
    let cancelled = false
    if (!isTokenFormat(token) || !isSupabaseConfigured) return
    fetchReservationGuide(slug, token)
      .then((result) => {
        if (cancelled) return
        if (!result || result.status === 'invalid') setError(labels.notFound)
        else setGuide(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // labels는 locale에 따라 바뀌지만 재조회할 필요는 없다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, token])

  const origin = window.location.origin
  const active = guide?.status === 'active'

  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <a
          href={guideUrl(origin, slug)}
          className="inline-flex min-h-11 items-center text-sm underline break-words"
        >
          ← {t('backToGuide')}
        </a>
        <LanguageSwitcher />
      </div>
      <h1 className="mt-2 text-2xl font-bold break-words">
        {guide?.propertyName ? `${guide.propertyName} · ` : ''}
        {labels.title}
      </h1>
      {guide?.guestLabel && (
        <p className="mt-1 text-sm text-neutral-600 break-words">{guide.guestLabel}</p>
      )}
      {guide && (guide.checkinAt || guide.checkoutAt) && (
        <p className="mt-1 text-sm text-neutral-600 break-words">
          {labels.period}: {formatDateTime(guide.checkinAt, locale)} –{' '}
          {formatDateTime(guide.checkoutAt, locale)}
        </p>
      )}

      {loading && <p className="mt-4 text-sm text-neutral-600">{labels.loading}</p>}
      {error && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
          {error}
        </p>
      )}

      {guide && !active && (
        <p className="mt-4 rounded-xl border border-dashed p-6 text-sm text-neutral-700 break-words">
          {guide.status === 'before'
            ? labels.before
            : guide.status === 'after'
              ? labels.after
              : labels.revoked}
        </p>
      )}

      {guide && active && (
        <>
          {guide.accessGuide && (
            <section className="mt-6 rounded-xl border p-4">
              <h2 className="font-bold break-words">{labels.accessGuide}</h2>
              <p className="mt-2 leading-relaxed whitespace-pre-wrap break-words">
                {guide.accessGuide}
              </p>
            </section>
          )}
          {guide.doorCode && (
            <section className="mt-4 rounded-xl border p-4">
              <h2 className="font-bold break-words">{labels.doorCode}</h2>
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-2xl font-bold tracking-widest break-all">
                  {guide.doorCode}
                </p>
                <CopyButton value={guide.doorCode} label={labels.doorCode} />
              </div>
              <p className="mt-2 text-xs text-red-700 break-words">{labels.keepPrivate}</p>
            </section>
          )}
          <WifiCard wifi={guide.wifi} />
        </>
      )}

      {guide && (
        <section className="mt-8 grid grid-cols-2 gap-2">
          <a
            href={requestFormUrl(origin, slug)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border p-3 font-semibold break-words"
          >
            {labels.help}
          </a>
          <a
            href={servicesUrl(origin, slug)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border p-3 font-semibold break-words"
          >
            {labels.services}
          </a>
        </section>
      )}

      <p className="mt-8 rounded-lg bg-red-50 p-3 text-sm text-red-900 break-words">
        {t('emergency')}
      </p>
    </main>
  )
}
