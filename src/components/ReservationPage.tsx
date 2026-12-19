import { friendlyErrorMessage } from '../lib/friendlyError'
import { LogoSymbol } from './Logo'
import { useEffect, useState } from 'react'
import { fetchReservationGuide, type ReservationGuide } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { LanguageSwitcher, useI18n } from '../lib/i18n'
import { guideUrl, servicesUrl } from '../lib/publicGuide'
import { isTokenFormat, requestFormUrl } from '../lib/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import { CopyButton, WifiCard } from './GuestExtras'
import { withLoadTimeout } from '../lib/loadTimeout'
import { LoadingSpinner } from './ListNotice'

const errorMessage = friendlyErrorMessage

/**
 * 예약자 전용 안내 (/g/:slug/stay#토큰).
 * 토큰은 해시에 있어 서버 로그에 남지 않고, 기간 판정은 서버 RPC가 한다.
 * 기간 밖·폐기 상태에서는 출입 안내·도어 코드를 표시하지 않는다.
 */
export default function ReservationPage({ slug }: { slug: string }) {
  const { locale, t } = useI18n()
  const labels = {
    title: t('reservationTitle'),
    loading: t('reservationLoading'),
    invalidLink: t('reservationInvalidLink'),
    notFound: t('reservationNotFound'),
    demo: t('reservationDemo'),
    before: t('reservationBefore'),
    after: t('reservationAfter'),
    revoked: t('reservationRevoked'),
    period: t('reservationPeriod'),
    accessGuide: t('reservationAccessGuide'),
    doorCode: t('reservationDoorCode'),
    keepPrivate: t('reservationKeepPrivate'),
    help: t('reservationHelp'),
    services: t('servicesAction'),
  }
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
    withLoadTimeout(fetchReservationGuide(slug, token))
      .then((result) => {
        if (cancelled) return
        if (!result || result.status === 'invalid') setError(labels.notFound)
        else setGuide(result)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e, locale))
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
          <LogoSymbol className="mr-2 h-6 w-auto shrink-0 text-black" />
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

      {loading && <LoadingSpinner label={labels.loading} />}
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
            <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{labels.accessGuide}</h2>
              <p className="mt-2 leading-relaxed whitespace-pre-wrap break-words">
                {guide.accessGuide}
              </p>
            </section>
          )}
          {guide.doorCode && (
            <section className="mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{labels.doorCode}</h2>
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
