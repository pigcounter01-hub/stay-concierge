import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Locale = 'ko' | 'en' | 'ja' | 'zh'
export const LOCALE_STORAGE_KEY = 'stay-concierge-locale'

export function detectLocale(
  stored: string | null,
  navigatorLanguage: string | undefined,
): Locale {
  if (stored === 'ko' || stored === 'en' || stored === 'ja' || stored === 'zh') {
    return stored
  }
  const lang = navigatorLanguage?.toLowerCase() ?? ''
  if (lang.startsWith('ko')) return 'ko'
  if (lang.startsWith('ja')) return 'ja'
  if (lang.startsWith('zh')) return 'zh'
  return 'en'
}

const ko = {
  language: '언어',
  loadingGuide: '안내를 불러오는 중…',
  guideLoadFailed: '안내를 불러오지 못했어요',
  networkRetry: '네트워크를 확인하고 다시 시도해 주세요. 급한 일은 예약 플랫폼 메시지로 운영자에게 연락해 주세요.',
  retry: '다시 시도',
  guideUnavailable: '안내가 종료됐거나 아직 발행되지 않았어요',
  contactOperator: '숙소 운영자에게 예약 플랫폼 메시지로 문의해 주세요.',
  backToGuide: '안내로 돌아가기',
  product: '제품',
  referenceLink: '참고 링크 열기',
  watchVideo: '안내 동영상',
  resolvedQuestion: '이 안내로 해결됐나요?',
  resolvedThanks: '다행이에요. 응답해 주셔서 감사합니다.',
  resolved: '해결됐어요',
  unresolvedRequest: '해결 안 됐어요 · 도움 요청',
  emergency: '화재·가스 냄새·누수 등 긴급 상황에서는 안전한 곳으로 이동한 뒤 119와 운영자에게 연락하세요.',
  contentUnavailable: '이 안내는 공개되지 않았거나 삭제됐어요.',
  livingGuide: '생활 안내',
  frequentGuides: '자주 찾는 안내',
  helpRequest: '도움 요청',
  requestOperator: '운영자에게 요청하기',
  requestHint: '사진 첨부 가능, 접수 후 확인 링크를 드려요.',
  allGuides: '전체 안내',
  noGuides: '아직 공개된 안내가 없어요.',
  checkout: '퇴실',
  checkoutAction: '퇴실 체크·신고하기',
  checkoutHint: '체크리스트를 확인하고 퇴실을 알려 주세요.',
  feedback: '만족도',
  feedbackAction: '만족도 남기기',
  feedbackHint: '익명으로 남길 수 있어요.',
  requestTitle: '도움 요청',
  requestIntro: '회원가입 없이 접수할 수 있어요. 접수 후 비공개 확인 링크를 드립니다.',
  requestPlaceholder: '무엇이 불편한지 적어 주세요 (최대 1000자)',
  submitting: '접수 중…',
  submitRequest: '요청 접수하기',
  requestDone: '요청이 접수됐어요',
  myRequest: '내 요청',
  checkoutTitle: '퇴실 체크',
  feedbackTitle: '만족도',
  submit: '제출하기',
  thanks: '감사합니다',
  wifi: '와이파이',
  wifiName: '네트워크 이름',
  wifiPassword: '비밀번호',
  copy: '복사',
  copied: '복사했어요',
  scanWifiQr: '카메라로 QR을 찍으면 바로 연결돼요.',
  nearbyPlaces: '주변 장소',
  allCategories: '전체',
  guideSearch: '안내 검색',
  guideSearchPlaceholder: '궁금한 것을 적어 보세요 (예: 세탁기, 온수)',
  guideSearchNoResult: '관련 안내를 찾지 못했어요.',
  services: '부가서비스',
  servicesAction: '부가서비스 신청하기',
  servicesHint: '얼리 체크인·레이트 체크아웃 등 숙소 서비스를 신청해요.',
} as const

export type MessageKey = keyof typeof ko

const en: Record<MessageKey, string> = {
  language: 'Language',
  loadingGuide: 'Loading the guide…',
  guideLoadFailed: 'Could not load the guide',
  networkRetry: 'Check your connection and try again. For urgent matters, contact the host through your booking platform.',
  retry: 'Try again',
  guideUnavailable: 'This guide has ended or has not been published yet',
  contactOperator: 'Please contact the host through your booking platform.',
  backToGuide: 'Back to guide',
  product: 'Product',
  referenceLink: 'Open reference link',
  watchVideo: 'Guide video',
  resolvedQuestion: 'Did this guide solve your problem?',
  resolvedThanks: 'Glad to hear it. Thank you for your response.',
  resolved: 'Yes, solved',
  unresolvedRequest: 'Not solved · Ask for help',
  emergency: 'In an emergency such as fire, gas smell, or flooding, move to a safe place and call 119 and the host.',
  contentUnavailable: 'This guide is not published or has been removed.',
  livingGuide: 'living guide',
  frequentGuides: 'Frequently used guides',
  helpRequest: 'Help request',
  requestOperator: 'Ask the host for help',
  requestHint: 'You can attach photos. You will receive a private status link.',
  allGuides: 'All guides',
  noGuides: 'No guides have been published yet.',
  checkout: 'Checkout',
  checkoutAction: 'Checkout checklist and report',
  checkoutHint: 'Review the checklist and let the host know you have checked out.',
  feedback: 'Feedback',
  feedbackAction: 'Leave feedback',
  feedbackHint: 'You can respond anonymously.',
  requestTitle: 'Help request',
  requestIntro: 'No sign-up is required. You will receive a private status link after submitting.',
  requestPlaceholder: 'Describe the problem (up to 1,000 characters)',
  submitting: 'Submitting…',
  submitRequest: 'Submit request',
  requestDone: 'Your request has been received',
  myRequest: 'My request',
  checkoutTitle: 'Checkout checklist',
  feedbackTitle: 'Feedback',
  submit: 'Submit',
  thanks: 'Thank you',
  wifi: 'Wi-Fi',
  wifiName: 'Network name',
  wifiPassword: 'Password',
  copy: 'Copy',
  copied: 'Copied',
  scanWifiQr: 'Scan the QR code with your camera to connect.',
  nearbyPlaces: 'Nearby places',
  allCategories: 'All',
  guideSearch: 'Search the guide',
  guideSearchPlaceholder: 'What do you need? (e.g. washing machine, hot water)',
  guideSearchNoResult: 'No matching guide found.',
  services: 'Extra services',
  servicesAction: 'Request an extra service',
  servicesHint: 'Early check-in, late checkout, and other stay services.',
}


const ja: Record<MessageKey, string> = {
  language: '言語',
  loadingGuide: '案内を読み込んでいます…',
  guideLoadFailed: '案内を読み込めませんでした',
  networkRetry: '接続を確認してもう一度お試しください。急ぎの場合は予約プラットフォームのメッセージでホストにご連絡ください。',
  retry: 'もう一度試す',
  guideUnavailable: 'この案内は終了したか、まだ公開されていません',
  contactOperator: '予約プラットフォームのメッセージでホストにお問い合わせください。',
  backToGuide: '案内に戻る',
  product: '製品',
  referenceLink: '参考リンクを開く',
  watchVideo: '案内動画',
  resolvedQuestion: 'この案内で解決しましたか？',
  resolvedThanks: 'よかったです。ご回答ありがとうございます。',
  resolved: '解決しました',
  unresolvedRequest: '解決していない · ヘルプを依頼',
  emergency: '火災・ガス臭・漏水などの緊急時は、安全な場所へ移動して119とホストに連絡してください。',
  contentUnavailable: 'この案内は公開されていないか削除されています。',
  livingGuide: '生活案内',
  frequentGuides: 'よく使う案内',
  helpRequest: 'ヘルプリクエスト',
  requestOperator: 'ホストに依頼する',
  requestHint: '写真を添付できます。受付後に確認リンクをお渡しします。',
  allGuides: 'すべての案内',
  noGuides: 'まだ公開された案内がありません。',
  checkout: 'チェックアウト',
  checkoutAction: 'チェックアウト確認・報告',
  checkoutHint: 'チェックリストを確認してチェックアウトをお知らせください。',
  feedback: '満足度',
  feedbackAction: '満足度を残す',
  feedbackHint: '匿名で残せます。',
  requestTitle: 'ヘルプリクエスト',
  requestIntro: '会員登録なしで受け付けます。受付後に非公開の確認リンクをお渡しします。',
  requestPlaceholder: '困っていることを書いてください（最大1000文字）',
  submitting: '受付中…',
  submitRequest: 'リクエストを送る',
  requestDone: 'リクエストを受け付けました',
  myRequest: 'マイリクエスト',
  checkoutTitle: 'チェックアウト確認',
  feedbackTitle: '満足度',
  submit: '送信する',
  thanks: 'ありがとうございます',
  wifi: 'Wi-Fi',
  wifiName: 'ネットワーク名',
  wifiPassword: 'パスワード',
  copy: 'コピー',
  copied: 'コピーしました',
  scanWifiQr: 'カメラでQRコードを読み取るとすぐ接続できます。',
  nearbyPlaces: '周辺スポット',
  allCategories: 'すべて',
  guideSearch: '案内を検索',
  guideSearchPlaceholder: '知りたいことを入力してください（例：洗濯機、お湯）',
  guideSearchNoResult: '関連する案内が見つかりませんでした。',
  services: '追加サービス',
  servicesAction: '追加サービスを申し込む',
  servicesHint: 'アーリーチェックイン・レイトチェックアウトなどのサービスを申し込めます。',
}

const zh: Record<MessageKey, string> = {
  language: '语言',
  loadingGuide: '正在加载指南…',
  guideLoadFailed: '无法加载指南',
  networkRetry: '请检查网络后重试。如有紧急情况，请通过预订平台消息联系房东。',
  retry: '重试',
  guideUnavailable: '该指南已结束或尚未发布',
  contactOperator: '请通过预订平台消息联系房东。',
  backToGuide: '返回指南',
  product: '产品',
  referenceLink: '打开参考链接',
  watchVideo: '指南视频',
  resolvedQuestion: '这个指南解决了您的问题吗？',
  resolvedThanks: '太好了，感谢您的回复。',
  resolved: '已解决',
  unresolvedRequest: '未解决 · 请求帮助',
  emergency: '发生火灾、燃气味、漏水等紧急情况时，请先移至安全地点，再拨打119并联系房东。',
  contentUnavailable: '该指南未公开或已被删除。',
  livingGuide: '生活指南',
  frequentGuides: '常用指南',
  helpRequest: '帮助请求',
  requestOperator: '向房东请求帮助',
  requestHint: '可附照片。受理后会给您一个私密确认链接。',
  allGuides: '全部指南',
  noGuides: '尚未发布任何指南。',
  checkout: '退房',
  checkoutAction: '退房检查·报告',
  checkoutHint: '请确认清单并告知退房。',
  feedback: '满意度',
  feedbackAction: '留下满意度',
  feedbackHint: '可以匿名留下。',
  requestTitle: '帮助请求',
  requestIntro: '无需注册即可受理。受理后会给您一个私密确认链接。',
  requestPlaceholder: '请写下您的问题（最多1000字）',
  submitting: '受理中…',
  submitRequest: '提交请求',
  requestDone: '请求已受理',
  myRequest: '我的请求',
  checkoutTitle: '退房检查',
  feedbackTitle: '满意度',
  submit: '提交',
  thanks: '谢谢',
  wifi: 'Wi-Fi',
  wifiName: '网络名称',
  wifiPassword: '密码',
  copy: '复制',
  copied: '已复制',
  scanWifiQr: '用相机扫描二维码即可连接。',
  nearbyPlaces: '周边地点',
  allCategories: '全部',
  guideSearch: '搜索指南',
  guideSearchPlaceholder: '请输入您想了解的内容（例如：洗衣机、热水）',
  guideSearchNoResult: '未找到相关指南。',
  services: '附加服务',
  servicesAction: '申请附加服务',
  servicesHint: '可申请提前入住、延迟退房等住宿服务。',
}

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { ko, en, ja, zh }

interface I18nValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: MessageKey) => string
}

const I18nContext = createContext<I18nValue>({
  locale: 'ko',
  setLocale: () => undefined,
  t: (key) => ko[key],
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectLocale(
      typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY),
      typeof navigator === 'undefined' ? undefined : navigator.language,
    ),
  )
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale: (next) => {
        localStorage.setItem(LOCALE_STORAGE_KEY, next)
        setLocaleState(next)
      },
      t: (key) => MESSAGES[locale][key],
    }),
    [locale],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n()
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="sr-only">{t('language')}</span>
      <select
        aria-label={t('language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        className="min-h-11 rounded-lg border bg-white px-2 py-2"
      >
        <option value="ko">한국어</option>
        <option value="en">English</option>
        <option value="ja">日本語</option>
        <option value="zh">中文</option>
      </select>
    </label>
  )
}
