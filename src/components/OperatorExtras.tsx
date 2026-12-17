import { useCallback, useEffect, useState, type FormEvent } from 'react'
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
  saveLocalPlace,
  saveMessageTemplate,
  saveServiceItem,
  SCHEDULED_MESSAGE_STATUS_LABELS,
  SERVICE_REQUEST_STATUS_LABELS,
  type LocalPlace,
  type MessageTemplate,
  type Reservation,
  type ScheduledMessage,
  type ServiceItem,
  type ServiceRequest,
} from '../lib/api'
import { servicePriceLabel } from '../lib/competitor'
import {
  MAX_LOCAL_PLACES,
  SAMPLE_SERVICE_ITEMS,
  canAddLocalPlace,
  type SampleServiceItem,
} from '../lib/boardFeatures'
import { formatDateTime } from '../lib/format'
import type { Property } from '../lib/properties'
import { stayUrl } from '../lib/publicGuide'
import { CopyButton } from './GuestExtras'

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : '알 수 없는 오류가 발생했어요.'
}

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

const TEMPLATE_KINDS = [
  { value: 'checkin_minus_1d', label: '체크인 하루 전' },
  { value: 'checkin_day', label: '체크인 당일' },
  { value: 'checkout_minus_1d', label: '체크아웃 하루 전' },
  { value: 'checkout_day', label: '체크아웃 당일' },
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
}: {
  properties: Property[]
  demo: boolean
  selectedId?: string | null
}) {
  const [propertyId, setPropertyId] = useState<string>('')
  const [message, setMessage] = useState('')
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

  const property = properties.find((p) => p.id === propertyId) ?? null

  const reload = useCallback(async () => {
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
        failures.push(errorMessage(result.reason))
      }
    })
    if (failures.length) {
      setMessage(`일부 항목을 불러오지 못했어요: ${failures[0]}`)
    }
    setLoading(false)
  }, [demo, propertyId, properties])

  useEffect(() => {
    void reload()
  }, [reload])

  async function run(action: () => Promise<void>, done: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await action()
      setMessage(done)
    } catch (e) {
      setMessage(`저장하지 못했어요: ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  if (properties.length === 0) return null

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">주변 장소·예약·부가서비스·메시지</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">
        숙소를 고른 뒤 주변 장소, 예약자 전용 링크, 부가서비스와 자동 메시지를 관리해요.
      </p>
      <select
        value={propertyId}
        onChange={(e) => setPropertyId(e.target.value)}
        aria-label="숙소 선택"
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
          데모 모드에서는 이 기능을 저장할 수 없어요. 빈 상태로만 표시됩니다.
        </p>
      )}
      {message && (
        <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm break-words">{message}</p>
      )}
      {loading && <p className="mt-3 text-sm text-neutral-600">불러오는 중…</p>}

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
    }, '주변 장소를 저장했어요.')
  }

  return (
    <details className="mt-5 rounded-xl border p-3" open>
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        주변 장소 추천 ({places.length}/{MAX_LOCAL_PLACES})
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={demo || busy || atLimit}
          onClick={() => {
            reset()
            setShowForm(true)
          }}
          aria-label="주변 장소 추가"
          className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          <span aria-hidden="true" className="text-lg leading-none">+</span> 장소 추가
        </button>
        <span className="text-sm text-neutral-600 break-words">
          숙소당 최대 {MAX_LOCAL_PLACES}곳까지 추천할 수 있어요.
        </span>
      </div>
      {atLimit && !editingId && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          주변 장소 {MAX_LOCAL_PLACES}곳이 다 찼어요. 더 추가하려면 한 곳을
          먼저 삭제해 주세요. 기존 장소 수정은 그대로 할 수 있습니다.
        </p>
      )}
      {showForm && (
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="장소 카테고리"
            className={inputClass}
          >
            {PLACE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
            {!PLACE_CATEGORIES.includes(category) && <option>{category}</option>}
          </select>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="장소 이름 (예: OO분식)"
            aria-label="장소 이름"
            className={inputClass}
          />
          <input
            value={distanceText}
            onChange={(e) => setDistanceText(e.target.value)}
            placeholder="거리 안내 (예: 도보 3분, 지하철 2정거장)"
            aria-label="거리 안내"
            className={inputClass}
          />
          <input
            type="number"
            min={0}
            value={walkMinutes}
            onChange={(e) => setWalkMinutes(e.target.value)}
            placeholder="도보 시간(분, 선택)"
            aria-label="도보 시간"
            className={inputClass}
          />
          <input
            value={mapQuery}
            onChange={(e) => setMapQuery(e.target.value)}
            placeholder="지도 검색어 (선택, 비우면 장소 이름)"
            aria-label="지도 검색어"
            className={inputClass}
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            aria-label="순서"
            className={inputClass}
          />
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="추천 이유·팁 (선택)"
          aria-label="장소 설명"
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isVisible}
            onChange={(e) => setIsVisible(e.target.checked)}
          />
          공개 안내에 표시
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy || demo || !name.trim() || atLimit}
            className={primaryClass}
          >
            {editingId ? '장소 수정 저장' : '+ 장소 등록'}
          </button>
          <button
            type="button"
            onClick={() => {
              reset()
              setShowForm(false)
            }}
            className={buttonClass}
          >
            취소
          </button>
        </div>
      </form>
      )}
      <ul className="mt-4 space-y-2">
        {places.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            아직 등록한 주변 장소가 없어요.
          </li>
        )}
        {places.map((place) => (
          <li key={place.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {place.category}
              </span>
              <span className="font-semibold break-words">{place.name}</span>
              {(place.distanceText || place.walkMinutes !== null) && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                  {place.distanceText || `도보 ${place.walkMinutes}분`}
                </span>
              )}
              {!place.isVisible && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  숨김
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
                수정
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteLocalPlace(place.id)
                    if (editingId === place.id) reset()
                    await reload()
                  }, '주변 장소를 삭제했어요.')
                }
                className={`${buttonClass} text-red-700`}
              >
                삭제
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
  const [guestLabel, setGuestLabel] = useState('')
  const [checkinAt, setCheckinAt] = useState('')
  const [checkoutAt, setCheckoutAt] = useState('')
  const [createdLink, setCreatedLink] = useState('')

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!guestLabel.trim() || !checkinAt || !checkoutAt) return
    await run(async () => {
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
    }, '예약을 등록했어요. 전용 링크를 복사해 예약자에게 보내 주세요.')
  }

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        예약·전용 링크 ({reservations.length})
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">
        전용 링크에서는 체크인 24시간 전부터 체크아웃 6시간 후까지만 출입 안내·도어
        코드·와이파이가 보입니다. 링크 토큰은 등록할 때 한 번만 받을 수 있어, 잃어버리면
        폐기하고 새로 등록해야 합니다. 예약자 표시에 이메일을 적으면 예약 메시지가 그
        주소로 발송됩니다.
      </p>
      <form onSubmit={handleCreate} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
            placeholder="예약자 이름 또는 이메일"
            aria-label="예약자 이름 또는 이메일"
            className={inputClass}
          />
          <span className="hidden sm:block" />
          <label className="block text-sm">
            <span className="font-semibold">체크인 일시</span>
            <input
              type="datetime-local"
              value={checkinAt}
              onChange={(e) => setCheckinAt(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold">체크아웃 일시</span>
            <input
              type="datetime-local"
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
          예약 등록하고 전용 링크 만들기
        </button>
      </form>
      {createdLink && (
        <div className="mt-3 rounded-xl border border-neutral-900 p-3">
          <p className="text-sm font-semibold break-words">
            예약자 전용 링크 (지금 복사해 주세요. 다시 볼 수 없어요)
          </p>
          <p className="mt-2 rounded-lg bg-neutral-100 p-3 text-sm break-all">{createdLink}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={createdLink} label="예약자 전용 링크" />
            <button type="button" onClick={() => setCreatedLink('')} className={buttonClass}>
              닫기
            </button>
          </div>
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {reservations.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            아직 등록한 예약이 없어요.
          </li>
        )}
        {reservations.map((reservation) => (
          <li key={reservation.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold break-words">{reservation.guestLabel}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                {reservation.revokedAt ? '폐기됨' : '유효'}
              </span>
            </div>
            <p className="mt-1 text-sm break-words text-neutral-600">
              {formatDateTime(reservation.checkinAt)} –{' '}
              {formatDateTime(reservation.checkoutAt)}
            </p>
            {!reservation.revokedAt && (
              <button
                type="button"
                disabled={busy || demo}
                onClick={() => {
                  if (!window.confirm('이 예약의 전용 링크를 폐기할까요? 예약자는 더 이상 출입 안내를 볼 수 없습니다.'))
                    return
                  void run(async () => {
                    await revokeReservation(reservation.id)
                    await reload()
                  }, '전용 링크를 폐기했어요.')
                }}
                className={`${buttonClass} mt-2 text-red-700`}
              >
                전용 링크 폐기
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
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [priceKrw, setPriceKrw] = useState(0)
  const [paymentGuide, setPaymentGuide] = useState('')
  const [sortOrder, setSortOrder] = useState(0)
  const [isActive, setIsActive] = useState(true)

  function reset() {
    setEditingId(null)
    setName('')
    setDescription('')
    setPriceKrw(0)
    setPaymentGuide('')
    setSortOrder((items.length + 1) * 10)
    setIsActive(true)
  }

  function fillFromSample(sample: SampleServiceItem) {
    setEditingId(null)
    setName(sample.name)
    setDescription(sample.description)
    setPriceKrw(sample.priceKrw)
    setPaymentGuide(sample.paymentGuide)
    setSortOrder((items.length + 1) * 10)
    setIsActive(true)
  }

  function startEdit(item: ServiceItem) {
    setEditingId(item.id)
    setName(item.name)
    setDescription(item.description)
    setPriceKrw(item.priceKrw)
    setPaymentGuide(item.paymentGuide)
    setSortOrder(item.sortOrder)
    setIsActive(item.isActive)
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
    }, '부가서비스 항목을 저장했어요.')
  }

  const itemName = (id: string) =>
    items.find((item) => item.id === id)?.name ?? '부가서비스'

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        부가서비스 ({items.length}) · 신청 {requests.length}건
      </summary>
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="서비스 이름 (예: 얼리 체크인)"
            aria-label="서비스 이름"
            className={inputClass}
          />
          <label className="block text-sm">
            <span className="font-semibold">가격 (원, 0이면 무료)</span>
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
            aria-label="순서"
            className={inputClass}
          />
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            신청 받기
          </label>
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="서비스 설명·조건 (선택)"
          aria-label="서비스 설명"
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <textarea
          value={paymentGuide}
          onChange={(e) => setPaymentGuide(e.target.value)}
          placeholder="결제 안내 (선택, 예: 승인 후 계좌이체 안내를 보내드려요)"
          aria-label="결제 안내"
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !name.trim()} className={primaryClass}>
            {editingId ? '서비스 수정 저장' : '서비스 추가'}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              취소
            </button>
          )}
        </div>
      </form>
      {items.length === 0 && (
        <div className="mt-4">
          <h3 className="font-bold break-words">샘플 부가서비스</h3>
          <p className="mt-1 text-sm text-neutral-600 break-words">
            아래는 예시예요. 눌러서 등록 폼에 채운 뒤 가격·조건을 고쳐
            저장하면 실제 서비스가 됩니다. 샘플 자체는 신청을 받지 않습니다.
          </p>
          <ul className="mt-3 divide-y rounded-xl border">
            {SAMPLE_SERVICE_ITEMS.map((sample) => (
              <li key={sample.name}>
                <button
                  type="button"
                  disabled={demo || busy}
                  onClick={() => fillFromSample(sample)}
                  aria-label={`샘플 ${sample.name}을 등록 폼에 채우기`}
                  className="flex min-h-11 w-full flex-wrap items-center gap-2 p-3 text-left disabled:opacity-50"
                >
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    샘플
                  </span>
                  <span className="font-semibold break-words">{sample.name}</span>
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                    {servicePriceLabel(sample.priceKrw)} (예시)
                  </span>
                  <span className="w-full text-sm break-words text-neutral-600">
                    {sample.description}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="mt-4 divide-y rounded-xl border empty:hidden">
        {items.map((item) => (
          <li key={item.id} className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold break-words">{item.name}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                {servicePriceLabel(item.priceKrw)}
              </span>
              {!item.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  신청 중단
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
                수정
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteServiceItem(item.id)
                    if (editingId === item.id) reset()
                    await reload()
                  }, '부가서비스 항목을 삭제했어요.')
                }
                className={`${buttonClass} text-red-700`}
              >
                삭제
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">신청 내역</h3>
      <ul className="mt-3 space-y-2">
        {requests.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            아직 부가서비스 신청이 없어요.
          </li>
        )}
        {requests.map((request) => (
          <li key={request.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white break-words">
                {SERVICE_REQUEST_STATUS_LABELS[request.status]}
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
            <p className="mt-1 text-xs text-neutral-500 break-words">
              접수 {formatDateTime(request.createdAt)}
            </p>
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
                      }, '신청을 승인했어요.')
                    }
                    className={primaryClass}
                  >
                    승인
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
                      }, '신청을 거절했어요.')
                    }
                    className={`${buttonClass} text-red-700`}
                  >
                    거절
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
  const [editingId, setEditingId] = useState<string | null>(null)
  const [kind, setKind] = useState<string>(TEMPLATE_KINDS[0].value)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [channel, setChannel] = useState<'email' | 'sms'>('email')
  const [applyToAll, setApplyToAll] = useState(false)
  const [isActive, setIsActive] = useState(true)

  function reset() {
    setEditingId(null)
    setKind(TEMPLATE_KINDS[0].value)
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
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    await run(async () => {
      await saveMessageTemplate({
        id: editingId ?? crypto.randomUUID(),
        ownerId: property.ownerId,
        propertyId: applyToAll ? null : property.id,
        triggerType: kind as (typeof TEMPLATE_KINDS)[number]['value'],
        subject,
        body,
        channel,
        isActive,
      })
      reset()
      await reload()
    }, '메시지 템플릿을 저장했어요.')
  }

  const pendingCount = scheduled.filter((m) => m.status === 'pending').length
  const kindLabel = (value: string) =>
    TEMPLATE_KINDS.find((k) => k.value === value)?.label ?? value

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        메시지 템플릿 ({templates.length}) · 발송 대기 {pendingCount}건
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">
        제목·본문에 {'{{guest_label}}'}, {'{{property_name}}'} 치환자를 쓸 수 있어요.
        예약 등록 시 활성 템플릿으로 발송 예약이 만들어지고, 발송 키가 연결되기 전에는
        아래 대기 목록에 남습니다. 숙소 전용 템플릿이 기본(전체 숙소) 템플릿보다
        우선합니다.
      </p>
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            aria-label="발송 시점"
            className={inputClass}
          >
            {TEMPLATE_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
            {!TEMPLATE_KINDS.some((k) => k.value === kind) && (
              <option value={kind}>{kind}</option>
            )}
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}
            aria-label="발송 채널"
            className={inputClass}
          >
            <option value="email">이메일</option>
            <option value="sms">문자(SMS)</option>
          </select>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="제목 (이메일용, 선택)"
            aria-label="템플릿 제목"
            className={inputClass}
          />
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
              />
              모든 숙소에 적용 (기본 템플릿)
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              사용
            </label>
          </div>
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="메시지 본문"
          aria-label="템플릿 본문"
          rows={4}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !body.trim()} className={primaryClass}>
            {editingId ? '템플릿 수정 저장' : '템플릿 추가'}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              취소
            </button>
          )}
        </div>
      </form>
      <ul className="mt-4 space-y-2">
        {templates.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            아직 메시지 템플릿이 없어요.
          </li>
        )}
        {templates.map((template) => (
          <li key={template.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {kindLabel(template.triggerType)} ·{' '}
                {template.channel === 'sms' ? '문자' : '이메일'} ·{' '}
                {template.propertyId === null ? '전체 숙소 기본' : '이 숙소 전용'}
              </span>
              <span className="font-semibold break-words">
                {template.subject || '(제목 없음)'}
              </span>
              {!template.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  사용 안 함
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
                수정
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteMessageTemplate(template.id)
                    if (editingId === template.id) reset()
                    await reload()
                  }, '메시지 템플릿을 삭제했어요.')
                }
                className={`${buttonClass} text-red-700`}
              >
                삭제
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">발송 대기·기록</h3>
      {pendingCount > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          발송 대기 {pendingCount}건이 있어요. 발송 키(Resend 등)가 연결되기 전에는 실제로
          보내지지 않습니다.
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {scheduled.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            발송 대기 중인 메시지가 없어요.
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
                {SCHEDULED_MESSAGE_STATUS_LABELS[entry.status]}
              </span>
              <span className="text-sm break-words text-neutral-600">
                {entry.channel === 'sms' ? '문자' : '이메일'}
                {entry.recipient
                  ? ` · ${entry.recipient}`
                  : ' · 수신처 없음 (예약자 표시에 이메일이 없어 대기 중)'}
              </span>
            </div>
            <p className="mt-1 text-sm break-words">
              예정 {formatDateTime(entry.sendAt)}
              {entry.sentAt ? ` · 발송 ${formatDateTime(entry.sentAt)}` : ''}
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
