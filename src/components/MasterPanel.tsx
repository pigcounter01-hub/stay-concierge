import { friendlyErrorMessage } from '../lib/friendlyError'
import { useCallback, useEffect, useState } from 'react'
import {
  masterGetOperator,
  masterGetProperty,
  masterListAuditLogs,
  masterListErrorLogs,
  masterListOperators,
  masterSetOperatorSuspension,
  type ErrorLog,
  masterUpdateContent,
  masterUpdateProperty,
  masterUpdateSubscription,
  type MasterOperatorDetail,
  type MasterPropertyDetail,
} from '../lib/api'
import {
  masterAccess,
  validateReason,
  validateSubscription,
  type AuditLog,
  type OperatorSummary,
  type Role,
  type SubscriptionStatus,
} from '../lib/master'
import type { PropertyType } from '../lib/properties'
import { formatDate, formatDateTime } from '../lib/format'
import { useI18n, type Locale } from '../lib/i18n'
import type { RequestStatus } from '../lib/requests'

const errorMessage = friendlyErrorMessage

const TYPES: PropertyType[] = ['원룸', '오피스텔', '투룸', '레지던스']

interface MasterLabels {
  title: string
  mfaRequired: string
  goMfa: string
  intro: string
  loadOperatorsFailed: (message: string) => string
  loadOperatorFailed: (message: string) => string
  loadPropertyFailed: (message: string) => string
  loadErrorLogsFailed: (message: string) => string
  loadAuditLogsFailed: (message: string) => string
  suspensionReasonRequired: (reasonError: string) => string
  unsuspendedDone: string
  suspendedDone: string
  suspensionFailed: (message: string) => string
  searchPlaceholder: string
  subscriptionAll: string
  search: string
  auditLog: string
  errorLog: string
  suspensionReason: string
  suspensionReasonPlaceholder: string
  noOperators: string
  master: string
  operator: string
  subscription: Record<SubscriptionStatus, string>
  propertiesBadge: (subscription: string, count: number, limit: number) => string
  joined: (date: string) => string
  suspended: string
  unsuspend: string
  suspendOperator: string
  errorLogsTitle: (count: number) => string
  auditLogsTitle: (count: number) => string
  noRecords: string
  reasonLine: (reason: string) => string
  targetLine: (targetType: string, targetId: string) => string
  auditActions: Record<string, string>
  subscriptionSaved: string
  subscriptionSaveFailed: (message: string) => string
  notifications: (value: string) => string
  emailNotSet: string
  notificationsOff: string
  subscriptionManual: string
  subscriptionHint: string
  propertyLimit: string
  expiresAt: string
  saveSubscription: string
  propertiesTitle: (count: number) => string
  noProperties: string
  published: string
  unpublished: string
  inactive: string
  unprocessed: (count: number) => string
  reasonPlaceholder: string
  reasonTooShort: string
  reasonTooLong: string
  subscriptionInvalid: string
  propertyLimitInvalid: string
  propertyMasterView: (name: string) => string
  editPropertyTitle: string
  propertyNamePlaceholder: string
  publish: string
  active: string
  contactGuidePlaceholder: string
  savePropertyEdit: string
  propertySaved: string
  propertySaveFailed: (message: string) => string
  contentsTitle: (count: number) => string
  publicSetting: string
  hidden: string
  reviewed: string
  notReviewed: string
  saveContentEdit: string
  cancel: string
  edit: string
  contentSaved: string
  contentSaveFailed: (message: string) => string
  recentRequestsTitle: (count: number) => string
  noRequests: string
  status: Record<RequestStatus, string>
  propertyTypes: Record<PropertyType, string>
  requestTypes: Record<string, string>
  categories: Record<string, string>
}

const LABELS: Record<Locale, MasterLabels> = {
  ko: {
    title: '마스터 관리',
    mfaRequired:
      '마스터 계정이지만 MFA(2단계 인증)가 완료되지 않아 마스터 화면을 열 수 없어요. 아래 인증 앱 등록에서 TOTP를 등록하고 다시 로그인해 주세요. 서버도 MFA 미충족 세션의 마스터 조회를 차단합니다.',
    goMfa: '인증 앱 등록으로 이동',
    intro:
      '읽기 전용이 기본입니다. 운영자·숙소 열람과 모든 수정은 감사 로그에 기록되고, 수정할 때는 사유가 필요합니다.',
    loadOperatorsFailed: (message) => `운영자 목록을 불러오지 못했어요: ${message}`,
    loadOperatorFailed: (message) => `운영자 상세를 불러오지 못했어요: ${message}`,
    loadPropertyFailed: (message) => `숙소 상세를 불러오지 못했어요: ${message}`,
    loadErrorLogsFailed: (message) => `오류 로그를 불러오지 못했어요: ${message}`,
    loadAuditLogsFailed: (message) => `감사 로그를 불러오지 못했어요: ${message}`,
    suspensionReasonRequired: (reasonError) =>
      `정지·해제에는 사유가 필요해요. ${reasonError} 아래 상세의 사유 칸에 입력해 주세요.`,
    unsuspendedDone: '운영자 정지를 해제했어요. 감사 로그에 기록됐습니다.',
    suspendedDone:
      '운영자를 정지했어요. 공개 안내와 접수가 중단되고 감사 로그에 기록됐습니다.',
    suspensionFailed: (message) => `정지 상태를 바꾸지 못했어요: ${message}`,
    searchPlaceholder: '운영자 이메일·이름·아이디 검색',
    subscriptionAll: '구독 전체',
    search: '검색',
    auditLog: '감사 로그',
    errorLog: '오류 로그',
    suspensionReason: '정지·해제 사유',
    suspensionReasonPlaceholder: '운영자 정지·해제 사유 (필수, 감사 로그에 기록)',
    noOperators: '운영자가 없어요.',
    master: '마스터',
    operator: '운영자',
    subscription: { TRIAL: '체험', ACTIVE: '유료', EXPIRED: '만료' },
    propertiesBadge: (subscription, count, limit) =>
      `${subscription} · 숙소 ${count}/${limit}`,
    joined: (date) => `가입 ${date}`,
    suspended: '정지됨',
    unsuspend: '정지 해제',
    suspendOperator: '운영자 정지',
    errorLogsTitle: (count) => `오류 로그 (최근 ${count}건)`,
    auditLogsTitle: (count) => `감사 로그 (최근 ${count}건)`,
    noRecords: '아직 기록이 없어요.',
    reasonLine: (reason) => `사유: ${reason}`,
    targetLine: (targetType, targetId) => `대상 ${targetType} ${targetId}`,
    auditActions: {
      view_operator: '운영자 열람',
      view_property: '숙소 열람',
      update_property: '숙소 수정',
      update_content: '안내 수정',
      subscription_change: '구독 변경',
      notification_retry: '알림 재발송',
      operator_suspend: '운영자 정지',
      operator_unsuspend: '운영자 정지 해제',
    },
    subscriptionSaved: '구독 상태를 변경했어요. 감사 로그에 기록됐습니다.',
    subscriptionSaveFailed: (message) => `구독을 바꾸지 못했어요: ${message}`,
    notifications: (value) => `알림 ${value}`,
    emailNotSet: '이메일 미설정',
    notificationsOff: '꺼짐',
    subscriptionManual: '구독 수동 관리',
    subscriptionHint:
      '무료 안내서 1개, 유료는 숙소당 월 9,900원 가설. 자동 결제는 없습니다.',
    propertyLimit: '숙소 한도',
    expiresAt: '만료일',
    saveSubscription: '구독 변경 저장',
    propertiesTitle: (count) => `숙소 ${count}개`,
    noProperties: '등록한 숙소가 없어요.',
    published: '발행됨',
    unpublished: '미발행',
    inactive: '비활성',
    unprocessed: (count) => `미처리 요청 ${count}건`,
    reasonPlaceholder: '수정 사유 (필수, 감사 로그에 기록)',
    reasonTooShort: '수정 사유를 2자 이상 입력해 주세요.',
    reasonTooLong: '수정 사유는 500자 이하로 입력해 주세요.',
    subscriptionInvalid: '구독 상태가 올바르지 않습니다.',
    propertyLimitInvalid: '숙소 한도가 올바르지 않습니다.',
    propertyMasterView: (name) => `${name} (마스터 조회)`,
    editPropertyTitle: '숙소 수정 (사유 필수)',
    propertyNamePlaceholder: '숙소명',
    publish: '발행',
    active: '활성',
    contactGuidePlaceholder: '연락 안내',
    savePropertyEdit: '숙소 수정 저장',
    propertySaved: '숙소를 수정했어요. 감사 로그에 기록됐습니다.',
    propertySaveFailed: (message) => `숙소를 수정하지 못했어요: ${message}`,
    contentsTitle: (count) => `안내 ${count}개`,
    publicSetting: '공개 설정',
    hidden: '숨김',
    reviewed: '검수 완료',
    notReviewed: '미검수',
    saveContentEdit: '안내 수정 저장',
    cancel: '취소',
    edit: '수정',
    contentSaved: '안내를 수정했어요. 내용이 바뀌면 재검수가 필요합니다.',
    contentSaveFailed: (message) => `안내를 수정하지 못했어요: ${message}`,
    recentRequestsTitle: (count) => `최근 요청 ${count}건`,
    noRequests: '요청이 없어요.',
    status: { received: '접수', in_progress: '처리 중', completed: '완료' },
    propertyTypes: {
      원룸: '원룸',
      오피스텔: '오피스텔',
      투룸: '투룸',
      레지던스: '레지던스',
    },
    requestTypes: {
      생활용품: '생활용품',
      청결: '청결',
      시설: '시설',
      기타: '기타',
    },
    categories: {
      와이파이: '와이파이',
      냉난방: '냉난방',
      온수: '온수',
      세탁: '세탁',
      주방: '주방',
      분리수거: '분리수거',
      주차: '주차',
      택배: '택배',
      '생활 규칙': '생활 규칙',
      '긴급 연락': '긴급 연락',
      '퇴실 안내': '퇴실 안내',
      가전: '가전',
      기타: '기타',
    },
  },
  en: {
    title: 'Master admin',
    mfaRequired:
      'This is a master account, but MFA (two-step verification) is not complete, so the master panel cannot open. Register TOTP in the authenticator app settings below and sign in again. The server also blocks master lookups from sessions without MFA.',
    goMfa: 'Go to authenticator app registration',
    intro:
      'Read-only by default. Viewing operators and properties and every edit are recorded in the audit log, and edits require a reason.',
    loadOperatorsFailed: (message) => `Could not load the operator list: ${message}`,
    loadOperatorFailed: (message) => `Could not load operator details: ${message}`,
    loadPropertyFailed: (message) => `Could not load property details: ${message}`,
    loadErrorLogsFailed: (message) => `Could not load error logs: ${message}`,
    loadAuditLogsFailed: (message) => `Could not load audit logs: ${message}`,
    suspensionReasonRequired: (reasonError) =>
      `A reason is required to suspend or unsuspend. ${reasonError} Enter it in the reason field in the details below.`,
    unsuspendedDone: 'Operator suspension lifted. Recorded in the audit log.',
    suspendedDone:
      'Operator suspended. Their public guide and request intake are stopped, and this was recorded in the audit log.',
    suspensionFailed: (message) => `Could not change suspension status: ${message}`,
    searchPlaceholder: 'Search operator email, name, or ID',
    subscriptionAll: 'All subscriptions',
    search: 'Search',
    auditLog: 'Audit log',
    errorLog: 'Error log',
    suspensionReason: 'Suspension / unsuspension reason',
    suspensionReasonPlaceholder:
      'Reason for suspending or unsuspending the operator (required, recorded in audit log)',
    noOperators: 'No operators.',
    master: 'Master',
    operator: 'Operator',
    subscription: { TRIAL: 'Trial', ACTIVE: 'Paid', EXPIRED: 'Expired' },
    propertiesBadge: (subscription, count, limit) =>
      `${subscription} · Properties ${count}/${limit}`,
    joined: (date) => `Joined ${date}`,
    suspended: 'Suspended',
    unsuspend: 'Lift suspension',
    suspendOperator: 'Suspend operator',
    errorLogsTitle: (count) => `Error log (latest ${count})`,
    auditLogsTitle: (count) => `Audit log (latest ${count})`,
    noRecords: 'No records yet.',
    reasonLine: (reason) => `Reason: ${reason}`,
    targetLine: (targetType, targetId) => `Target ${targetType} ${targetId}`,
    auditActions: {
      view_operator: 'Viewed operator',
      view_property: 'Viewed property',
      update_property: 'Edited property',
      update_content: 'Edited guide',
      subscription_change: 'Changed subscription',
      notification_retry: 'Resent notification',
      operator_suspend: 'Suspended operator',
      operator_unsuspend: 'Lifted operator suspension',
    },
    subscriptionSaved: 'Subscription updated. Recorded in the audit log.',
    subscriptionSaveFailed: (message) => `Could not change subscription: ${message}`,
    notifications: (value) => `Notifications ${value}`,
    emailNotSet: 'email not set',
    notificationsOff: 'off',
    subscriptionManual: 'Manual subscription management',
    subscriptionHint:
      'Hypothesis: 1 free guide, paid is KRW 9,900 per property per month. No automatic billing.',
    propertyLimit: 'Property limit',
    expiresAt: 'Expiry date',
    saveSubscription: 'Save subscription change',
    propertiesTitle: (count) => `${count} properties`,
    noProperties: 'No properties registered.',
    published: 'Published',
    unpublished: 'Unpublished',
    inactive: 'Inactive',
    unprocessed: (count) => `${count} unprocessed requests`,
    reasonPlaceholder: 'Reason for edit (required, recorded in audit log)',
    reasonTooShort: 'Please enter a reason of at least 2 characters.',
    reasonTooLong: 'Please keep the reason to 500 characters or fewer.',
    subscriptionInvalid: 'The subscription status is not valid.',
    propertyLimitInvalid: 'The property limit is not valid.',
    propertyMasterView: (name) => `${name} (master view)`,
    editPropertyTitle: 'Edit property (reason required)',
    propertyNamePlaceholder: 'Property name',
    publish: 'Publish',
    active: 'Active',
    contactGuidePlaceholder: 'Contact guidance',
    savePropertyEdit: 'Save property edit',
    propertySaved: 'Property updated. Recorded in the audit log.',
    propertySaveFailed: (message) => `Could not edit property: ${message}`,
    contentsTitle: (count) => `${count} guides`,
    publicSetting: 'Public',
    hidden: 'Hidden',
    reviewed: 'Reviewed',
    notReviewed: 'Not reviewed',
    saveContentEdit: 'Save guide edit',
    cancel: 'Cancel',
    edit: 'Edit',
    contentSaved: 'Guide updated. Changed content needs re-review.',
    contentSaveFailed: (message) => `Could not edit guide: ${message}`,
    recentRequestsTitle: (count) => `Recent requests (${count})`,
    noRequests: 'No requests.',
    status: {
      received: 'Received',
      in_progress: 'In progress',
      completed: 'Completed',
    },
    propertyTypes: {
      원룸: 'Studio',
      오피스텔: 'Officetel',
      투룸: 'Two-room',
      레지던스: 'Residence',
    },
    requestTypes: {
      생활용품: 'Supplies',
      청결: 'Cleaning',
      시설: 'Facilities',
      기타: 'Other',
    },
    categories: {
      와이파이: 'Wi-Fi',
      냉난방: 'Heating & cooling',
      온수: 'Hot water',
      세탁: 'Laundry',
      주방: 'Kitchen',
      분리수거: 'Recycling',
      주차: 'Parking',
      택배: 'Parcels',
      '생활 규칙': 'House rules',
      '긴급 연락': 'Emergency contacts',
      '퇴실 안내': 'Checkout info',
      가전: 'Appliances',
      기타: 'Other',
    },
  },
  ja: {
    title: 'マスター管理',
    mfaRequired:
      'マスターアカウントですが、MFA（2段階認証）が完了していないためマスター画面を開けません。下の認証アプリ登録でTOTPを登録し、再度ログインしてください。サーバーもMFA未完了セッションのマスター照会をブロックします。',
    goMfa: '認証アプリ登録へ移動',
    intro:
      '基本は読み取り専用です。運営者・宿の閲覧とすべての修正は監査ログに記録され、修正には理由が必要です。',
    loadOperatorsFailed: (message) => `運営者リストを読み込めませんでした: ${message}`,
    loadOperatorFailed: (message) => `運営者の詳細を読み込めませんでした: ${message}`,
    loadPropertyFailed: (message) => `宿の詳細を読み込めませんでした: ${message}`,
    loadErrorLogsFailed: (message) => `エラーログを読み込めませんでした: ${message}`,
    loadAuditLogsFailed: (message) => `監査ログを読み込めませんでした: ${message}`,
    suspensionReasonRequired: (reasonError) =>
      `停止・解除には理由が必要です。${reasonError} 下の詳細の理由欄に入力してください。`,
    unsuspendedDone: '運営者の停止を解除しました。監査ログに記録されました。',
    suspendedDone:
      '運営者を停止しました。公開案内と受付が中断され、監査ログに記録されました。',
    suspensionFailed: (message) => `停止状態を変更できませんでした: ${message}`,
    searchPlaceholder: '運営者のメール・名前・IDを検索',
    subscriptionAll: 'サブスクリプション全体',
    search: '検索',
    auditLog: '監査ログ',
    errorLog: 'エラーログ',
    suspensionReason: '停止・解除の理由',
    suspensionReasonPlaceholder: '運営者の停止・解除の理由（必須、監査ログに記録）',
    noOperators: '運営者がいません。',
    master: 'マスター',
    operator: '運営者',
    subscription: { TRIAL: '体験', ACTIVE: '有料', EXPIRED: '期限切れ' },
    propertiesBadge: (subscription, count, limit) =>
      `${subscription} · 宿 ${count}/${limit}`,
    joined: (date) => `登録 ${date}`,
    suspended: '停止中',
    unsuspend: '停止解除',
    suspendOperator: '運営者を停止',
    errorLogsTitle: (count) => `エラーログ（最近 ${count}件）`,
    auditLogsTitle: (count) => `監査ログ（最近 ${count}件）`,
    noRecords: 'まだ記録がありません。',
    reasonLine: (reason) => `理由: ${reason}`,
    targetLine: (targetType, targetId) => `対象 ${targetType} ${targetId}`,
    auditActions: {
      view_operator: '運営者を閲覧',
      view_property: '宿を閲覧',
      update_property: '宿を修正',
      update_content: '案内を修正',
      subscription_change: 'サブスクリプション変更',
      notification_retry: '通知を再送',
      operator_suspend: '運営者を停止',
      operator_unsuspend: '運営者の停止を解除',
    },
    subscriptionSaved: 'サブスクリプションを変更しました。監査ログに記録されました。',
    subscriptionSaveFailed: (message) =>
      `サブスクリプションを変更できませんでした: ${message}`,
    notifications: (value) => `通知 ${value}`,
    emailNotSet: 'メール未設定',
    notificationsOff: 'オフ',
    subscriptionManual: 'サブスクリプション手動管理',
    subscriptionHint:
      '無料案内1つ、有料は宿あたり月9,900ウォンの仮説。自動決済はありません。',
    propertyLimit: '宿の上限',
    expiresAt: '有効期限',
    saveSubscription: 'サブスクリプション変更を保存',
    propertiesTitle: (count) => `宿 ${count}件`,
    noProperties: '登録した宿がありません。',
    published: '公開済み',
    unpublished: '未公開',
    inactive: '無効',
    unprocessed: (count) => `未処理リクエスト ${count}件`,
    reasonPlaceholder: '修正理由（必須、監査ログに記録）',
    reasonTooShort: '修正理由を2文字以上入力してください。',
    reasonTooLong: '修正理由は500文字以下で入力してください。',
    subscriptionInvalid: 'サブスクリプション状態が正しくありません。',
    propertyLimitInvalid: '宿の上限が正しくありません。',
    propertyMasterView: (name) => `${name}（マスター照会）`,
    editPropertyTitle: '宿を修正（理由必須）',
    propertyNamePlaceholder: '宿名',
    publish: '公開',
    active: '有効',
    contactGuidePlaceholder: '連絡案内',
    savePropertyEdit: '宿の修正を保存',
    propertySaved: '宿を修正しました。監査ログに記録されました。',
    propertySaveFailed: (message) => `宿を修正できませんでした: ${message}`,
    contentsTitle: (count) => `案内 ${count}件`,
    publicSetting: '公開設定',
    hidden: '非表示',
    reviewed: '検収完了',
    notReviewed: '未検収',
    saveContentEdit: '案内の修正を保存',
    cancel: 'キャンセル',
    edit: '編集',
    contentSaved: '案内を修正しました。内容が変わると再検収が必要です。',
    contentSaveFailed: (message) => `案内を修正できませんでした: ${message}`,
    recentRequestsTitle: (count) => `最近のリクエスト ${count}件`,
    noRequests: 'リクエストがありません。',
    status: { received: '受付', in_progress: '処理中', completed: '完了' },
    propertyTypes: {
      원룸: 'ワンルーム',
      오피스텔: 'オフィステル',
      투룸: '2部屋',
      레지던스: 'レジデンス',
    },
    requestTypes: {
      생활용품: '生活用品',
      청결: '清潔',
      시설: '設備',
      기타: 'その他',
    },
    categories: {
      와이파이: 'Wi-Fi',
      냉난방: '冷暖房',
      온수: 'お湯',
      세탁: '洗濯',
      주방: 'キッチン',
      분리수거: '分別回収',
      주차: '駐車場',
      택배: '宅配',
      '생활 규칙': '生活ルール',
      '긴급 연락': '緊急連絡先',
      '퇴실 안내': 'チェックアウト案内',
      가전: '家電',
      기타: 'その他',
    },
  },
  zh: {
    title: '主管理员管理',
    mfaRequired:
      '这是主管理员账号，但 MFA（两步验证）尚未完成，无法打开主管理员页面。请在下方验证器应用注册中注册 TOTP 后重新登录。服务器也会阻止未满足 MFA 的会话进行主管理员查询。',
    goMfa: '前往验证器应用注册',
    intro:
      '默认为只读。查看运营者和房源以及所有修改都会记录在审计日志中，修改时需要填写原因。',
    loadOperatorsFailed: (message) => `无法加载运营者列表：${message}`,
    loadOperatorFailed: (message) => `无法加载运营者详情：${message}`,
    loadPropertyFailed: (message) => `无法加载房源详情：${message}`,
    loadErrorLogsFailed: (message) => `无法加载错误日志：${message}`,
    loadAuditLogsFailed: (message) => `无法加载审计日志：${message}`,
    suspensionReasonRequired: (reasonError) =>
      `停用或解除停用需要填写原因。${reasonError} 请在下方详情的原因栏中输入。`,
    unsuspendedDone: '已解除运营者停用。已记录在审计日志中。',
    suspendedDone: '已停用运营者。公开指南和受理已停止，并已记录在审计日志中。',
    suspensionFailed: (message) => `无法更改停用状态：${message}`,
    searchPlaceholder: '搜索运营者邮箱、姓名或 ID',
    subscriptionAll: '全部订阅',
    search: '搜索',
    auditLog: '审计日志',
    errorLog: '错误日志',
    suspensionReason: '停用/解除原因',
    suspensionReasonPlaceholder: '运营者停用/解除原因（必填，记录在审计日志中）',
    noOperators: '没有运营者。',
    master: '主管理员',
    operator: '运营者',
    subscription: { TRIAL: '试用', ACTIVE: '付费', EXPIRED: '已过期' },
    propertiesBadge: (subscription, count, limit) =>
      `${subscription} · 房源 ${count}/${limit}`,
    joined: (date) => `注册 ${date}`,
    suspended: '已停用',
    unsuspend: '解除停用',
    suspendOperator: '停用运营者',
    errorLogsTitle: (count) => `错误日志（最近 ${count} 条）`,
    auditLogsTitle: (count) => `审计日志（最近 ${count} 条）`,
    noRecords: '暂无记录。',
    reasonLine: (reason) => `原因：${reason}`,
    targetLine: (targetType, targetId) => `对象 ${targetType} ${targetId}`,
    auditActions: {
      view_operator: '查看运营者',
      view_property: '查看房源',
      update_property: '修改房源',
      update_content: '修改指南',
      subscription_change: '更改订阅',
      notification_retry: '重新发送通知',
      operator_suspend: '停用运营者',
      operator_unsuspend: '解除运营者停用',
    },
    subscriptionSaved: '已更改订阅状态。已记录在审计日志中。',
    subscriptionSaveFailed: (message) => `无法更改订阅：${message}`,
    notifications: (value) => `通知 ${value}`,
    emailNotSet: '未设置邮箱',
    notificationsOff: '已关闭',
    subscriptionManual: '手动管理订阅',
    subscriptionHint: '假设：1 个免费指南，付费为每房源每月 9,900 韩元。无自动扣款。',
    propertyLimit: '房源上限',
    expiresAt: '到期日',
    saveSubscription: '保存订阅更改',
    propertiesTitle: (count) => `房源 ${count} 个`,
    noProperties: '尚未注册房源。',
    published: '已发布',
    unpublished: '未发布',
    inactive: '已停用',
    unprocessed: (count) => `未处理请求 ${count} 条`,
    reasonPlaceholder: '修改原因（必填，记录在审计日志中）',
    reasonTooShort: '请输入至少 2 个字符的修改原因。',
    reasonTooLong: '修改原因请控制在 500 个字符以内。',
    subscriptionInvalid: '订阅状态不正确。',
    propertyLimitInvalid: '房源上限不正确。',
    propertyMasterView: (name) => `${name}（主管理员查看）`,
    editPropertyTitle: '修改房源（必须填写原因）',
    propertyNamePlaceholder: '房源名称',
    publish: '发布',
    active: '启用',
    contactGuidePlaceholder: '联系说明',
    savePropertyEdit: '保存房源修改',
    propertySaved: '已修改房源。已记录在审计日志中。',
    propertySaveFailed: (message) => `无法修改房源：${message}`,
    contentsTitle: (count) => `指南 ${count} 个`,
    publicSetting: '公开设置',
    hidden: '隐藏',
    reviewed: '已审核',
    notReviewed: '未审核',
    saveContentEdit: '保存指南修改',
    cancel: '取消',
    edit: '编辑',
    contentSaved: '已修改指南。内容变更后需要重新审核。',
    contentSaveFailed: (message) => `无法修改指南：${message}`,
    recentRequestsTitle: (count) => `最近请求 ${count} 条`,
    noRequests: '没有请求。',
    status: { received: '已受理', in_progress: '处理中', completed: '已完成' },
    propertyTypes: {
      원룸: '单间',
      오피스텔: '商住公寓',
      투룸: '两居室',
      레지던스: '服务式公寓',
    },
    requestTypes: {
      생활용품: '生活用品',
      청결: '清洁',
      시설: '设施',
      기타: '其他',
    },
    categories: {
      와이파이: 'Wi-Fi',
      냉난방: '冷暖气',
      온수: '热水',
      세탁: '洗衣',
      주방: '厨房',
      분리수거: '垃圾分类',
      주차: '停车',
      택배: '快递',
      '생활 규칙': '生活规则',
      '긴급 연락': '紧急联系',
      '퇴실 안내': '退房说明',
      가전: '家电',
      기타: '其他',
    },
  },
}

/** lib 검증은 그대로 쓰고, 표시 문구만 locale에 맞춘다. */
function localizedReasonError(reason: string, labels: MasterLabels): string | null {
  if (!validateReason(reason)) return null
  return reason.trim().length < 2 ? labels.reasonTooShort : labels.reasonTooLong
}

function localizedSubscriptionError(
  input: { status: SubscriptionStatus; propertyLimit: number },
  labels: MasterLabels,
): string | null {
  if (!validateSubscription(input)) return null
  return ['TRIAL', 'ACTIVE', 'EXPIRED'].includes(input.status)
    ? labels.propertyLimitInvalid
    : labels.subscriptionInvalid
}

/**
 * 마스터 화면 M01~M03: 운영자 목록 → 아이디 클릭 → 운영자 상세 → 숙소 상세.
 * 읽기 전용이 기본이고, 수정은 사유 입력 후에만 서버 RPC로 가능하다.
 * 모든 열람·수정은 서버가 audit_logs에 기록한다.
 */
export default function MasterPanel({
  role,
  aal,
  demo,
}: {
  role: Role | null
  aal: string | null
  demo: boolean
}) {
  const access = demo ? 'not_master' : masterAccess(role, aal)
  const [operators, setOperators] = useState<OperatorSummary[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | SubscriptionStatus>('')
  const [detail, setDetail] = useState<MasterOperatorDetail | null>(null)
  const [propertyDetail, setPropertyDetail] = useState<MasterPropertyDetail | null>(null)
  const [auditLogs, setAuditLogs] = useState<AuditLog[] | null>(null)
  const [errorLogs, setErrorLogs] = useState<ErrorLog[] | null>(null)
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')

  const reloadOperators = useCallback(async () => {
    if (access !== 'allowed') return
    setBusy(true)
    try {
      setOperators(await masterListOperators(search, statusFilter))
    } catch (e) {
      setMessage(labels.loadOperatorsFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }, [access, search, statusFilter, labels, locale])

  useEffect(() => {
    void reloadOperators()
    // 검색 입력마다 다시 부르지 않고 처음 열릴 때만 자동 조회한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access])

  if (access === 'not_master') return null

  if (access === 'mfa_required') {
    return (
      <section className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h2 className="font-bold">{labels.title}</h2>
        <p className="mt-1 text-sm text-amber-900">{labels.mfaRequired}</p>
        <a
          href="#mfa-settings"
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border bg-white px-4 py-2 font-semibold"
        >
          {labels.goMfa}
        </a>
      </section>
    )
  }

  async function openOperator(operatorId: string) {
    setBusy(true)
    setMessage('')
    setPropertyDetail(null)
    try {
      setDetail(await masterGetOperator(operatorId, reason.trim()))
    } catch (e) {
      setMessage(labels.loadOperatorFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  async function openProperty(propertyId: string) {
    setBusy(true)
    setMessage('')
    try {
      setPropertyDetail(await masterGetProperty(propertyId, reason.trim()))
    } catch (e) {
      setMessage(labels.loadPropertyFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  async function loadErrorLogs() {
    setBusy(true)
    setMessage('')
    try {
      setErrorLogs(await masterListErrorLogs(50))
    } catch (e) {
      setMessage(labels.loadErrorLogsFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  async function toggleSuspension(operator: OperatorSummary) {
    const reasonError = localizedReasonError(reason, labels)
    if (reasonError) {
      setMessage(labels.suspensionReasonRequired(reasonError))
      return
    }
    setBusy(true)
    setMessage('')
    try {
      await masterSetOperatorSuspension({
        operatorId: operator.id,
        suspended: !operator.suspendedAt,
        reason: reason.trim(),
      })
      setMessage(operator.suspendedAt ? labels.unsuspendedDone : labels.suspendedDone)
      await reloadOperators()
    } catch (e) {
      setMessage(labels.suspensionFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  async function loadAuditLogs() {
    setBusy(true)
    setMessage('')
    try {
      setAuditLogs(await masterListAuditLogs(100))
    } catch (e) {
      setMessage(labels.loadAuditLogsFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border-2 border-neutral-900 p-4">
      <h2 className="font-bold">{labels.title}</h2>
      <p className="mt-1 text-sm text-neutral-600">{labels.intro}</p>
      {message && <p className="mt-3 rounded-lg bg-neutral-100 p-3 text-sm">{message}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={labels.searchPlaceholder}
          className="min-w-0 flex-1 rounded-lg border p-2.5 text-sm"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | SubscriptionStatus)}
          className="rounded-lg border p-2.5 text-sm"
        >
          <option value="">{labels.subscriptionAll}</option>
          <option value="TRIAL">{labels.subscription.TRIAL}</option>
          <option value="ACTIVE">{labels.subscription.ACTIVE}</option>
          <option value="EXPIRED">{labels.subscription.EXPIRED}</option>
        </select>
        <button
          onClick={() => void reloadOperators()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {labels.search}
        </button>
        <button
          onClick={() => void loadAuditLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {labels.auditLog}
        </button>
        <button
          onClick={() => void loadErrorLogs()}
          disabled={busy}
          className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {labels.errorLog}
        </button>
      </div>
      <label className="mt-3 block text-sm">
        <span className="font-semibold">{labels.suspensionReason}</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={labels.suspensionReasonPlaceholder}
          className="mt-1 w-full rounded-lg border p-2.5 text-sm"
        />
      </label>

      <ul className="mt-4 space-y-2">
        {operators.length === 0 && !busy && (
          <li className="rounded-xl border border-dashed p-6 text-center text-sm text-neutral-600">
            {labels.noOperators}
          </li>
        )}
        {operators.map((operator) => (
          <li key={operator.id}>
            <button
              onClick={() => void openOperator(operator.id)}
              className="w-full rounded-xl border p-3 text-left"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-all">
                  {operator.email || operator.displayName || operator.id}
                </span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {operator.role === 'master' ? labels.master : labels.operator}
                </span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {labels.propertiesBadge(
                    labels.subscription[operator.subscriptionStatus],
                    operator.propertyCount,
                    operator.propertyLimit,
                  )}
                </span>
                <span className="text-xs text-neutral-500">
                  {labels.joined(formatDate(operator.createdAt, locale))}
                </span>
                {operator.suspendedAt && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                    {labels.suspended}
                  </span>
                )}
              </span>
            </button>
            {operator.role !== 'master' && (
              <button
                onClick={() => void toggleSuspension(operator)}
                disabled={busy}
                className="mt-1 min-h-11 rounded-lg border px-3 py-1.5 text-sm font-semibold text-red-700 disabled:opacity-50"
              >
                {operator.suspendedAt ? labels.unsuspend : labels.suspendOperator}
              </button>
            )}
          </li>
        ))}
      </ul>

      {detail && (
        <OperatorDetail
          detail={detail}
          reason={reason}
          onReasonChange={setReason}
          busy={busy}
          setBusy={setBusy}
          onMessage={setMessage}
          onOpenProperty={(id) => void openProperty(id)}
          onReload={() => void openOperator(detail.operator.id)}
        />
      )}

      {propertyDetail && (
        <PropertyDetail
          detail={propertyDetail}
          reason={reason}
          onReasonChange={setReason}
          busy={busy}
          setBusy={setBusy}
          onMessage={setMessage}
          onReload={() => void openProperty(propertyDetail.property.id)}
        />
      )}

      {errorLogs && (
        <div className="mt-6">
          <h3 className="font-bold">{labels.errorLogsTitle(errorLogs.length)}</h3>
          <ul className="mt-2 space-y-2">
            {errorLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{labels.noRecords}</li>
            )}
            {errorLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-red-50 p-3 text-sm">
                <span className="font-semibold">{log.eventType}</span>{' '}
                <span className="text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                <span className="mt-1 block break-words">{log.message}</span>
                <span className="mt-1 block break-all text-xs text-neutral-500">
                  {log.path}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {auditLogs && (
        <div className="mt-6">
          <h3 className="font-bold">{labels.auditLogsTitle(auditLogs.length)}</h3>
          <ul className="mt-2 space-y-2">
            {auditLogs.length === 0 && (
              <li className="text-sm text-neutral-600">{labels.noRecords}</li>
            )}
            {auditLogs.map((log) => (
              <li key={log.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
                <span className="font-semibold">
                  {labels.auditActions[log.action] ?? log.action}
                </span>{' '}
                <span className="text-neutral-500">
                  {formatDateTime(log.createdAt, locale)}
                </span>
                {log.reason && (
                  <span className="mt-1 block break-words">
                    {labels.reasonLine(log.reason)}
                  </span>
                )}
                <span className="mt-1 block break-all text-xs text-neutral-500">
                  {labels.targetLine(log.targetType, log.targetId)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function OperatorDetail({
  detail,
  reason,
  onReasonChange,
  busy,
  setBusy,
  onMessage,
  onOpenProperty,
  onReload,
}: {
  detail: MasterOperatorDetail
  reason: string
  onReasonChange: (value: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
  onMessage: (message: string) => void
  onOpenProperty: (propertyId: string) => void
  onReload: () => void
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [status, setStatus] = useState<SubscriptionStatus>(
    detail.subscription?.status ?? 'TRIAL',
  )
  const [propertyLimit, setPropertyLimit] = useState(
    detail.subscription?.propertyLimit ?? 1,
  )
  const [expiresAt, setExpiresAt] = useState(
    detail.subscription?.expiresAt?.slice(0, 10) ?? '',
  )

  async function saveSubscription() {
    const reasonError = localizedReasonError(reason, labels)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    const error = localizedSubscriptionError({ status, propertyLimit }, labels)
    if (error) {
      onMessage(error)
      return
    }
    setBusy(true)
    try {
      await masterUpdateSubscription({
        operatorId: detail.operator.id,
        status,
        propertyLimit,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
        reason: reason.trim(),
      })
      onMessage(labels.subscriptionSaved)
      onReload()
    } catch (e) {
      onMessage(labels.subscriptionSaveFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 rounded-xl border p-4">
      <h3 className="font-bold break-all">
        {detail.operator.email || detail.operator.displayName || detail.operator.id}
      </h3>
      <p className="mt-1 text-sm text-neutral-600">
        {detail.operator.role === 'master' ? labels.master : labels.operator} ·{' '}
        {labels.joined(formatDate(detail.operator.createdAt, locale))}
        {detail.settings &&
          ` · ${labels.notifications(
            detail.settings.emailNotificationsEnabled
              ? detail.settings.notificationEmail || labels.emailNotSet
              : labels.notificationsOff,
          )}`}
      </p>

      <div className="mt-4 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">{labels.subscriptionManual}</h4>
        <p className="mt-1 text-xs text-neutral-600">{labels.subscriptionHint}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            className="rounded-lg border p-2.5 text-sm"
          >
            <option value="TRIAL">{labels.subscription.TRIAL}</option>
            <option value="ACTIVE">{labels.subscription.ACTIVE}</option>
            <option value="EXPIRED">{labels.subscription.EXPIRED}</option>
          </select>
          <label className="flex items-center gap-1 text-sm">
            {labels.propertyLimit}
            <input
              type="number"
              min={0}
              value={propertyLimit}
              onChange={(e) => setPropertyLimit(Number(e.target.value))}
              className="w-20 rounded-lg border p-2.5"
            />
          </label>
          <label className="flex items-center gap-1 text-sm">
            {labels.expiresAt}
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="rounded-lg border p-2.5"
            />
          </label>
        </div>
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveSubscription()}
          disabled={busy}
          className="mt-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {labels.saveSubscription}
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">
        {labels.propertiesTitle(detail.properties.length)}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.properties.length === 0 && (
          <li className="text-sm text-neutral-600">{labels.noProperties}</li>
        )}
        {detail.properties.map((property) => (
          <li key={property.id}>
            <button
              onClick={() => onOpenProperty(property.id)}
              className="w-full rounded-xl border p-3 text-left"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold break-words">{property.name}</span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                  {labels.propertyTypes[property.type] ?? property.type} ·{' '}
                  {property.published ? labels.published : labels.unpublished}
                  {property.isActive ? '' : ` · ${labels.inactive}`}
                </span>
                {property.unprocessedRequests > 0 && (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                    {labels.unprocessed(property.unprocessedRequests)}
                  </span>
                )}
              </span>
              <span className="mt-1 block text-sm break-all text-neutral-600">
                /g/{property.publicSlug}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReasonInput({
  reason,
  onReasonChange,
}: {
  reason: string
  onReasonChange: (value: string) => void
}) {
  const { locale } = useI18n()
  return (
    <input
      value={reason}
      onChange={(e) => onReasonChange(e.target.value)}
      placeholder={LABELS[locale].reasonPlaceholder}
      maxLength={500}
      className="mt-2 w-full rounded-lg border p-2.5 text-sm"
    />
  )
}

function PropertyDetail({
  detail,
  reason,
  onReasonChange,
  busy,
  setBusy,
  onMessage,
  onReload,
}: {
  detail: MasterPropertyDetail
  reason: string
  onReasonChange: (value: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
  onMessage: (message: string) => void
  onReload: () => void
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const property = detail.property
  const [name, setName] = useState(property.name)
  const [type, setType] = useState<PropertyType>(property.type)
  const [contactGuide, setContactGuide] = useState(property.contactGuide)
  const [published, setPublished] = useState(property.published)
  const [isActive, setIsActive] = useState(property.isActive)
  const [editingContentId, setEditingContentId] = useState<string | null>(null)
  const [contentTitle, setContentTitle] = useState('')
  const [contentBody, setContentBody] = useState('')
  const [contentVisibility, setContentVisibility] = useState<'public' | 'private'>(
    'private',
  )

  async function saveProperty() {
    const reasonError = localizedReasonError(reason, labels)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    setBusy(true)
    try {
      await masterUpdateProperty({
        propertyId: property.id,
        name,
        type,
        contactGuide,
        coverImageUrl: property.coverImageUrl,
        published,
        isActive,
        reason: reason.trim(),
      })
      onMessage(labels.propertySaved)
      onReload()
    } catch (e) {
      onMessage(labels.propertySaveFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  async function saveContent() {
    if (!editingContentId) return
    const reasonError = localizedReasonError(reason, labels)
    if (reasonError) {
      onMessage(reasonError)
      return
    }
    setBusy(true)
    try {
      await masterUpdateContent({
        contentId: editingContentId,
        title: contentTitle,
        body: contentBody,
        visibility: contentVisibility,
        reason: reason.trim(),
      })
      onMessage(labels.contentSaved)
      setEditingContentId(null)
      onReload()
    } catch (e) {
      onMessage(labels.contentSaveFailed(errorMessage(e, locale)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 rounded-xl border p-4">
      <h3 className="font-bold break-words">
        {labels.propertyMasterView(property.name)}
      </h3>
      <p className="mt-1 text-sm break-all text-neutral-600">/g/{property.publicSlug}</p>

      <div className="mt-4 space-y-2 rounded-xl bg-neutral-50 p-3">
        <h4 className="text-sm font-bold">{labels.editPropertyTitle}</h4>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder={labels.propertyNamePlaceholder}
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as PropertyType)}
            className="rounded-lg border p-2.5 text-sm"
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {labels.propertyTypes[t]}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            {labels.publish}
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            {labels.active}
          </label>
        </div>
        <input
          value={contactGuide}
          onChange={(e) => setContactGuide(e.target.value)}
          className="w-full rounded-lg border p-2.5 text-sm"
          placeholder={labels.contactGuidePlaceholder}
        />
        <ReasonInput reason={reason} onReasonChange={onReasonChange} />
        <button
          onClick={() => void saveProperty()}
          disabled={busy}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {labels.savePropertyEdit}
        </button>
      </div>

      <h4 className="mt-4 text-sm font-bold">
        {labels.contentsTitle(detail.contents.length)}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.contents.map((item) => (
          <li key={item.id} className="rounded-xl border p-3">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-neutral-500">
                {labels.categories[item.category] ?? item.category}
              </span>
              <span className="font-semibold break-words">{item.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">
                {item.visibility === 'public' ? labels.publicSetting : labels.hidden} ·{' '}
                {item.reviewedAt ? labels.reviewed : labels.notReviewed}
              </span>
            </span>
            <p className="mt-1 line-clamp-2 text-sm break-words text-neutral-600">
              {item.body}
            </p>
            {editingContentId === item.id ? (
              <div className="mt-2 space-y-2">
                <input
                  value={contentTitle}
                  onChange={(e) => setContentTitle(e.target.value)}
                  className="w-full rounded-lg border p-2.5 text-sm"
                />
                <textarea
                  value={contentBody}
                  onChange={(e) => setContentBody(e.target.value)}
                  rows={3}
                  className="w-full rounded-lg border p-2.5 text-sm"
                />
                <select
                  value={contentVisibility}
                  onChange={(e) =>
                    setContentVisibility(e.target.value as 'public' | 'private')
                  }
                  className="rounded-lg border p-2.5 text-sm"
                >
                  <option value="private">{labels.hidden}</option>
                  <option value="public">{labels.publicSetting}</option>
                </select>
                <ReasonInput reason={reason} onReasonChange={onReasonChange} />
                <div className="flex gap-2">
                  <button
                    onClick={() => void saveContent()}
                    disabled={busy}
                    className="rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {labels.saveContentEdit}
                  </button>
                  <button
                    onClick={() => setEditingContentId(null)}
                    className="rounded-lg border px-3 py-1.5 text-sm"
                  >
                    {labels.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => {
                  setEditingContentId(item.id)
                  setContentTitle(item.title)
                  setContentBody(item.body)
                  setContentVisibility(item.visibility)
                }}
                className="mt-2 rounded-lg border px-3 py-1.5 text-sm"
              >
                {labels.edit}
              </button>
            )}
          </li>
        ))}
      </ul>

      <h4 className="mt-4 text-sm font-bold">
        {labels.recentRequestsTitle(detail.requests.length)}
      </h4>
      <ul className="mt-2 space-y-2">
        {detail.requests.length === 0 && (
          <li className="text-sm text-neutral-600">{labels.noRequests}</li>
        )}
        {detail.requests.map((request) => (
          <li key={request.id} className="rounded-lg bg-neutral-50 p-3 text-sm">
            <span className="font-semibold">
              {labels.status[request.status]} ·{' '}
              {labels.requestTypes[request.type] ?? request.type}
            </span>{' '}
            <span className="text-neutral-500">
              {formatDateTime(request.createdAt, locale)}
            </span>
            <span className="mt-1 block break-words">{request.body}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
