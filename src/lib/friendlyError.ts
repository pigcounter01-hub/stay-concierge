import { getMessages, type Locale } from './i18nCore'

type ErrorKind =
  | 'unknown'
  | 'network'
  | 'invalidCredentials'
  | 'emailNotConfirmed'
  | 'alreadyRegistered'
  | 'weakPassword'
  | 'rateLimit'
  | 'sessionExpired'
  | 'permission'
  | 'duplicate'
  | 'tooLarge'
  | 'invalidFileType'
  | 'storageNotFound'
  | 'generic'

const MESSAGES: Record<Locale, Record<ErrorKind, string>> = {
  ko: {
    unknown: '알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
    network: '인터넷 연결이 불안정해요. 연결을 확인하고 다시 시도해 주세요.',
    invalidCredentials: '이메일이나 비밀번호가 맞지 않아요.',
    emailNotConfirmed: '이메일 인증이 아직 안 됐어요. 받은 메일의 인증 링크를 눌러 주세요.',
    alreadyRegistered: '이미 가입한 이메일이에요. 로그인해 주세요.',
    weakPassword: '비밀번호가 조건에 맞지 않아요. 더 길고 복잡하게 정해 주세요.',
    rateLimit: '요청이 너무 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요.',
    sessionExpired: '로그인이 만료됐어요. 다시 로그인해 주세요.',
    permission: '이 작업을 할 권한이 없어요. 로그인 상태와 숙소 소유권을 확인해 주세요.',
    duplicate: '이미 같은 내용이 등록돼 있어요.',
    tooLarge: '파일이 너무 커요. 더 작은 파일로 다시 시도해 주세요.',
    invalidFileType: '지원하지 않는 파일 형식이에요.',
    storageNotFound: '파일 저장소를 찾지 못했어요. 잠시 후 다시 시도해 주세요.',
    generic: '처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
  },
  en: {
    unknown: 'An unknown error occurred. Please try again shortly.',
    network: 'Your internet connection is unstable. Check it and try again.',
    invalidCredentials: 'The email or password does not match.',
    emailNotConfirmed: 'Your email is not verified yet. Please tap the verification link in your inbox.',
    alreadyRegistered: 'This email is already registered. Please sign in.',
    weakPassword: 'The password does not meet the requirements. Make it longer and more complex.',
    rateLimit: 'Too many requests, so this is temporarily blocked. Please try again shortly.',
    sessionExpired: 'Your session has expired. Please sign in again.',
    permission: 'You do not have permission for this action. Check your sign-in and property ownership.',
    duplicate: 'The same content is already registered.',
    tooLarge: 'The file is too large. Please try a smaller file.',
    invalidFileType: 'This file format is not supported.',
    storageNotFound: 'Could not find the file storage. Please try again shortly.',
    generic: 'Something went wrong. Please try again shortly.',
  },
  ja: {
    unknown: '不明なエラーが発生しました。しばらくしてからもう一度お試しください。',
    network: 'インターネット接続が不安定です。接続を確認してもう一度お試しください。',
    invalidCredentials: 'メールアドレスまたはパスワードが一致しません。',
    emailNotConfirmed: 'メール認証がまだ完了していません。受信メールの認証リンクを押してください。',
    alreadyRegistered: 'すでに登録済みのメールアドレスです。ログインしてください。',
    weakPassword: 'パスワードが条件を満たしていません。より長く複雑に設定してください。',
    rateLimit: 'リクエストが多すぎるため一時的にブロックされています。しばらくしてからお試しください。',
    sessionExpired: 'ログインの有効期限が切れました。もう一度ログインしてください。',
    permission: 'この操作を行う権限がありません。ログイン状態と宿の所有権をご確認ください。',
    duplicate: '同じ内容がすでに登録されています。',
    tooLarge: 'ファイルが大きすぎます。より小さいファイルでお試しください。',
    invalidFileType: '対応していないファイル形式です。',
    storageNotFound: 'ファイルストレージが見つかりませんでした。しばらくしてからお試しください。',
    generic: '処理中に問題が発生しました。しばらくしてからもう一度お試しください。',
  },
  zh: {
    unknown: '发生未知错误。请稍后再试。',
    network: '网络连接不稳定。请检查连接后重试。',
    invalidCredentials: '邮箱或密码不匹配。',
    emailNotConfirmed: '邮箱尚未验证。请点击收件箱中的验证链接。',
    alreadyRegistered: '该邮箱已注册。请登录。',
    weakPassword: '密码不符合要求。请设置更长、更复杂的密码。',
    rateLimit: '请求过多，已暂时限制。请稍后再试。',
    sessionExpired: '登录已过期。请重新登录。',
    permission: '您没有执行此操作的权限。请检查登录状态和房源所有权。',
    duplicate: '相同内容已注册。',
    tooLarge: '文件太大。请使用较小的文件重试。',
    invalidFileType: '不支持此文件格式。',
    storageNotFound: '未找到文件存储。请稍后再试。',
    generic: '处理过程中出现问题。请稍后再试。',
  },
}

/** 서버·브라우저 영어 오류를 쉬운 문구로 바꾼다. */
export function friendlyErrorMessage(error: unknown, locale: Locale = 'ko'): string {
  const messages = MESSAGES[locale]
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : ''
  // Supabase Auth 오류는 message가 비거나 달라져도 code에 사유가 남는다.
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : ''
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return messages.rateLimit
  }
  const text = raw.trim()
  if (!text) return messages.unknown
  // 이미 locale로 번역된 중앙 사전 문구(mfa.ts 등)는 그대로 보여준다.
  if (Object.values(getMessages(locale)).includes(text)) return text
  const lower = text.toLowerCase()
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed')
  ) {
    return messages.network
  }
  if (lower.includes('invalid login credentials')) return messages.invalidCredentials
  if (lower.includes('email not confirmed')) return messages.emailNotConfirmed
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return messages.alreadyRegistered
  }
  if (lower.includes('password should be') || lower.includes('weak password')) {
    return messages.weakPassword
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('over_email_send_rate_limit')
  ) {
    return messages.rateLimit
  }
  if (lower.includes('jwt expired') || lower.includes('token is expired') || lower.includes('invalid jwt')) {
    return messages.sessionExpired
  }
  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized')
  ) {
    return messages.permission
  }
  if (lower.includes('duplicate key') || lower.includes('unique constraint')) {
    return messages.duplicate
  }
  if (lower.includes('payload too large') || lower.includes('exceeded the maximum allowed size')) {
    return messages.tooLarge
  }
  if (lower.includes('mime type') || lower.includes('invalid file type')) {
    return messages.invalidFileType
  }
  if (lower.includes('bucket not found') || lower.includes('object not found')) {
    return messages.storageNotFound
  }
  // api.ts 등 내부 한국어 오류를 종류별로 바꾼다.
  if (text.includes('JPEG, PNG, WebP')) return messages.invalidFileType
  if (text.includes('Supabase가 연결되지')) return messages.generic
  if (text.includes('데모 모드에서는')) return messages.generic
  // 이미 한국어 안내면 한국어 화면에서만 그대로, 그 외에는 일반 안내로 바꾼다.
  if (locale === 'ko' && /[가-힣]/.test(text)) return text
  return messages.generic
}
