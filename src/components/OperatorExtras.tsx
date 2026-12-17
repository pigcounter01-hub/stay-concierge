import { friendlyErrorMessage } from '../lib/friendlyError'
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
  type LocalPlace,
  type MessageTemplate,
  type Reservation,
  type ScheduledMessage,
  type ScheduledMessageStatus,
  type ServiceItem,
  type ServiceRequest,
  type ServiceRequestStatus,
} from '../lib/api'
import {
  MAX_LOCAL_PLACES,
  SAMPLE_SERVICE_ITEMS,
  canAddLocalPlace,
  type SampleServiceItem,
} from '../lib/boardFeatures'
import { formatDateTime } from '../lib/format'
import { useI18n, type Locale } from '../lib/i18n'
import type { Property } from '../lib/properties'
import { stayUrl } from '../lib/publicGuide'
import { CopyButton } from './GuestExtras'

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

interface OperatorLabels {
  loadPartialFailed: (detail: string) => string
  saveFailed: (detail: string) => string
  title: string
  intro: string
  selectProperty: string
  demoNotice: string
  loading: string
  edit: string
  delete: string
  cancel: string
  close: string
  hidden: string
  sortOrder: string
  placesTitle: (count: number, max: number) => string
  addPlace: string
  addPlaceAria: string
  placesLimitHint: (max: number) => string
  placesFull: (max: number) => string
  placeCategory: string
  placeCategories: Record<string, string>
  placeNamePlaceholder: string
  placeName: string
  distancePlaceholder: string
  distanceLabel: string
  walkMinutesPlaceholder: string
  walkMinutesLabel: string
  mapQueryPlaceholder: string
  mapQueryLabel: string
  placeDescriptionPlaceholder: string
  placeDescriptionLabel: string
  showInPublicGuide: string
  savePlaceEdit: string
  registerPlace: string
  placeSaved: string
  placeDeleted: string
  placesEmpty: string
  walkMinutesBadge: (minutes: number) => string
  reservationsTitle: (count: number) => string
  reservationsIntro: string
  guestLabel: string
  checkinAt: string
  checkoutAt: string
  createReservation: string
  reservationCreated: string
  createdLinkTitle: string
  guestLink: string
  reservationsEmpty: string
  revoked: string
  valid: string
  revokeConfirm: string
  linkRevoked: string
  revokeLink: string
  servicesTitle: (itemCount: number, requestCount: number) => string
  serviceNamePlaceholder: string
  serviceName: string
  priceLabel: string
  acceptRequests: string
  serviceDescriptionPlaceholder: string
  serviceDescription: string
  paymentGuidePlaceholder: string
  paymentGuide: string
  saveServiceEdit: string
  addService: string
  serviceSaved: string
  serviceDeleted: string
  sampleServicesTitle: string
  sampleServicesIntro: string
  sampleBadge: string
  samplePrice: (price: string) => string
  sampleFillAria: (name: string) => string
  sampleItems: { name: string; description: string }[]
  requestsPaused: string
  requestsTitle: string
  requestsEmpty: string
  serviceFallbackName: string
  requestReceivedAt: (dateTime: string) => string
  approve: string
  reject: string
  requestApproved: string
  requestRejected: string
  serviceRequestStatus: Record<ServiceRequestStatus, string>
  price: (priceKrw: number) => string
  messagesTitle: (templateCount: number, pendingCount: number) => string
  messagesIntro: string
  sendTiming: string
  templateKinds: Record<string, string>
  channel: string
  emailOption: string
  smsOption: string
  emailShort: string
  smsShort: string
  subjectPlaceholder: string
  subjectLabel: string
  applyToAll: string
  useTemplate: string
  bodyPlaceholder: string
  bodyLabel: string
  saveTemplateEdit: string
  addTemplate: string
  templateSaved: string
  templateDeleted: string
  templatesEmpty: string
  allPropertiesDefault: string
  thisPropertyOnly: string
  noSubject: string
  notUsed: string
  scheduledTitle: string
  scheduledPendingNotice: (count: number) => string
  scheduledEmpty: string
  scheduledStatus: Record<ScheduledMessageStatus, string>
  noRecipient: string
  scheduledAt: (dateTime: string) => string
  sentAt: (dateTime: string) => string
}

const LABELS: Record<Locale, OperatorLabels> = {
  ko: {
    loadPartialFailed: (detail) => `일부 항목을 불러오지 못했어요: ${detail}`,
    saveFailed: (detail) => `저장하지 못했어요: ${detail}`,
    title: '주변 장소·예약·부가서비스·메시지',
    intro: '숙소를 고른 뒤 주변 장소, 예약자 전용 링크, 부가서비스와 자동 메시지를 관리해요.',
    selectProperty: '숙소 선택',
    demoNotice: '데모 모드에서는 이 기능을 저장할 수 없어요. 빈 상태로만 표시됩니다.',
    loading: '불러오는 중…',
    edit: '수정',
    delete: '삭제',
    cancel: '취소',
    close: '닫기',
    hidden: '숨김',
    sortOrder: '순서',
    placesTitle: (count, max) => `주변 장소 추천 (${count}/${max})`,
    addPlace: '장소 추가',
    addPlaceAria: '주변 장소 추가',
    placesLimitHint: (max) => `숙소당 최대 ${max}곳까지 추천할 수 있어요.`,
    placesFull: (max) =>
      `주변 장소 ${max}곳이 다 찼어요. 더 추가하려면 한 곳을 먼저 삭제해 주세요. 기존 장소 수정은 그대로 할 수 있습니다.`,
    placeCategory: '장소 카테고리',
    placeCategories: {
      맛집: '맛집',
      카페: '카페',
      편의점: '편의점',
      마트: '마트',
      약국: '약국',
      병원: '병원',
      지하철: '지하철',
      버스: '버스',
      관광: '관광',
      기타: '기타',
    },
    placeNamePlaceholder: '장소 이름 (예: OO분식)',
    placeName: '장소 이름',
    distancePlaceholder: '거리 안내 (예: 도보 3분, 지하철 2정거장)',
    distanceLabel: '거리 안내',
    walkMinutesPlaceholder: '도보 시간(분, 선택)',
    walkMinutesLabel: '도보 시간',
    mapQueryPlaceholder: '지도 검색어 (선택, 비우면 장소 이름)',
    mapQueryLabel: '지도 검색어',
    placeDescriptionPlaceholder: '추천 이유·팁 (선택)',
    placeDescriptionLabel: '장소 설명',
    showInPublicGuide: '공개 안내에 표시',
    savePlaceEdit: '장소 수정 저장',
    registerPlace: '+ 장소 등록',
    placeSaved: '주변 장소를 저장했어요.',
    placeDeleted: '주변 장소를 삭제했어요.',
    placesEmpty: '아직 등록한 주변 장소가 없어요.',
    walkMinutesBadge: (minutes) => `도보 ${minutes}분`,
    reservationsTitle: (count) => `예약·전용 링크 (${count})`,
    reservationsIntro:
      '전용 링크에서는 체크인 24시간 전부터 체크아웃 6시간 후까지만 출입 안내·도어 코드·와이파이가 보입니다. 링크 토큰은 등록할 때 한 번만 받을 수 있어, 잃어버리면 폐기하고 새로 등록해야 합니다. 예약자 표시에 이메일을 적으면 예약 메시지가 그 주소로 발송됩니다.',
    guestLabel: '예약자 이름 또는 이메일',
    checkinAt: '체크인 일시',
    checkoutAt: '체크아웃 일시',
    createReservation: '예약 등록하고 전용 링크 만들기',
    reservationCreated: '예약을 등록했어요. 전용 링크를 복사해 예약자에게 보내 주세요.',
    createdLinkTitle: '예약자 전용 링크 (지금 복사해 주세요. 다시 볼 수 없어요)',
    guestLink: '예약자 전용 링크',
    reservationsEmpty: '아직 등록한 예약이 없어요.',
    revoked: '폐기됨',
    valid: '유효',
    revokeConfirm:
      '이 예약의 전용 링크를 폐기할까요? 예약자는 더 이상 출입 안내를 볼 수 없습니다.',
    linkRevoked: '전용 링크를 폐기했어요.',
    revokeLink: '전용 링크 폐기',
    servicesTitle: (itemCount, requestCount) =>
      `부가서비스 (${itemCount}) · 신청 ${requestCount}건`,
    serviceNamePlaceholder: '서비스 이름 (예: 얼리 체크인)',
    serviceName: '서비스 이름',
    priceLabel: '가격 (원, 0이면 무료)',
    acceptRequests: '신청 받기',
    serviceDescriptionPlaceholder: '서비스 설명·조건 (선택)',
    serviceDescription: '서비스 설명',
    paymentGuidePlaceholder: '결제 안내 (선택, 예: 승인 후 계좌이체 안내를 보내드려요)',
    paymentGuide: '결제 안내',
    saveServiceEdit: '서비스 수정 저장',
    addService: '서비스 추가',
    serviceSaved: '부가서비스 항목을 저장했어요.',
    serviceDeleted: '부가서비스 항목을 삭제했어요.',
    sampleServicesTitle: '샘플 부가서비스',
    sampleServicesIntro:
      '아래는 예시예요. 눌러서 등록 폼에 채운 뒤 가격·조건을 고쳐 저장하면 실제 서비스가 됩니다. 샘플 자체는 신청을 받지 않습니다.',
    sampleBadge: '샘플',
    samplePrice: (price) => `${price} (예시)`,
    sampleFillAria: (name) => `샘플 ${name}을 등록 폼에 채우기`,
    sampleItems: [
      {
        name: '이른 체크인',
        description:
          '체크인 시간보다 일찍 입실할 수 있어요. 숙소 준비 상태에 따라 가능 여부가 달라집니다.',
      },
      {
        name: '늦은 체크아웃',
        description:
          '체크아웃 시간을 늦출 수 있어요. 다음 예약 일정에 따라 가능 여부가 달라집니다.',
      },
      { name: '추가 침구', description: '이불·베개 세트를 추가로 준비해 드려요.' },
      {
        name: '중간 청소',
        description: '머무시는 동안 한 번 청소와 수건 교체를 해 드려요.',
      },
      { name: '짐 보관', description: '체크인 전이나 체크아웃 뒤에 짐을 맡길 수 있어요.' },
    ],
    requestsPaused: '신청 중단',
    requestsTitle: '신청 내역',
    requestsEmpty: '아직 부가서비스 신청이 없어요.',
    serviceFallbackName: '부가서비스',
    requestReceivedAt: (dateTime) => `접수 ${dateTime}`,
    approve: '승인',
    reject: '거절',
    requestApproved: '신청을 승인했어요.',
    requestRejected: '신청을 거절했어요.',
    serviceRequestStatus: {
      pending: '대기 중',
      approved: '승인됨',
      rejected: '거절됨',
      cancelled: '취소됨',
    },
    price: (priceKrw) => {
      if (!Number.isFinite(priceKrw) || priceKrw < 0) return '가격 문의'
      if (priceKrw === 0) return '무료'
      return `${new Intl.NumberFormat('ko-KR').format(Math.round(priceKrw))}원`
    },
    messagesTitle: (templateCount, pendingCount) =>
      `메시지 템플릿 (${templateCount}) · 발송 대기 ${pendingCount}건`,
    messagesIntro:
      '제목·본문에 {{guest_label}}, {{property_name}} 치환자를 쓸 수 있어요. 예약 등록 시 활성 템플릿으로 발송 예약이 만들어지고, 발송 키가 연결되기 전에는 아래 대기 목록에 남습니다. 숙소 전용 템플릿이 기본(전체 숙소) 템플릿보다 우선합니다.',
    sendTiming: '발송 시점',
    templateKinds: {
      checkin_minus_1d: '체크인 하루 전',
      checkin_day: '체크인 당일',
      checkout_minus_1d: '체크아웃 하루 전',
      checkout_day: '체크아웃 당일',
    },
    channel: '발송 채널',
    emailOption: '이메일',
    smsOption: '문자(SMS)',
    emailShort: '이메일',
    smsShort: '문자',
    subjectPlaceholder: '제목 (이메일용, 선택)',
    subjectLabel: '템플릿 제목',
    applyToAll: '모든 숙소에 적용 (기본 템플릿)',
    useTemplate: '사용',
    bodyPlaceholder: '메시지 본문',
    bodyLabel: '템플릿 본문',
    saveTemplateEdit: '템플릿 수정 저장',
    addTemplate: '템플릿 추가',
    templateSaved: '메시지 템플릿을 저장했어요.',
    templateDeleted: '메시지 템플릿을 삭제했어요.',
    templatesEmpty: '아직 메시지 템플릿이 없어요.',
    allPropertiesDefault: '전체 숙소 기본',
    thisPropertyOnly: '이 숙소 전용',
    noSubject: '(제목 없음)',
    notUsed: '사용 안 함',
    scheduledTitle: '발송 대기·기록',
    scheduledPendingNotice: (count) =>
      `발송 대기 ${count}건이 있어요. 발송 키(Resend 등)가 연결되기 전에는 실제로 보내지지 않습니다.`,
    scheduledEmpty: '발송 대기 중인 메시지가 없어요.',
    scheduledStatus: {
      pending: '발송 대기',
      sending: '발송 중',
      sent: '발송됨',
      failed: '발송 실패',
      cancelled: '취소됨',
    },
    noRecipient: '수신처 없음 (예약자 표시에 이메일이 없어 대기 중)',
    scheduledAt: (dateTime) => `예정 ${dateTime}`,
    sentAt: (dateTime) => `발송 ${dateTime}`,
  },
  en: {
    loadPartialFailed: (detail) => `Some items could not be loaded: ${detail}`,
    saveFailed: (detail) => `Could not save: ${detail}`,
    title: 'Nearby places · Reservations · Extra services · Messages',
    intro:
      'Choose a property, then manage nearby places, guest-only links, extra services, and automatic messages.',
    selectProperty: 'Select property',
    demoNotice: 'In demo mode these features cannot be saved. They are shown empty only.',
    loading: 'Loading…',
    edit: 'Edit',
    delete: 'Delete',
    cancel: 'Cancel',
    close: 'Close',
    hidden: 'Hidden',
    sortOrder: 'Sort order',
    placesTitle: (count, max) => `Nearby place recommendations (${count}/${max})`,
    addPlace: 'Add place',
    addPlaceAria: 'Add a nearby place',
    placesLimitHint: (max) => `You can recommend up to ${max} places per property.`,
    placesFull: (max) =>
      `All ${max} nearby-place slots are full. Delete one place first to add another. You can still edit existing places.`,
    placeCategory: 'Place category',
    placeCategories: {
      맛집: 'Restaurants',
      카페: 'Cafés',
      편의점: 'Convenience stores',
      마트: 'Supermarkets',
      약국: 'Pharmacies',
      병원: 'Hospitals',
      지하철: 'Subway',
      버스: 'Bus',
      관광: 'Sightseeing',
      기타: 'Other',
    },
    placeNamePlaceholder: 'Place name (e.g. OO Snack Bar)',
    placeName: 'Place name',
    distancePlaceholder: 'Distance info (e.g. 3 min walk, 2 subway stops)',
    distanceLabel: 'Distance info',
    walkMinutesPlaceholder: 'Walking time (minutes, optional)',
    walkMinutesLabel: 'Walking time',
    mapQueryPlaceholder: 'Map search term (optional; defaults to place name)',
    mapQueryLabel: 'Map search term',
    placeDescriptionPlaceholder: 'Why you recommend it · tips (optional)',
    placeDescriptionLabel: 'Place description',
    showInPublicGuide: 'Show in the public guide',
    savePlaceEdit: 'Save place changes',
    registerPlace: '+ Add place',
    placeSaved: 'Nearby place saved.',
    placeDeleted: 'Nearby place deleted.',
    placesEmpty: 'No nearby places added yet.',
    walkMinutesBadge: (minutes) => `${minutes} min walk`,
    reservationsTitle: (count) => `Reservations · Guest links (${count})`,
    reservationsIntro:
      'The guest link shows entry instructions, door code, and Wi-Fi only from 24 hours before check-in until 6 hours after check-out. The link token is issued only once when you register, so if you lose it you must revoke it and register again. If you enter an email as the guest label, reservation messages are sent to that address.',
    guestLabel: 'Guest name or email',
    checkinAt: 'Check-in date & time',
    checkoutAt: 'Check-out date & time',
    createReservation: 'Register reservation & create guest link',
    reservationCreated:
      'Reservation registered. Copy the guest link and send it to the guest.',
    createdLinkTitle: 'Guest-only link (copy it now — it cannot be shown again)',
    guestLink: 'Guest-only link',
    reservationsEmpty: 'No reservations registered yet.',
    revoked: 'Revoked',
    valid: 'Active',
    revokeConfirm:
      'Revoke this reservation’s guest link? The guest will no longer be able to see the entry instructions.',
    linkRevoked: 'Guest link revoked.',
    revokeLink: 'Revoke guest link',
    servicesTitle: (itemCount, requestCount) =>
      `Extra services (${itemCount}) · ${requestCount} requests`,
    serviceNamePlaceholder: 'Service name (e.g. Early check-in)',
    serviceName: 'Service name',
    priceLabel: 'Price (KRW; 0 = free)',
    acceptRequests: 'Accept requests',
    serviceDescriptionPlaceholder: 'Service description · conditions (optional)',
    serviceDescription: 'Service description',
    paymentGuidePlaceholder:
      'Payment info (optional, e.g. We’ll send bank transfer details after approval)',
    paymentGuide: 'Payment info',
    saveServiceEdit: 'Save service changes',
    addService: 'Add service',
    serviceSaved: 'Extra service saved.',
    serviceDeleted: 'Extra service deleted.',
    sampleServicesTitle: 'Sample extra services',
    sampleServicesIntro:
      'These are examples. Tap one to fill the form, then adjust the price and conditions and save to make it a real service. Samples themselves do not accept requests.',
    sampleBadge: 'Sample',
    samplePrice: (price) => `${price} (example)`,
    sampleFillAria: (name) => `Fill the form with the sample “${name}”`,
    sampleItems: [
      {
        name: 'Early check-in',
        description:
          'Check in earlier than the standard time. Availability depends on whether the property is ready.',
      },
      {
        name: 'Late check-out',
        description:
          'Check out later than the standard time. Availability depends on the next reservation.',
      },
      {
        name: 'Extra bedding',
        description: 'We’ll prepare an extra duvet and pillow set.',
      },
      {
        name: 'Mid-stay cleaning',
        description: 'One cleaning and towel change during your stay.',
      },
      {
        name: 'Luggage storage',
        description: 'Store your luggage before check-in or after check-out.',
      },
    ],
    requestsPaused: 'Requests paused',
    requestsTitle: 'Request history',
    requestsEmpty: 'No extra service requests yet.',
    serviceFallbackName: 'Extra service',
    requestReceivedAt: (dateTime) => `Received ${dateTime}`,
    approve: 'Approve',
    reject: 'Reject',
    requestApproved: 'Request approved.',
    requestRejected: 'Request rejected.',
    serviceRequestStatus: {
      pending: 'Pending',
      approved: 'Approved',
      rejected: 'Rejected',
      cancelled: 'Cancelled',
    },
    price: (priceKrw) => {
      if (!Number.isFinite(priceKrw) || priceKrw < 0) return 'Ask for price'
      if (priceKrw === 0) return 'Free'
      return `KRW ${new Intl.NumberFormat('en-US').format(Math.round(priceKrw))}`
    },
    messagesTitle: (templateCount, pendingCount) =>
      `Message templates (${templateCount}) · ${pendingCount} awaiting sending`,
    messagesIntro:
      'You can use the {{guest_label}} and {{property_name}} placeholders in the subject and body. When a reservation is registered, sending is scheduled from active templates; until a sending key is connected, messages stay in the waiting list below. A property-specific template takes priority over the default (all properties) template.',
    sendTiming: 'Sending time',
    templateKinds: {
      checkin_minus_1d: 'Day before check-in',
      checkin_day: 'Check-in day',
      checkout_minus_1d: 'Day before check-out',
      checkout_day: 'Check-out day',
    },
    channel: 'Sending channel',
    emailOption: 'Email',
    smsOption: 'Text message (SMS)',
    emailShort: 'Email',
    smsShort: 'Text',
    subjectPlaceholder: 'Subject (for email, optional)',
    subjectLabel: 'Template subject',
    applyToAll: 'Apply to all properties (default template)',
    useTemplate: 'Use',
    bodyPlaceholder: 'Message body',
    bodyLabel: 'Template body',
    saveTemplateEdit: 'Save template changes',
    addTemplate: 'Add template',
    templateSaved: 'Message template saved.',
    templateDeleted: 'Message template deleted.',
    templatesEmpty: 'No message templates yet.',
    allPropertiesDefault: 'Default for all properties',
    thisPropertyOnly: 'This property only',
    noSubject: '(No subject)',
    notUsed: 'Not in use',
    scheduledTitle: 'Awaiting sending · history',
    scheduledPendingNotice: (count) =>
      `${count} message(s) are awaiting sending. They will not actually be sent until a sending key (e.g. Resend) is connected.`,
    scheduledEmpty: 'No messages awaiting sending.',
    scheduledStatus: {
      pending: 'Awaiting sending',
      sending: 'Sending',
      sent: 'Sent',
      failed: 'Sending failed',
      cancelled: 'Cancelled',
    },
    noRecipient: 'No recipient (waiting because the guest label has no email)',
    scheduledAt: (dateTime) => `Scheduled ${dateTime}`,
    sentAt: (dateTime) => `Sent ${dateTime}`,
  },
  ja: {
    loadPartialFailed: (detail) => `一部の項目を読み込めませんでした: ${detail}`,
    saveFailed: (detail) => `保存できませんでした: ${detail}`,
    title: '周辺スポット・予約・追加サービス・メッセージ',
    intro:
      '宿泊施設を選んで、周辺スポット、予約者専用リンク、追加サービス、自動メッセージを管理します。',
    selectProperty: '宿泊施設を選択',
    demoNotice: 'デモモードではこの機能を保存できません。空の状態でのみ表示されます。',
    loading: '読み込み中…',
    edit: '編集',
    delete: '削除',
    cancel: 'キャンセル',
    close: '閉じる',
    hidden: '非表示',
    sortOrder: '順序',
    placesTitle: (count, max) => `周辺スポットのおすすめ (${count}/${max})`,
    addPlace: 'スポットを追加',
    addPlaceAria: '周辺スポットを追加',
    placesLimitHint: (max) => `宿泊施設ごとに最大${max}か所までおすすめできます。`,
    placesFull: (max) =>
      `周辺スポット${max}か所がすべて埋まっています。追加するには先に1か所削除してください。既存スポットの編集はそのままできます。`,
    placeCategory: 'スポットのカテゴリ',
    placeCategories: {
      맛집: 'グルメ',
      카페: 'カフェ',
      편의점: 'コンビニ',
      마트: 'スーパー',
      약국: '薬局',
      병원: '病院',
      지하철: '地下鉄',
      버스: 'バス',
      관광: '観光',
      기타: 'その他',
    },
    placeNamePlaceholder: 'スポット名（例：OO食堂）',
    placeName: 'スポット名',
    distancePlaceholder: '距離案内（例：徒歩3分、地下鉄2駅）',
    distanceLabel: '距離案内',
    walkMinutesPlaceholder: '徒歩時間（分、任意）',
    walkMinutesLabel: '徒歩時間',
    mapQueryPlaceholder: '地図検索ワード（任意、空欄ならスポット名）',
    mapQueryLabel: '地図検索ワード',
    placeDescriptionPlaceholder: 'おすすめ理由・コツ（任意）',
    placeDescriptionLabel: 'スポットの説明',
    showInPublicGuide: '公開案内に表示',
    savePlaceEdit: 'スポットの変更を保存',
    registerPlace: '+ スポットを登録',
    placeSaved: '周辺スポットを保存しました。',
    placeDeleted: '周辺スポットを削除しました。',
    placesEmpty: 'まだ登録した周辺スポットがありません。',
    walkMinutesBadge: (minutes) => `徒歩${minutes}分`,
    reservationsTitle: (count) => `予約・専用リンク (${count})`,
    reservationsIntro:
      '専用リンクでは、チェックイン24時間前からチェックアウト6時間後までだけ入室案内・ドアコード・Wi-Fiが表示されます。リンクのトークンは登録時に一度だけ受け取れるため、失くした場合は無効化して登録し直す必要があります。予約者表示にメールアドレスを書くと、予約メッセージがそのアドレスに送信されます。',
    guestLabel: '予約者名またはメール',
    checkinAt: 'チェックイン日時',
    checkoutAt: 'チェックアウト日時',
    createReservation: '予約を登録して専用リンクを作成',
    reservationCreated:
      '予約を登録しました。専用リンクをコピーして予約者に送ってください。',
    createdLinkTitle: '予約者専用リンク（今コピーしてください。再表示できません）',
    guestLink: '予約者専用リンク',
    reservationsEmpty: 'まだ登録した予約がありません。',
    revoked: '無効化済み',
    valid: '有効',
    revokeConfirm:
      'この予約の専用リンクを無効化しますか？予約者は入室案内を見られなくなります。',
    linkRevoked: '専用リンクを無効化しました。',
    revokeLink: '専用リンクを無効化',
    servicesTitle: (itemCount, requestCount) =>
      `追加サービス (${itemCount}) · 申込 ${requestCount}件`,
    serviceNamePlaceholder: 'サービス名（例：アーリーチェックイン）',
    serviceName: 'サービス名',
    priceLabel: '料金（ウォン、0なら無料）',
    acceptRequests: '申込を受け付ける',
    serviceDescriptionPlaceholder: 'サービス説明・条件（任意）',
    serviceDescription: 'サービス説明',
    paymentGuidePlaceholder: '支払い案内（任意、例：承認後に振込案内をお送りします）',
    paymentGuide: '支払い案内',
    saveServiceEdit: 'サービスの変更を保存',
    addService: 'サービスを追加',
    serviceSaved: '追加サービスを保存しました。',
    serviceDeleted: '追加サービスを削除しました。',
    sampleServicesTitle: 'サンプル追加サービス',
    sampleServicesIntro:
      '以下は例です。タップして登録フォームに入力し、料金・条件を直して保存すると実際のサービスになります。サンプル自体は申込を受け付けません。',
    sampleBadge: 'サンプル',
    samplePrice: (price) => `${price}（例）`,
    sampleFillAria: (name) => `サンプル「${name}」を登録フォームに入力`,
    sampleItems: [
      {
        name: 'アーリーチェックイン',
        description:
          'チェックイン時間より早く入室できます。宿泊施設の準備状況により可否が変わります。',
      },
      {
        name: 'レイトチェックアウト',
        description:
          'チェックアウト時間を遅らせることができます。次の予約状況により可否が変わります。',
      },
      { name: '追加寝具', description: '布団・枕セットを追加でご用意します。' },
      {
        name: '途中清掃',
        description: '滞在中に一度、清掃とタオル交換を行います。',
      },
      {
        name: '荷物預かり',
        description: 'チェックイン前やチェックアウト後に荷物を預けられます。',
      },
    ],
    requestsPaused: '申込停止中',
    requestsTitle: '申込履歴',
    requestsEmpty: 'まだ追加サービスの申込がありません。',
    serviceFallbackName: '追加サービス',
    requestReceivedAt: (dateTime) => `受付 ${dateTime}`,
    approve: '承認',
    reject: '却下',
    requestApproved: '申込を承認しました。',
    requestRejected: '申込を却下しました。',
    serviceRequestStatus: {
      pending: '待機中',
      approved: '承認済み',
      rejected: '却下済み',
      cancelled: 'キャンセル済み',
    },
    price: (priceKrw) => {
      if (!Number.isFinite(priceKrw) || priceKrw < 0) return '料金はお問い合わせ'
      if (priceKrw === 0) return '無料'
      return `${new Intl.NumberFormat('ja-JP').format(Math.round(priceKrw))}ウォン`
    },
    messagesTitle: (templateCount, pendingCount) =>
      `メッセージテンプレート (${templateCount}) · 送信待機 ${pendingCount}件`,
    messagesIntro:
      '件名・本文に {{guest_label}}、{{property_name}} の置換子を使えます。予約登録時に有効なテンプレートで送信予約が作成され、送信キーが接続されるまでは下の待機リストに残ります。宿泊施設専用テンプレートが基本（全宿泊施設）テンプレートより優先されます。',
    sendTiming: '送信タイミング',
    templateKinds: {
      checkin_minus_1d: 'チェックイン前日',
      checkin_day: 'チェックイン当日',
      checkout_minus_1d: 'チェックアウト前日',
      checkout_day: 'チェックアウト当日',
    },
    channel: '送信チャネル',
    emailOption: 'メール',
    smsOption: 'SMS（ショートメッセージ）',
    emailShort: 'メール',
    smsShort: 'SMS',
    subjectPlaceholder: '件名（メール用、任意）',
    subjectLabel: 'テンプレート件名',
    applyToAll: 'すべての宿泊施設に適用（基本テンプレート）',
    useTemplate: '使用',
    bodyPlaceholder: 'メッセージ本文',
    bodyLabel: 'テンプレート本文',
    saveTemplateEdit: 'テンプレートの変更を保存',
    addTemplate: 'テンプレートを追加',
    templateSaved: 'メッセージテンプレートを保存しました。',
    templateDeleted: 'メッセージテンプレートを削除しました。',
    templatesEmpty: 'まだメッセージテンプレートがありません。',
    allPropertiesDefault: '全宿泊施設の基本',
    thisPropertyOnly: 'この宿泊施設専用',
    noSubject: '（件名なし）',
    notUsed: '使用しない',
    scheduledTitle: '送信待機・履歴',
    scheduledPendingNotice: (count) =>
      `送信待機が${count}件あります。送信キー（Resendなど）が接続されるまでは実際には送信されません。`,
    scheduledEmpty: '送信待機中のメッセージがありません。',
    scheduledStatus: {
      pending: '送信待機',
      sending: '送信中',
      sent: '送信済み',
      failed: '送信失敗',
      cancelled: 'キャンセル済み',
    },
    noRecipient: '宛先なし（予約者表示にメールがなく待機中）',
    scheduledAt: (dateTime) => `予定 ${dateTime}`,
    sentAt: (dateTime) => `送信 ${dateTime}`,
  },
  zh: {
    loadPartialFailed: (detail) => `部分项目加载失败：${detail}`,
    saveFailed: (detail) => `保存失败：${detail}`,
    title: '周边地点·预订·附加服务·消息',
    intro: '选择房源后，管理周边地点、预订者专用链接、附加服务和自动消息。',
    selectProperty: '选择房源',
    demoNotice: '演示模式下无法保存此功能，仅以空状态显示。',
    loading: '加载中…',
    edit: '修改',
    delete: '删除',
    cancel: '取消',
    close: '关闭',
    hidden: '已隐藏',
    sortOrder: '顺序',
    placesTitle: (count, max) => `周边地点推荐 (${count}/${max})`,
    addPlace: '添加地点',
    addPlaceAria: '添加周边地点',
    placesLimitHint: (max) => `每个房源最多可推荐 ${max} 个地点。`,
    placesFull: (max) =>
      `周边地点已满 ${max} 个。如需添加，请先删除一个地点。仍可修改现有地点。`,
    placeCategory: '地点类别',
    placeCategories: {
      맛집: '美食',
      카페: '咖啡厅',
      편의점: '便利店',
      마트: '超市',
      약국: '药店',
      병원: '医院',
      지하철: '地铁',
      버스: '公交',
      관광: '观光',
      기타: '其他',
    },
    placeNamePlaceholder: '地点名称（例：OO小吃店）',
    placeName: '地点名称',
    distancePlaceholder: '距离说明（例：步行3分钟，地铁2站）',
    distanceLabel: '距离说明',
    walkMinutesPlaceholder: '步行时间（分钟，可选）',
    walkMinutesLabel: '步行时间',
    mapQueryPlaceholder: '地图搜索词（可选，留空则使用地点名称）',
    mapQueryLabel: '地图搜索词',
    placeDescriptionPlaceholder: '推荐理由·小贴士（可选）',
    placeDescriptionLabel: '地点说明',
    showInPublicGuide: '在公开指南中显示',
    savePlaceEdit: '保存地点修改',
    registerPlace: '+ 注册地点',
    placeSaved: '已保存周边地点。',
    placeDeleted: '已删除周边地点。',
    placesEmpty: '尚未添加周边地点。',
    walkMinutesBadge: (minutes) => `步行${minutes}分钟`,
    reservationsTitle: (count) => `预订·专用链接 (${count})`,
    reservationsIntro:
      '专用链接仅在入住前24小时至退房后6小时内显示入住指南、门锁密码和Wi-Fi。链接令牌仅在登记时发放一次，如丢失需作废后重新登记。若在预订者标识中填写邮箱，预订消息将发送到该地址。',
    guestLabel: '预订者姓名或邮箱',
    checkinAt: '入住时间',
    checkoutAt: '退房时间',
    createReservation: '登记预订并创建专用链接',
    reservationCreated: '已登记预订。请复制专用链接发送给预订者。',
    createdLinkTitle: '预订者专用链接（请立即复制，之后无法再查看）',
    guestLink: '预订者专用链接',
    reservationsEmpty: '尚未登记预订。',
    revoked: '已作废',
    valid: '有效',
    revokeConfirm: '要作废此预订的专用链接吗？预订者将无法再查看入住指南。',
    linkRevoked: '已作废专用链接。',
    revokeLink: '作废专用链接',
    servicesTitle: (itemCount, requestCount) =>
      `附加服务 (${itemCount}) · 申请 ${requestCount} 件`,
    serviceNamePlaceholder: '服务名称（例：提前入住）',
    serviceName: '服务名称',
    priceLabel: '价格（韩元，0为免费）',
    acceptRequests: '接受申请',
    serviceDescriptionPlaceholder: '服务说明·条件（可选）',
    serviceDescription: '服务说明',
    paymentGuidePlaceholder: '付款说明（可选，例：批准后将发送转账说明）',
    paymentGuide: '付款说明',
    saveServiceEdit: '保存服务修改',
    addService: '添加服务',
    serviceSaved: '已保存附加服务。',
    serviceDeleted: '已删除附加服务。',
    sampleServicesTitle: '示例附加服务',
    sampleServicesIntro:
      '以下为示例。点击填入登记表单，修改价格和条件后保存即可成为正式服务。示例本身不接受申请。',
    sampleBadge: '示例',
    samplePrice: (price) => `${price}（示例）`,
    sampleFillAria: (name) => `将示例“${name}”填入登记表单`,
    sampleItems: [
      {
        name: '提前入住',
        description: '可在入住时间之前提前入住。是否可行取决于房源准备情况。',
      },
      {
        name: '延迟退房',
        description: '可推迟退房时间。是否可行取决于下一笔预订安排。',
      },
      { name: '额外寝具', description: '额外准备一套被褥和枕头。' },
      { name: '中途清扫', description: '入住期间进行一次清扫并更换毛巾。' },
      { name: '行李寄存', description: '入住前或退房后可寄存行李。' },
    ],
    requestsPaused: '已暂停申请',
    requestsTitle: '申请记录',
    requestsEmpty: '尚无附加服务申请。',
    serviceFallbackName: '附加服务',
    requestReceivedAt: (dateTime) => `受理 ${dateTime}`,
    approve: '批准',
    reject: '拒绝',
    requestApproved: '已批准申请。',
    requestRejected: '已拒绝申请。',
    serviceRequestStatus: {
      pending: '等待中',
      approved: '已批准',
      rejected: '已拒绝',
      cancelled: '已取消',
    },
    price: (priceKrw) => {
      if (!Number.isFinite(priceKrw) || priceKrw < 0) return '价格请咨询'
      if (priceKrw === 0) return '免费'
      return `${new Intl.NumberFormat('zh-CN').format(Math.round(priceKrw))}韩元`
    },
    messagesTitle: (templateCount, pendingCount) =>
      `消息模板 (${templateCount}) · 待发送 ${pendingCount} 件`,
    messagesIntro:
      '可在标题和正文中使用 {{guest_label}}、{{property_name}} 占位符。登记预订时会根据启用的模板创建发送预约；在连接发送密钥之前，消息会留在下方待发送列表中。房源专用模板优先于默认（全部房源）模板。',
    sendTiming: '发送时机',
    templateKinds: {
      checkin_minus_1d: '入住前一天',
      checkin_day: '入住当天',
      checkout_minus_1d: '退房前一天',
      checkout_day: '退房当天',
    },
    channel: '发送渠道',
    emailOption: '邮件',
    smsOption: '短信（SMS）',
    emailShort: '邮件',
    smsShort: '短信',
    subjectPlaceholder: '标题（邮件用，可选）',
    subjectLabel: '模板标题',
    applyToAll: '应用于所有房源（默认模板）',
    useTemplate: '使用',
    bodyPlaceholder: '消息正文',
    bodyLabel: '模板正文',
    saveTemplateEdit: '保存模板修改',
    addTemplate: '添加模板',
    templateSaved: '已保存消息模板。',
    templateDeleted: '已删除消息模板。',
    templatesEmpty: '尚无消息模板。',
    allPropertiesDefault: '全部房源默认',
    thisPropertyOnly: '仅此房源',
    noSubject: '（无标题）',
    notUsed: '不使用',
    scheduledTitle: '待发送·记录',
    scheduledPendingNotice: (count) =>
      `有 ${count} 件待发送。在连接发送密钥（如 Resend）之前不会实际发送。`,
    scheduledEmpty: '没有待发送的消息。',
    scheduledStatus: {
      pending: '待发送',
      sending: '发送中',
      sent: '已发送',
      failed: '发送失败',
      cancelled: '已取消',
    },
    noRecipient: '无收件地址（预订者标识中无邮箱，等待中）',
    scheduledAt: (dateTime) => `预定 ${dateTime}`,
    sentAt: (dateTime) => `发送 ${dateTime}`,
  },
}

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
  const { locale } = useI18n()
  const labels = LABELS[locale]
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
        failures.push(errorMessage(result.reason, locale))
      }
    })
    if (failures.length) {
      setMessage(labels.loadPartialFailed(failures[0]))
    }
    setLoading(false)
  }, [demo, propertyId, properties, labels, locale])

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
      setMessage(labels.saveFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  if (properties.length === 0) return null

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">{labels.title}</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">{labels.intro}</p>
      <select
        value={propertyId}
        onChange={(e) => setPropertyId(e.target.value)}
        aria-label={labels.selectProperty}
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
          {labels.demoNotice}
        </p>
      )}
      {message && (
        <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm break-words">{message}</p>
      )}
      {loading && <p className="mt-3 text-sm text-neutral-600">{labels.loading}</p>}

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
  const { locale } = useI18n()
  const labels = LABELS[locale]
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
    }, labels.placeSaved)
  }

  return (
    <details className="mt-5 rounded-xl border p-3" open>
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {labels.placesTitle(places.length, MAX_LOCAL_PLACES)}
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={demo || busy || atLimit}
          onClick={() => {
            reset()
            setShowForm(true)
          }}
          aria-label={labels.addPlaceAria}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          <span aria-hidden="true" className="text-lg leading-none">+</span> {labels.addPlace}
        </button>
        <span className="text-sm text-neutral-600 break-words">
          {labels.placesLimitHint(MAX_LOCAL_PLACES)}
        </span>
      </div>
      {atLimit && !editingId && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {labels.placesFull(MAX_LOCAL_PLACES)}
        </p>
      )}
      {showForm && (
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label={labels.placeCategory}
            className={inputClass}
          >
            {PLACE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {labels.placeCategories[c] ?? c}
              </option>
            ))}
            {!PLACE_CATEGORIES.includes(category) && (
              <option value={category}>{category}</option>
            )}
          </select>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={labels.placeNamePlaceholder}
            aria-label={labels.placeName}
            className={inputClass}
          />
          <input
            value={distanceText}
            onChange={(e) => setDistanceText(e.target.value)}
            placeholder={labels.distancePlaceholder}
            aria-label={labels.distanceLabel}
            className={inputClass}
          />
          <input
            type="number"
            min={0}
            value={walkMinutes}
            onChange={(e) => setWalkMinutes(e.target.value)}
            placeholder={labels.walkMinutesPlaceholder}
            aria-label={labels.walkMinutesLabel}
            className={inputClass}
          />
          <input
            value={mapQuery}
            onChange={(e) => setMapQuery(e.target.value)}
            placeholder={labels.mapQueryPlaceholder}
            aria-label={labels.mapQueryLabel}
            className={inputClass}
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            aria-label={labels.sortOrder}
            className={inputClass}
          />
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={labels.placeDescriptionPlaceholder}
          aria-label={labels.placeDescriptionLabel}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isVisible}
            onChange={(e) => setIsVisible(e.target.checked)}
          />
          {labels.showInPublicGuide}
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy || demo || !name.trim() || atLimit}
            className={primaryClass}
          >
            {editingId ? labels.savePlaceEdit : labels.registerPlace}
          </button>
          <button
            type="button"
            onClick={() => {
              reset()
              setShowForm(false)
            }}
            className={buttonClass}
          >
            {labels.cancel}
          </button>
        </div>
      </form>
      )}
      <ul className="mt-4 space-y-2">
        {places.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {labels.placesEmpty}
          </li>
        )}
        {places.map((place) => (
          <li key={place.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {labels.placeCategories[place.category] ?? place.category}
              </span>
              <span className="font-semibold break-words">{place.name}</span>
              {(place.distanceText || place.walkMinutes !== null) && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                  {place.distanceText ||
                    labels.walkMinutesBadge(place.walkMinutes ?? 0)}
                </span>
              )}
              {!place.isVisible && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {labels.hidden}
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
                {labels.edit}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteLocalPlace(place.id)
                    if (editingId === place.id) reset()
                    await reload()
                  }, labels.placeDeleted)
                }
                className={`${buttonClass} text-red-700`}
              >
                {labels.delete}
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
  const { locale } = useI18n()
  const labels = LABELS[locale]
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
    }, labels.reservationCreated)
  }

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {labels.reservationsTitle(reservations.length)}
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">
        {labels.reservationsIntro}
      </p>
      <form onSubmit={handleCreate} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
            placeholder={labels.guestLabel}
            aria-label={labels.guestLabel}
            className={inputClass}
          />
          <span className="hidden sm:block" />
          <label className="block text-sm">
            <span className="font-semibold">{labels.checkinAt}</span>
            <input
              type="datetime-local"
              value={checkinAt}
              onChange={(e) => setCheckinAt(e.target.value)}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold">{labels.checkoutAt}</span>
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
          {labels.createReservation}
        </button>
      </form>
      {createdLink && (
        <div className="mt-3 rounded-xl border border-neutral-900 p-3">
          <p className="text-sm font-semibold break-words">{labels.createdLinkTitle}</p>
          <p className="mt-2 rounded-lg bg-neutral-100 p-3 text-sm break-all">{createdLink}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={createdLink} label={labels.guestLink} />
            <button type="button" onClick={() => setCreatedLink('')} className={buttonClass}>
              {labels.close}
            </button>
          </div>
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {reservations.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {labels.reservationsEmpty}
          </li>
        )}
        {reservations.map((reservation) => (
          <li key={reservation.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold break-words">{reservation.guestLabel}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs break-words">
                {reservation.revokedAt ? labels.revoked : labels.valid}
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
                  if (!window.confirm(labels.revokeConfirm)) return
                  void run(async () => {
                    await revokeReservation(reservation.id)
                    await reload()
                  }, labels.linkRevoked)
                }}
                className={`${buttonClass} mt-2 text-red-700`}
              >
                {labels.revokeLink}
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
  const { locale } = useI18n()
  const labels = LABELS[locale]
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

  // 샘플 표시는 locale별로 번역하되, 폼에 채우는 저장값은 기존 한국어 샘플을 유지한다.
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
    }, labels.serviceSaved)
  }

  const itemName = (id: string) =>
    items.find((item) => item.id === id)?.name ?? labels.serviceFallbackName

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {labels.servicesTitle(items.length, requests.length)}
      </summary>
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={labels.serviceNamePlaceholder}
            aria-label={labels.serviceName}
            className={inputClass}
          />
          <label className="block text-sm">
            <span className="font-semibold">{labels.priceLabel}</span>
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
            aria-label={labels.sortOrder}
            className={inputClass}
          />
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            {labels.acceptRequests}
          </label>
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={labels.serviceDescriptionPlaceholder}
          aria-label={labels.serviceDescription}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <textarea
          value={paymentGuide}
          onChange={(e) => setPaymentGuide(e.target.value)}
          placeholder={labels.paymentGuidePlaceholder}
          aria-label={labels.paymentGuide}
          rows={2}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !name.trim()} className={primaryClass}>
            {editingId ? labels.saveServiceEdit : labels.addService}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              {labels.cancel}
            </button>
          )}
        </div>
      </form>
      {items.length === 0 && (
        <div className="mt-4">
          <h3 className="font-bold break-words">{labels.sampleServicesTitle}</h3>
          <p className="mt-1 text-sm text-neutral-600 break-words">
            {labels.sampleServicesIntro}
          </p>
          <ul className="mt-3 divide-y rounded-xl border">
            {SAMPLE_SERVICE_ITEMS.map((sample, index) => {
              const sampleLabel = labels.sampleItems[index] ?? sample
              return (
                <li key={sample.name}>
                  <button
                    type="button"
                    disabled={demo || busy}
                    onClick={() => fillFromSample(sample)}
                    aria-label={labels.sampleFillAria(sampleLabel.name)}
                    className="flex min-h-11 w-full flex-wrap items-center gap-2 p-3 text-left disabled:opacity-50"
                  >
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      {labels.sampleBadge}
                    </span>
                    <span className="font-semibold break-words">{sampleLabel.name}</span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold break-words">
                      {labels.samplePrice(labels.price(sample.priceKrw))}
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
                {labels.price(item.priceKrw)}
              </span>
              {!item.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {labels.requestsPaused}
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
                {labels.edit}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteServiceItem(item.id)
                    if (editingId === item.id) reset()
                    await reload()
                  }, labels.serviceDeleted)
                }
                className={`${buttonClass} text-red-700`}
              >
                {labels.delete}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">{labels.requestsTitle}</h3>
      <ul className="mt-3 space-y-2">
        {requests.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {labels.requestsEmpty}
          </li>
        )}
        {requests.map((request) => (
          <li key={request.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white break-words">
                {labels.serviceRequestStatus[request.status]}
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
              {labels.requestReceivedAt(formatDateTime(request.createdAt, locale))}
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
                      }, labels.requestApproved)
                    }
                    className={primaryClass}
                  >
                    {labels.approve}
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
                      }, labels.requestRejected)
                    }
                    className={`${buttonClass} text-red-700`}
                  >
                    {labels.reject}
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
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [editingId, setEditingId] = useState<string | null>(null)
  const [kind, setKind] = useState<string>(TEMPLATE_KIND_VALUES[0])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [channel, setChannel] = useState<'email' | 'sms'>('email')
  const [applyToAll, setApplyToAll] = useState(false)
  const [isActive, setIsActive] = useState(true)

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
    }, labels.templateSaved)
  }

  const pendingCount = scheduled.filter((m) => m.status === 'pending').length
  const kindLabel = (value: string) => labels.templateKinds[value] ?? value

  return (
    <details className="mt-4 rounded-xl border p-3">
      <summary className="min-h-11 cursor-pointer font-bold break-words">
        {labels.messagesTitle(templates.length, pendingCount)}
      </summary>
      <p className="mt-2 text-sm text-neutral-600 break-words">{labels.messagesIntro}</p>
      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            aria-label={labels.sendTiming}
            className={inputClass}
          >
            {TEMPLATE_KIND_VALUES.map((value) => (
              <option key={value} value={value}>
                {labels.templateKinds[value] ?? value}
              </option>
            ))}
            {!TEMPLATE_KIND_VALUES.some((value) => value === kind) && (
              <option value={kind}>{kind}</option>
            )}
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'email' | 'sms')}
            aria-label={labels.channel}
            className={inputClass}
          >
            <option value="email">{labels.emailOption}</option>
            <option value="sms">{labels.smsOption}</option>
          </select>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={labels.subjectPlaceholder}
            aria-label={labels.subjectLabel}
            className={inputClass}
          />
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
              />
              {labels.applyToAll}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              {labels.useTemplate}
            </label>
          </div>
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={labels.bodyPlaceholder}
          aria-label={labels.bodyLabel}
          rows={4}
          className="w-full rounded-lg border p-3"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || demo || !body.trim()} className={primaryClass}>
            {editingId ? labels.saveTemplateEdit : labels.addTemplate}
          </button>
          {editingId && (
            <button type="button" onClick={reset} className={buttonClass}>
              {labels.cancel}
            </button>
          )}
        </div>
      </form>
      <ul className="mt-4 space-y-2">
        {templates.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {labels.templatesEmpty}
          </li>
        )}
        {templates.map((template) => (
          <li key={template.id} className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500 break-words">
                {kindLabel(template.triggerType)} ·{' '}
                {template.channel === 'sms' ? labels.smsShort : labels.emailShort} ·{' '}
                {template.propertyId === null
                  ? labels.allPropertiesDefault
                  : labels.thisPropertyOnly}
              </span>
              <span className="font-semibold break-words">
                {template.subject || labels.noSubject}
              </span>
              {!template.isActive && (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
                  {labels.notUsed}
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
                {labels.edit}
              </button>
              <button
                type="button"
                disabled={busy || demo}
                onClick={() =>
                  void run(async () => {
                    await deleteMessageTemplate(template.id)
                    if (editingId === template.id) reset()
                    await reload()
                  }, labels.templateDeleted)
                }
                className={`${buttonClass} text-red-700`}
              >
                {labels.delete}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-6 font-bold break-words">{labels.scheduledTitle}</h3>
      {pendingCount > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 break-words">
          {labels.scheduledPendingNotice(pendingCount)}
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {scheduled.length === 0 && (
          <li className="rounded-xl border border-dashed p-4 text-center text-sm text-neutral-600 break-words">
            {labels.scheduledEmpty}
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
                {labels.scheduledStatus[entry.status]}
              </span>
              <span className="text-sm break-words text-neutral-600">
                {entry.channel === 'sms' ? labels.smsShort : labels.emailShort}
                {entry.recipient
                  ? ` · ${entry.recipient}`
                  : ` · ${labels.noRecipient}`}
              </span>
            </div>
            <p className="mt-1 text-sm break-words">
              {labels.scheduledAt(formatDateTime(entry.sendAt, locale))}
              {entry.sentAt
                ? ` · ${labels.sentAt(formatDateTime(entry.sentAt, locale))}`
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
