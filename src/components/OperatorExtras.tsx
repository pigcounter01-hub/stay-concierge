import { friendlyErrorMessage } from '../lib/friendlyError'
import Toast from './Toast'
import { scrollToFormAndFocus } from '../lib/formUx'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  createReservation,
  decideServiceRequest,
  deleteLocalPlace,
  deleteMessageTemplate,
  deleteServiceItem,
  fetchLocalPlaces,
  fetchMessageTemplates,
  fetchReservations,
  fetchScheduledMessages,
  fetchServiceItems,
  fetchServiceRequests,
  revokeReservation,
  revokeServiceRequest,
  saveLocalPlace,
  saveMessageTemplate,
  saveServiceItem,
  type LocalPlace,
  type MessageTemplate,
  type Reservation,
  type ScheduledMessage,
  type ServiceItem,
  type ServiceRequest,
} from '../lib/api'
import {
  MAX_LOCAL_PLACES,
  SAMPLE_SERVICE_ITEMS,
  canAddLocalPlace,
  type SampleServiceItem,
} from '../lib/boardFeatures'
import { servicePriceLabel } from '../lib/competitor'
import { formatDateTime } from '../lib/format'
import { useI18n } from '../lib/i18n'
import { messageText } from '../lib/messageText'
import type { Property } from '../lib/properties'
import { stayUrl } from '../lib/publicGuide'
import { CopyButton } from './GuestExtras'
import { NoPropertyNotice } from './OperatorMenuState'
import ListTruncatedNotice from './ListNotice'
import { LIST_LIMIT } from '../lib/listLimit'
import { isReservationTooFar, maxReservationDate } from '../lib/reservation'

const errorMessage = friendlyErrorMessage

// 서버에 저장되는 카테고리 값은 기존 한국어 그대로 유지하고 표시만 번역한다.
const PLACE_CATEGORIES = [
  '맛집',
  '카페',
  '편의점',
  '마트',
  '약국',
  '병원',
  '지하철',
  '버스',
  '관광',
  '기타',
]

const TEMPLATE_KIND_VALUES = [
  'checkin_minus_1d',
  'checkin_day',
  'checkout_minus_1d',
  'checkout_day',
] as const


const inputClass = 'min-h-11 w-full rounded-lg border p-3'
const buttonClass =
  'min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 break-words'
const primaryClass =
  'min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words'

/**
 * 운영자 확장 기능: 주변 장소, 예약 전용 링크, 부가서비스, 메시지 템플릿·발송 대기.
 * 데모 모드에서는 빈 상태만 보여주고 서버 호출을 하지 않는다.
 */
export default function OperatorExtras({
  properties,
  demo,
  selectedId,
  onRegisterProperty,
}: {
  properties: Property[]
  demo: boolean
  selectedId?: string | null
  onRegisterProperty?: () => void
}) {
  const { locale, t } = useI18n()
  const [propertyId, setPropertyId] = useState<string>('')
  const [message, setMessage] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const [places, setPlaces] = useState<LocalPlace[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [serviceItems, setServiceItems] = useState<ServiceItem[]>([])
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([])
  const [templates, setTemplates] = useState<MessageTemplate[]>([])
  const [scheduled, setScheduled] = useState<ScheduledMessage[]>([])

  // 앱에서 선택한 숙소를 따라간다.
  useEffect(() => {
    if (selectedId) setPropertyId(selectedId)
    else if (!propertyId && properties[0]) setPropertyId(properties[0].id)
  }, [selectedId, properties, propertyId])

  // 선택한 숙소가 지워졌으면 첫 숙소로 보정해 빈 섹션이 되지 않게 한다.
  const property = properties.find((p) => p.id === propertyId) ?? properties[0] ?? null
  const effectivePropertyId = property?.id ?? ''

  const reload = useCallback(async () => {
    const propertyId = effectivePropertyId
    if (demo || !propertyId) {
      setPlaces([])
      setReservations([])
      setServiceItems([])
      setServiceRequests([])
      setTemplates([])
      setScheduled([])
      return
    }
    setLoading(true)
    setLoadFailed(false)
    const ownerId = properties.find((p) => p.id === propertyId)?.ownerId ?? ''
    // 한 테이블이 아직 없어도 나머지 섹션은 보여준다.
    const results = await Promise.allSettled([
      fetchLocalPlaces(propertyId),
      fetchReservations(propertyId).then(async (rows) => {
        setReservations(rows)
        return fetchScheduledMessages(rows.map((r) => r.id))
      }),
      fetchServiceItems(propertyId),
      fetchServiceRequests([propertyId]),
      fetchMessageTemplates(ownerId, propertyId),
    ])
    const setters = [
      setPlaces,
      setScheduled,
      setServiceItems,
      setServiceRequests,
      setTemplates,
    ] as const
    const failures: string[] = []
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        ;(setters[index] as (value: never[]) => void)(result.value as never[])
      } else {
        failures.push(errorMessage(result.reason, locale))
      }
    })
    if (failures.length) {
      setLoadFailed(true)
      setMessage(t('opxLoadPartialFailed', { detail: failures[0] }))
    }
    setLoading(false)
  }, [demo, effectivePropertyId, properties, locale, t])

  useEffect(() => {
    void reload()
  }, [reload])

  async function run(action: () => Promise<void>, done: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setLoadFailed(false)
    try {
      await action()
      setMessage(done)
    } catch (e) {
      setMessage(t('opxSaveFailed', { detail: errorMessage(e, locale) }))
    } finally {
      setBusy(false)
    }
  }

  // 숙소 0개여도 빈 페이지가 되지 않게 등록 안내를 보여준다.
  if (properties.length === 0) {
    return (
      <div className="mt-6">
        <NoPropertyNotice
          menuLabel={t('opMenuExtras')}
          onRegister={onRegisterProperty}
        />
      </div>
    )
  }

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-extrabold tracking-tight text-neutral-950 break-words">{t('opxTitle')}</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">{t('opxIntro')}</p>
      <ListTruncatedNotice count={reservations.length} limit={LIST_LIMIT} />
      <ListTruncatedNotice count={serviceRequests.length} limit={LIST_LIMIT} />
      <ListTruncatedNotice count={scheduled.length} limit={LIST_LIMIT} />
      <select
        value={effectivePropertyId}
        onChange={(e) => setPropertyId(e.target.value)}
        aria-label={t('opxSelectProperty')}
        className={`${inputClass} mt-3`}
      >
        {properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {demo && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {t('opxDemoNotice')}
        </p>
      )}
      {/* 위쪽에만 뜨면 아래 목록에서 누른 결과를 못 봐 하단 토스트로 보여준다 */}
      <Toast message={message} onClose={() => setMessage('')}>
        {loadFailed ? (
          <button
            type="button"
            onClick={() => void reload()}
            className="mt-2 min-h-11 rounded-lg border border-white/40 px-3.5 py-2 font-semibold"
          >
            {t('retry')}
          </button>
        ) : undefined}
      </Toast>
      {loading && <p className="mt-3 text-sm text-neutral-600">{t('opxLoading')}</p>}

      {property && (
        <>
          <PlacesSection
            property={property}
            places={places}
            demo={demo}
            busy={busy}
            run={run}
            reload={reload}
          />
          <ReservationsSection
            property={property}
            reservations={reservations}
            demo={demo}
            busy={busy}
            run={run}
            reload={reload}
          />
          <ServicesSection
            property={property}
            items={serviceItems}
            requests={serviceRequests}
            demo={demo}
            busy={busy}
            run={run}
            reload={reload}
          />
          <MessagesSection
            property={property}
            templates={templates}
            scheduled={scheduled}
            demo={demo}
            busy={busy}
            run={run}
            reload={reload}
          />
        </>
      )}
    </section>
  )
}

interface SectionProps {
  property: Property
  demo: boolean
  busy: boolean
  run: (action: () => Promise<void>, done: string) => Promise<void>
  reload: () => Promise<void>
}

function PlacesSection({
  property,
  places,
  demo,
  busy,
  run,
  reload,
}: SectionProps & { places: LocalPlace[] }) {
  const { locale, t } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [category, setCategory] = useState(PLACE_CATEGORIES[0])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [mapQuery, setMapQuery] = useState('')
  const [distanceText, setDistanceText] = useState('')
  const [walkMinutes, setWalkMinutes] = useState('')
  const [sortOrder, setSortOrder] = useState(0)
  const [isVisible, setIsVisible] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const atLimit = !canAddLocalPlace(places.length, Boolean(editingId))

  function reset() {
    setEditingId(null)
    setName('')
    setDescription('')
    setMapQuery('')
    setDistanceText('')
    setWalkMinutes('')
    setSortOrder((places.length + 1) * 10)
    setIsVisible(true)
  }

  function startEdit(place: LocalPlace) {
    setShowForm(true)
    setEditingId(place.id)
    setCategory(place.category || PLACE_CATEGORIES[0])
    setName(place.name)
    setDescription(place.description)
    setMapQuery(place.mapQuery)
    setDistanceText(place.distanceText)
    setWalkMinutes(place.walkMinutes === null ? '' : String(place.walkMinutes))
    setSortOrder(place.sortOrder)
    setIsVisible(place.isVisible)
    scrollToFormAndFocus(
      () => formRef.current,
      () => nameRef.current,
    )
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || atLimit) return
    await run(async () => {
      await saveLocalPlace({
        id: editingId ?? crypto.randomUUID(),
        propertyId: property.id,
        category,
        name,
        description,
        distanceText,
        walkMinutes: walkMinutes.trim() === '' ? null : Number(walkMinutes),
        mapQuery,
        sortOrder,
        isVisible,
      })
      reset()
      await reload()
    }, t('opxPlaceSaved'))
  }

  return (
    <details className="mt-5 rounded-xl border p-3" open>
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {t('opxPlacesTitle', { count: places.length, max: MAX_LOCAL_PLACES })}
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={demo || busy || atLimit}
          onClick={() => {
            reset()
            setShowForm(true)
            scrollToFormAndFocus(
              () => formRef.current,
              () => nameRef.current,
            )
          }}
          aria-label={t('opxAddPlaceAria')}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          <span aria-hidden="true" className="text-lg leading-none">+</span> {t('opxAddPlace')}
        </button>
        <span className="text-sm text-neutral-600 break-words">
          {t('opxPlacesLimitHint', { max: MAX_LOCAL_PLACES })}
        </span>
      </div>
      {atLimit && !editingId && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {t('opxPlacesFull', { max: MAX_LOCAL_PLACES })}
        </p>
      )}
      {showForm && (
      <form ref={formRef} onSubmit={handleSave} className="mt-3 scroll-mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={t('opxPlaceCategory')}
            className={inputClass}
          >
            {PLACE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {messageText(locale, `opxPlaceCategories${c}`) ?? c}
              </option>
            ))}
            {!PLACE_CATEGORIES.includes(category) && (
              <option value={category}>{category}</option>
            )}
          </select>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('opxPlaceNamePlaceholder')}
            aria-label={t('opxPlaceName')}
            className={inputClass}
          />
          <input
            value={distanceText}
            onChange={(e) => setDistanceText(e.target.value)}
            placeholder={t('opxDistancePlaceholder')}
            aria-label={t('opxDistanceLabel')}
            className={inputClass}
          />
          <input
            type="number"
            min={0}
            value={walkMinutes}
            onChange={(e) => setWalkMinutes(e.target.value)}
            placeholder={t('opxWalkMinutesPlaceholder')}
            aria-label={t('opxWalkMinutesLabel')}
            className={inputClass}
          />
          <input
            value={mapQuery}
            onChange={(e) => setMapQuery(e.target.value)}
            placeholder={t('opxMapQueryPlaceholder')}
            aria-label={t('opxMapQueryLabel')}
            className={inputClass}
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            aria-label={t('opxSortOrder')}
            className={inputClass}
          />
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('opxPlaceDescriptionPlaceholder')}
          aria-label={t('opxPlaceDescriptionLabel')}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isVisible}
            onChange={(e) => setIsVisible(e.target.checked)}
          />
          {t('opxShowInPublicGuide')}
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy || demo || !name.trim() || atLimit}
            className={primaryClass}
          >
            {editingId ? t('opxSavePlaceEdit') : t('opxRegisterPlace')}
          </button>
          <button
            type="button"
            onClick={() => {
              reset()
              setShowForm(false)
            }}
            className={buttonClass}
          >
            {t('opxCancel')}
          </button>
        </div>
      </form>
      )}
      <ul className="mt-4 space-y-2">
        {places.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {t('opxPlacesEmpty')}
          </li>
        )}
        {places.map((place) => (
          <li key={place.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {messageText(locale, `opxPlaceCategories${place.category}`) ?? place.category}
              </span>
              <span className="font-semibold break-words">{place.name}</span>
              {(place.distanceText || place.walkMinutes !== null) && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                  {place.distanceText ||
                    t('opxWalkMinutesBadge', { minutes: place.walkMinutes ?? 0 })}
                </span>
              )}
              {!place.isVisible && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {t('opxHidden')}
                </span>
              )}
            </div>
            {place.description && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-600">
                {place.description}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => startEdit(place)}
                disabled={demo}
                className={buttonClass}
              >
                {t('opxEdit')}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteLocalPlace(place.id)
                    if (editingId === place.id) reset()
                    await reload()
                  }, t('opxPlaceDeleted'))
                }
                className={`${buttonClass} text-red-700`}
              >
                {t('opxDelete')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  )
}

function ReservationsSection({
  property,
  reservations,
  demo,
  busy,
  run,
  reload,
}: SectionProps & { reservations: Reservation[] }) {
  const { locale, t } = useI18n()
  const [guestLabel, setGuestLabel] = useState('')
  const [checkinAt, setCheckinAt] = useState('')
  const [checkoutAt, setCheckoutAt] = useState('')
  const [createdLink, setCreatedLink] = useState('')

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!guestLabel.trim() || !checkinAt || !checkoutAt) return
    await run(async () => {
      if (isReservationTooFar(checkinAt, checkoutAt)) {
        throw new Error(t('reservationTooFar'))
      }
      const created = await createReservation({
        propertyId: property.id,
        guestLabel: guestLabel.trim(),
        checkinAt: new Date(checkinAt).toISOString(),
        checkoutAt: new Date(checkoutAt).toISOString(),
      })
      setCreatedLink(
        created.token ? stayUrl(window.location.origin, property.publicSlug, created.token) : '',
      )
      setGuestLabel('')
      await reload()
    }, t('opxReservationCreated'))
  }

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {t('opxReservationsTitle', { count: reservations.length })}
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">
        {t('opxReservationsIntro')}
      </p>
      <form onSubmit={handleCreate} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
            placeholder={t('opxGuestLabel')}
            aria-label={t('opxGuestLabel')}
            className={inputClass}
          />
          <span className="hidden sm:block" />
          <label className="block text-sm">
            <span className="font-semibold">{t('opxCheckinAt')}</span>
            <input
              type="datetime-local"
              max={maxReservationDate().toISOString().slice(0, 16)}
              value={checkinAt}
              onChange={(e) => setCheckinAt(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold">{t('opxCheckoutAt')}</span>
            <input
              type="datetime-local"
              max={maxReservationDate().toISOString().slice(0, 16)}
              value={checkoutAt}
              min={checkinAt || undefined}
              onChange={(e) => setCheckoutAt(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
        </div>
        <button
          disabled={busy || demo || !guestLabel.trim() || !checkinAt || !checkoutAt}
          className={primaryClass}
        >
          {t('opxCreateReservation')}
        </button>
      </form>
      {createdLink && (
        <div className="mt-3 rounded-xl border border-neutral-900 p-3">
          <p className="text-sm font-semibold break-words">{t('opxCreatedLinkTitle')}</p>
          <p className="mt-2 rounded-lg bg-neutral-100 p-3 text-sm break-all">{createdLink}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={createdLink} label={t('opxGuestLink')} />
            <button type="button" onClick={() => setCreatedLink('')} className={buttonClass}>
              {t('opxClose')}
            </button>
          </div>
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {reservations.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {t('opxReservationsEmpty')}
          </li>
        )}
        {reservations.map((reservation) => (
          <li key={reservation.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold break-words">{reservation.guestLabel}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                {reservation.revokedAt ? t('opxRevoked') : t('opxValid')}
              </span>
            </div>
            <p className="mt-1 text-sm break-words text-neutral-600">
              {formatDateTime(reservation.checkinAt, locale)} –{' '}
              {formatDateTime(reservation.checkoutAt, locale)}
            </p>
            {!reservation.revokedAt && (
              <button
                type="button"
                disabled={busy || demo}
                onClick={() => {
                  if (!window.confirm(t('opxRevokeConfirm'))) return
                  void run(async () => {
                    await revokeReservation(reservation.id)
                    await reload()
                  }, t('opxLinkRevoked'))
                }}
                className={`${buttonClass} mt-2 text-red-700`}
              >
                {t('opxRevokeLink')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

function ServicesSection({
  property,
  items,
  requests,
  demo,
  busy,
  run,
  reload,
}: SectionProps & { items: ServiceItem[]; requests: ServiceRequest[] }) {
  const { locale, t } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [priceKrw, setPriceKrw] = useState(0)
  const [paymentGuide, setPaymentGuide] = useState('')
  const [sortOrder, setSortOrder] = useState(0)
  const [isActive, setIsActive] = useState(true)
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  // 확인 링크 만료 판정 기준 시각 (렌더 중 Date.now() 호출 방지)
  const [now] = useState(() => Date.now())

  function reset() {
    setEditingId(null)
    setName('')
    setDescription('')
    setPriceKrw(0)
    setPaymentGuide('')
    setSortOrder((items.length + 1) * 10)
    setIsActive(true)
  }

  // 샘플 표시는 locale별로 번역하되, 폼에 채우는 저장값은 기존 한국어 샘플을 유지한다.
  function fillFromSample(sample: SampleServiceItem) {
    setEditingId(null)
    setName(sample.name)
    setDescription(sample.description)
    setPriceKrw(sample.priceKrw)
    setPaymentGuide(sample.paymentGuide)
    setSortOrder((items.length + 1) * 10)
    setIsActive(true)
    scrollToFormAndFocus(formRef.current, nameRef.current)
  }

  function startEdit(item: ServiceItem) {
    setEditingId(item.id)
    setName(item.name)
    setDescription(item.description)
    setPriceKrw(item.priceKrw)
    setPaymentGuide(item.paymentGuide)
    setSortOrder(item.sortOrder)
    setIsActive(item.isActive)
    scrollToFormAndFocus(formRef.current, nameRef.current)
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    await run(async () => {
      await saveServiceItem({
        id: editingId ?? crypto.randomUUID(),
        propertyId: property.id,
        name,
        description,
        priceKrw,
        paymentGuide,
        sortOrder,
        isActive,
      })
      reset()
      await reload()
    }, t('opxServiceSaved'))
  }

  const itemName = (id: string) =>
    items.find((item) => item.id === id)?.name ?? t('opxServiceFallbackName')

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {t('opxServicesTitle', { itemCount: items.length, requestCount: requests.length })}
      </summary>
      <form ref={formRef} onSubmit={handleSave} className="mt-3 scroll-mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('opxServiceNamePlaceholder')}
            aria-label={t('opxServiceName')}
            className={inputClass}
          />
          <label className="block text-sm">
            <span className="font-semibold">{t('opxPriceLabel')}</span>
            <input
              type="number"
              min={0}
              step={100}
              value={priceKrw}
              onChange={(e) => setPriceKrw(Number(e.target.value))}
              className={`${inputClass} mt-1`}
            />
          </label>
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            aria-label={t('opxSortOrder')}
            className={inputClass}
          />
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            {t('opxAcceptRequests')}
          </label>
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('opxServiceDescriptionPlaceholder')}
          aria-label={t('opxServiceDescription')}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <textarea
          value={paymentGuide}
          onChange={(e) => setPaymentGuide(e.target.value)}
          placeholder={t('opxPaymentGuidePlaceholder')}
          aria-label={t('opxPaymentGuide')}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !name.trim()} className={primaryClass}>
            {editingId ? t('opxSaveServiceEdit') : t('opxAddService')}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              {t('opxCancel')}
            </button>
          )}
        </div>
      </form>
      {items.length === 0 && (
        <div className="mt-4">
          <h3 className="font-bold break-words">{t('opxSampleServicesTitle')}</h3>
          <p className="mt-1 text-sm text-neutral-600 break-words">
            {t('opxSampleServicesIntro')}
          </p>
          <ul className="mt-3 divide-y rounded-xl border">
            {SAMPLE_SERVICE_ITEMS.map((sample, index) => {
              const sampleLabel = (messageText(locale, `opxSampleItems${index}Name`) ? { name: messageText(locale, `opxSampleItems${index}Name`)!, description: messageText(locale, `opxSampleItems${index}Description`)! } : undefined) ?? sample
              return (
                <li key={sample.name}>
                  <button
                    type="button"
                    disabled={demo || busy}
                    onClick={() => fillFromSample(sample)}
                    aria-label={t('opxSampleFillAria', { name: sampleLabel.name })}
                    className="flex min-h-11 w-full flex-wrap items-center gap-2 p-3 text-left disabled:opacity-50"
                  >
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      {t('opxSampleBadge')}
                    </span>
                    <span className="font-semibold break-words">{sampleLabel.name}</span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                      {t('opxSamplePrice', { price: servicePriceLabel(sample.priceKrw, locale) })}
                    </span>
                    <span className="w-full text-sm break-words text-neutral-600">
                      {sampleLabel.description}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <ul className="mt-4 divide-y rounded-xl border empty:hidden">
        {items.map((item) => (
          <li key={item.id} className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold break-words">{item.name}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                {servicePriceLabel(item.priceKrw, locale)}
              </span>
              {!item.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {t('opxRequestsPaused')}
                </span>
              )}
            </div>
            {item.description && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-700">
                {item.description}
              </p>
            )}
            {item.paymentGuide && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words text-neutral-600">
                {item.paymentGuide}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => startEdit(item)}
                disabled={demo}
                className={buttonClass}
              >
                {t('opxEdit')}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteServiceItem(item.id)
                    if (editingId === item.id) reset()
                    await reload()
                  }, t('opxServiceDeleted'))
                }
                className={`${buttonClass} text-red-700`}
              >
                {t('opxDelete')}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">{t('opxRequestsTitle')}</h3>
      <ul className="mt-3 space-y-2">
        {requests.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {t('opxRequestsEmpty')}
          </li>
        )}
        {requests.map((request) => (
          <li key={request.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white break-words">
                {messageText(locale, `opxServiceRequestStatus${request.status}`)}
              </span>
              <span className="font-semibold break-words">
                {itemName(request.serviceItemId)}
              </span>
              <span className="text-sm break-words text-neutral-600">
                {request.guestLabel}
              </span>
            </div>
            {request.note && (
              <p className="mt-1 text-sm whitespace-pre-wrap break-words">{request.note}</p>
            )}
            <p className="mt-1 text-xs text-neutral-600 break-words">
              {t('opxRequestReceivedAt', { dateTime: formatDateTime(request.createdAt, locale) })}
            </p>
            {request.revokedAt ? (
              <p className="mt-1 text-xs font-semibold text-red-700 break-words">
                {t('opxServiceLinkRevoked')}
              </p>
            ) : request.expiresAt &&
              Date.parse(request.expiresAt) <= now ? (
              <p className="mt-1 text-xs font-semibold text-neutral-600 break-words">
                {t('opxServiceLinkExpired')}
              </p>
            ) : request.expiresAt ? (
              <p className="mt-1 text-xs text-neutral-600 break-words">
                {t('opxServiceLinkExpiresAt', {
                  dateTime: formatDateTime(request.expiresAt, locale),
                })}
              </p>
            ) : null}
            {!request.revokedAt &&
              !(request.expiresAt && Date.parse(request.expiresAt) <= now) && (
                <div className="mt-2">
                  <button
                    type="button"
                    disabled={busy || demo}
                    onClick={() => {
                      if (!window.confirm(t('opxRevokeServiceLinkConfirm'))) return
                      void run(async () => {
                        await revokeServiceRequest(request.id)
                        await reload()
                      }, t('opxServiceLinkRevokedDone'))
                    }}
                    className={`${buttonClass} text-red-700`}
                  >
                    {t('opxRevokeServiceLink')}
                  </button>
                </div>
              )}
            {request.status === 'pending' && (
              <div className="mt-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || demo}
                    onClick={() =>
                      void run(async () => {
                        await decideServiceRequest({
                          requestId: request.id,
                          decision: 'approved',
                        })
                        await reload()
                      }, t('opxRequestApproved'))
                    }
                    className={primaryClass}
                  >
                    {t('opxApprove')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || demo}
                    onClick={() =>
                      void run(async () => {
                        await decideServiceRequest({
                          requestId: request.id,
                          decision: 'rejected',
                        })
                        await reload()
                      }, t('opxRequestRejected'))
                    }
                    className={`${buttonClass} text-red-700`}
                  >
                    {t('opxReject')}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

function MessagesSection({
  property,
  templates,
  scheduled,
  demo,
  busy,
  run,
  reload,
}: SectionProps & { templates: MessageTemplate[]; scheduled: ScheduledMessage[] }) {
  const { locale, t } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [kind, setKind] = useState<string>(TEMPLATE_KIND_VALUES[0])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [channel, setChannel] = useState<'email' | 'sms'>('email')
  const [applyToAll, setApplyToAll] = useState(false)
  const [isActive, setIsActive] = useState(true)
  const formRef = useRef<HTMLFormElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)

  function reset() {
    setEditingId(null)
    setKind(TEMPLATE_KIND_VALUES[0])
    setSubject('')
    setBody('')
    setChannel('email')
    setApplyToAll(false)
    setIsActive(true)
  }

  function startEdit(template: MessageTemplate) {
    setEditingId(template.id)
    setKind(template.triggerType)
    setSubject(template.subject)
    setBody(template.body)
    setChannel(template.channel)
    setApplyToAll(template.propertyId === null)
    setIsActive(template.isActive)
    scrollToFormAndFocus(formRef.current, subjectRef.current)
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    await run(async () => {
      await saveMessageTemplate({
        id: editingId ?? crypto.randomUUID(),
        ownerId: property.ownerId,
        propertyId: applyToAll ? null : property.id,
        triggerType: kind as (typeof TEMPLATE_KIND_VALUES)[number],
        subject,
        body,
        channel,
        isActive,
      })
      reset()
      await reload()
    }, t('opxTemplateSaved'))
  }

  const pendingCount = scheduled.filter((m) => m.status === 'pending').length
  const kindLabel = (value: string) => messageText(locale, `opxTemplateKinds${value}`) ?? value

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {t('opxMessagesTitle', { templateCount: templates.length, pendingCount: pendingCount })}
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">{t('opxMessagesIntro')}</p>
      <form ref={formRef} onSubmit={handleSave} className="mt-3 scroll-mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            aria-label={t('opxSendTiming')}
            className={inputClass}
          >
            {TEMPLATE_KIND_VALUES.map((value) => (
              <option key={value} value={value}>
                {messageText(locale, `opxTemplateKinds${value}`) ?? value}
              </option>
            ))}
            {!TEMPLATE_KIND_VALUES.some((value) => value === kind) && (
              <option value={kind}>{kind}</option>
            )}
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}
            aria-label={t('opxChannel')}
            className={inputClass}
          >
            <option value="email">{t('opxEmailOption')}</option>
            <option value="sms">{t('opxSmsOption')}</option>
          </select>
          <input
            ref={subjectRef}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t('opxSubjectPlaceholder')}
            aria-label={t('opxSubjectLabel')}
            className={inputClass}
          />
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
              />
              {t('opxApplyToAll')}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              {t('opxUseTemplate')}
            </label>
          </div>
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('opxBodyPlaceholder')}
          aria-label={t('opxBodyLabel')}
          rows={4}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !body.trim()} className={primaryClass}>
            {editingId ? t('opxSaveTemplateEdit') : t('opxAddTemplate')}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              {t('opxCancel')}
            </button>
          )}
        </div>
      </form>
      <ul className="mt-4 space-y-2">
        {templates.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {t('opxTemplatesEmpty')}
          </li>
        )}
        {templates.map((template) => (
          <li key={template.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {kindLabel(template.triggerType)} ·{' '}
                {template.channel === 'sms' ? t('opxSmsShort') : t('opxEmailShort')} ·{' '}
                {template.propertyId === null
                  ? t('opxAllPropertiesDefault')
                  : t('opxThisPropertyOnly')}
              </span>
              <span className="font-semibold break-words">
                {template.subject || t('opxNoSubject')}
              </span>
              {!template.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {t('opxNotUsed')}
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap break-words text-neutral-700">
              {template.body}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => startEdit(template)}
                disabled={demo}
                className={buttonClass}
              >
                {t('opxEdit')}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteMessageTemplate(template.id)
                    if (editingId === template.id) reset()
                    await reload()
                  }, t('opxTemplateDeleted'))
                }
                className={`${buttonClass} text-red-700`}
              >
                {t('opxDelete')}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">{t('opxScheduledTitle')}</h3>
      {pendingCount > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {t('opxScheduledPendingNotice', { count: pendingCount })}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {scheduled.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {t('opxScheduledEmpty')}
          </li>
        )}
        {scheduled.map((entry) => (
          <li key={entry.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold break-words ${
                  entry.status === 'pending'
                    ? 'bg-amber-100 text-amber-900'
                    : entry.status === 'failed'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-neutral-100'
                }`}
              >
                {messageText(locale, `opxScheduledStatus${entry.status}`)}
              </span>
              <span className="text-sm break-words text-neutral-600">
                {entry.channel === 'sms' ? t('opxSmsShort') : t('opxEmailShort')}
                {entry.recipient
                  ? ` · ${entry.recipient}`
                  : ` · ${t('opxNoRecipient')}`}
              </span>
            </div>
            <p className="mt-1 text-sm break-words">
              {t('opxScheduledAt', { dateTime: formatDateTime(entry.sendAt, locale) })}
              {entry.sentAt
                ? ` · ${t('opxSentAt', { dateTime: formatDateTime(entry.sentAt, locale) })}`
                : ''}
              {entry.subject ? ` · ${entry.subject}` : ''}
            </p>
            {entry.body && (
              <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap break-words text-neutral-700">
                {entry.body}
              </p>
            )}
            {entry.lastError && (
              <p className="mt-1 text-sm break-words text-red-700">{entry.lastError}</p>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
