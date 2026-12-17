import { useEffect, useState, type FormEvent } from 'react'
import {
  enrollTotp,
  groupSecret,
  listFactors,
  needsMfaStepUp,
  reauthenticateWithPassword,
  unenroll,
  validateTotpCode,
  verifyTotp,
  verifiedTotpFactors,
  type MfaFactor,
  type TotpEnrollment,
} from '../lib/mfa'
import { formatDate } from '../lib/format'
import { useI18n, type Locale } from '../lib/i18n'
import { supabase } from '../lib/supabase'
import PasswordInput from './PasswordInput'

interface MfaLabels {
  unknownError: string
  title: string
  demoNotice: string
  register: string
  intro: string
  loadingStatus: string
  loadFailed: (message: string) => string
  reload: string
  authenticatorApp: string
  inUse: string
  registeredOn: (date: string) => string
  unenroll: string
  unverifiedNotice: string
  cleanupUnverified: string
  processing: string
  addAnother: string
  cancelledEnroll: string
  cancelEnrollPartial: string
  enrollDone: string
  copyFailed: string
  cleanedUnverified: string
  unenrollCancelled: string
  unenrolled: string
  enterEmailForVerify: string
  passwordVerifiedEnterCode: string
  scanStep: string
  qrAlt: string
  manualSecret: string
  copied: string
  copy: string
  secretWarning: string
  enterCodeStep: string
  codePlaceholder: string
  verifying: string
  activate: string
  cancel: string
  unenrollWarning: string
  emailPlaceholder: string
  currentPasswordPlaceholder: string
  confirmPasswordUnenroll: string
  finalCodePrompt: string
  selectAppAria: string
  codeAria: string
  unenrolling: string
  confirmCodeUnenroll: string
  codeRequired: string
  codeInvalid: string
}

const LABELS: Record<Locale, MfaLabels> = {
  ko: {
    unknownError: '알 수 없는 오류가 발생했어요.',
    title: '인증 앱 (2단계 인증)',
    demoNotice:
      '데모 모드에서는 인증 앱을 등록할 수 없어요. 실제 계정으로 로그인하면 Google Authenticator 같은 인증 앱으로 2단계 인증을 켤 수 있습니다.',
    register: '인증 앱 등록',
    intro:
      'Google Authenticator 같은 인증 앱을 등록하면, 로그인할 때 비밀번호 뒤에 6자리 코드를 한 번 더 확인합니다. 마스터 계정은 등록을 권장해요.',
    loadingStatus: '등록 상태를 불러오는 중…',
    loadFailed: (message) => `등록 상태를 불러오지 못했어요: ${message}`,
    reload: '다시 불러오기',
    authenticatorApp: '인증 앱',
    inUse: '사용 중',
    registeredOn: (date) => `${date} 등록`,
    unenroll: '등록 해제',
    unverifiedNotice:
      '등록을 마치지 않은 인증 앱이 있어요. 다시 등록하거나 정리해 주세요.',
    cleanupUnverified: '미완료 등록 정리',
    processing: '처리 중…',
    addAnother: '인증 앱 추가 등록',
    cancelledEnroll: '인증 앱 등록을 취소했어요.',
    cancelEnrollPartial:
      '등록을 취소했지만 미완료 등록이 서버에 남았을 수 있어요. 목록에서 정리해 주세요.',
    enrollDone:
      '인증 앱 등록이 완료됐어요. 다음 로그인부터 비밀번호 뒤에 인증 앱 코드를 입력해야 합니다.',
    copyFailed: '복사하지 못했어요. 비밀키를 직접 입력해 주세요.',
    cleanedUnverified: '미완료 등록을 정리했어요.',
    unenrollCancelled: '해제를 취소했어요.',
    unenrolled: '인증 앱 등록을 해제했어요.',
    enterEmailForVerify: '본인 확인을 위해 계정 이메일을 입력해 주세요.',
    passwordVerifiedEnterCode:
      '비밀번호가 확인됐어요. 마지막으로 인증 앱 코드를 입력해 주세요.',
    scanStep:
      '1. 인증 앱으로 아래 QR을 스캔하세요. 스캔이 어려우면 비밀키를 직접 입력해도 됩니다.',
    qrAlt: '인증 앱 등록용 QR 코드',
    manualSecret: '수동 입력용 비밀키',
    copied: '복사됐어요',
    copy: '복사',
    secretWarning: '비밀키는 이 화면에서만 볼 수 있고, 다른 사람과 공유하면 안 돼요.',
    enterCodeStep: '2. 인증 앱에 표시된 6자리 코드를 입력해 활성화하세요.',
    codePlaceholder: '6자리 코드',
    verifying: '확인 중…',
    activate: '활성화',
    cancel: '취소',
    unenrollWarning:
      '인증 앱 등록을 해제하면 로그인할 때 코드 확인을 하지 않게 돼요. 본인 확인을 위해 현재 비밀번호를 입력해 주세요.',
    emailPlaceholder: '계정 이메일',
    currentPasswordPlaceholder: '현재 비밀번호',
    confirmPasswordUnenroll: '비밀번호 확인하고 해제',
    finalCodePrompt: '마지막으로 인증 앱의 6자리 코드를 입력하면 등록이 해제돼요.',
    selectAppAria: '코드를 확인할 인증 앱 선택',
    codeAria: '인증 앱 6자리 코드',
    unenrolling: '해제 중…',
    confirmCodeUnenroll: '코드 확인하고 해제',
    codeRequired: '인증 앱에 표시된 6자리 코드를 입력해 주세요.',
    codeInvalid: '코드는 숫자 6자리예요. 인증 앱의 현재 코드를 다시 확인해 주세요.',
  },
  en: {
    unknownError: 'An unknown error occurred.',
    title: 'Authenticator app (two-step verification)',
    demoNotice:
      'You cannot register an authenticator app in demo mode. Sign in with a real account to turn on two-step verification with an app such as Google Authenticator.',
    register: 'Register authenticator app',
    intro:
      'Register an authenticator app such as Google Authenticator, and signing in will also ask for a 6-digit code after your password. Registration is recommended for master accounts.',
    loadingStatus: 'Loading registration status…',
    loadFailed: (message) => `Could not load registration status: ${message}`,
    reload: 'Load again',
    authenticatorApp: 'Authenticator app',
    inUse: 'In use',
    registeredOn: (date) => `Registered ${date}`,
    unenroll: 'Remove registration',
    unverifiedNotice:
      'There is an authenticator app whose registration was not finished. Register again or clean it up.',
    cleanupUnverified: 'Clean up unfinished registration',
    processing: 'Processing…',
    addAnother: 'Register another authenticator app',
    cancelledEnroll: 'Authenticator app registration cancelled.',
    cancelEnrollPartial:
      'Registration was cancelled, but an unfinished registration may remain on the server. Please clean it up from the list.',
    enrollDone:
      'Authenticator app registered. From your next sign-in, you will enter the app code after your password.',
    copyFailed: 'Could not copy. Please enter the secret key manually.',
    cleanedUnverified: 'Unfinished registration cleaned up.',
    unenrollCancelled: 'Removal cancelled.',
    unenrolled: 'Authenticator app registration removed.',
    enterEmailForVerify: 'Please enter your account email to verify your identity.',
    passwordVerifiedEnterCode:
      'Password verified. Finally, please enter the authenticator app code.',
    scanStep:
      '1. Scan the QR code below with your authenticator app. If scanning is difficult, you can enter the secret key manually.',
    qrAlt: 'QR code for authenticator app registration',
    manualSecret: 'Secret key for manual entry',
    copied: 'Copied',
    copy: 'Copy',
    secretWarning:
      'The secret key is only visible on this screen and must not be shared with anyone.',
    enterCodeStep: '2. Enter the 6-digit code shown in the app to activate.',
    codePlaceholder: '6-digit code',
    verifying: 'Verifying…',
    activate: 'Activate',
    cancel: 'Cancel',
    unenrollWarning:
      'Removing the authenticator app means no code will be checked when you sign in. Please enter your current password to verify your identity.',
    emailPlaceholder: 'Account email',
    currentPasswordPlaceholder: 'Current password',
    confirmPasswordUnenroll: 'Verify password and remove',
    finalCodePrompt:
      'Finally, enter the 6-digit code from the authenticator app to remove the registration.',
    selectAppAria: 'Select the authenticator app to check the code',
    codeAria: '6-digit authenticator app code',
    unenrolling: 'Removing…',
    confirmCodeUnenroll: 'Verify code and remove',
    codeRequired: 'Please enter the 6-digit code shown in the authenticator app.',
    codeInvalid:
      'The code is 6 digits. Please check the current code in your authenticator app again.',
  },
  ja: {
    unknownError: '不明なエラーが発生しました。',
    title: '認証アプリ（2段階認証）',
    demoNotice:
      'デモモードでは認証アプリを登録できません。実際のアカウントでログインすると、Google Authenticatorのような認証アプリで2段階認証を有効にできます。',
    register: '認証アプリを登録',
    intro:
      'Google Authenticatorのような認証アプリを登録すると、ログイン時にパスワードの後に6桁コードをもう一度確認します。マスターアカウントは登録をおすすめします。',
    loadingStatus: '登録状態を読み込んでいます…',
    loadFailed: (message) => `登録状態を読み込めませんでした: ${message}`,
    reload: '再度読み込む',
    authenticatorApp: '認証アプリ',
    inUse: '使用中',
    registeredOn: (date) => `${date} 登録`,
    unenroll: '登録解除',
    unverifiedNotice:
      '登録を完了していない認証アプリがあります。再度登録するか整理してください。',
    cleanupUnverified: '未完了登録を整理',
    processing: '処理中…',
    addAnother: '認証アプリを追加登録',
    cancelledEnroll: '認証アプリの登録をキャンセルしました。',
    cancelEnrollPartial:
      '登録をキャンセルしましたが、未完了の登録がサーバーに残っている可能性があります。リストから整理してください。',
    enrollDone:
      '認証アプリの登録が完了しました。次回ログインからパスワードの後に認証アプリのコード入力が必要です。',
    copyFailed: 'コピーできませんでした。秘密キーを直接入力してください。',
    cleanedUnverified: '未完了登録を整理しました。',
    unenrollCancelled: '解除をキャンセルしました。',
    unenrolled: '認証アプリの登録を解除しました。',
    enterEmailForVerify: '本人確認のためアカウントのメールアドレスを入力してください。',
    passwordVerifiedEnterCode:
      'パスワードが確認できました。最後に認証アプリのコードを入力してください。',
    scanStep:
      '1. 認証アプリで下のQRをスキャンしてください。スキャンが難しい場合は秘密キーを直接入力しても構いません。',
    qrAlt: '認証アプリ登録用QRコード',
    manualSecret: '手動入力用秘密キー',
    copied: 'コピーしました',
    copy: 'コピー',
    secretWarning: '秘密キーはこの画面でのみ確認でき、他の人と共有してはいけません。',
    enterCodeStep: '2. 認証アプリに表示された6桁コードを入力して有効化してください。',
    codePlaceholder: '6桁コード',
    verifying: '確認中…',
    activate: '有効化',
    cancel: 'キャンセル',
    unenrollWarning:
      '認証アプリの登録を解除すると、ログイン時にコード確認をしなくなります。本人確認のため現在のパスワードを入力してください。',
    emailPlaceholder: 'アカウントのメールアドレス',
    currentPasswordPlaceholder: '現在のパスワード',
    confirmPasswordUnenroll: 'パスワードを確認して解除',
    finalCodePrompt: '最後に認証アプリの6桁コードを入力すると登録が解除されます。',
    selectAppAria: 'コードを確認する認証アプリを選択',
    codeAria: '認証アプリの6桁コード',
    unenrolling: '解除中…',
    confirmCodeUnenroll: 'コードを確認して解除',
    codeRequired: '認証アプリに表示された6桁コードを入力してください。',
    codeInvalid: 'コードは数字6桁です。認証アプリの現在のコードを再度確認してください。',
  },
  zh: {
    unknownError: '发生了未知错误。',
    title: '验证器应用（两步验证）',
    demoNotice:
      '演示模式下无法注册验证器应用。使用真实账号登录后，可通过 Google Authenticator 等验证器应用开启两步验证。',
    register: '注册验证器应用',
    intro:
      '注册 Google Authenticator 等验证器应用后，登录时会在密码之后再确认一次 6 位验证码。建议主管理员账号注册。',
    loadingStatus: '正在加载注册状态…',
    loadFailed: (message) => `无法加载注册状态：${message}`,
    reload: '重新加载',
    authenticatorApp: '验证器应用',
    inUse: '使用中',
    registeredOn: (date) => `${date} 注册`,
    unenroll: '解除注册',
    unverifiedNotice: '有未完成注册的验证器应用。请重新注册或清理。',
    cleanupUnverified: '清理未完成注册',
    processing: '处理中…',
    addAnother: '再注册一个验证器应用',
    cancelledEnroll: '已取消验证器应用注册。',
    cancelEnrollPartial: '已取消注册，但服务器上可能仍留有未完成的注册。请在列表中清理。',
    enrollDone: '验证器应用注册完成。下次登录起，输入密码后还需输入验证器应用验证码。',
    copyFailed: '复制失败。请手动输入密钥。',
    cleanedUnverified: '已清理未完成注册。',
    unenrollCancelled: '已取消解除。',
    unenrolled: '已解除验证器应用注册。',
    enterEmailForVerify: '为确认本人身份，请输入账号邮箱。',
    passwordVerifiedEnterCode: '密码已确认。最后请输入验证器应用验证码。',
    scanStep: '1. 用验证器应用扫描下方二维码。如果扫描困难，也可以手动输入密钥。',
    qrAlt: '验证器应用注册二维码',
    manualSecret: '手动输入用密钥',
    copied: '已复制',
    copy: '复制',
    secretWarning: '密钥仅在此页面可见，不得与他人共享。',
    enterCodeStep: '2. 输入验证器应用显示的 6 位验证码以激活。',
    codePlaceholder: '6 位验证码',
    verifying: '确认中…',
    activate: '激活',
    cancel: '取消',
    unenrollWarning:
      '解除验证器应用注册后，登录时将不再确认验证码。为确认本人身份，请输入当前密码。',
    emailPlaceholder: '账号邮箱',
    currentPasswordPlaceholder: '当前密码',
    confirmPasswordUnenroll: '确认密码并解除',
    finalCodePrompt: '最后输入验证器应用的 6 位验证码即可解除注册。',
    selectAppAria: '选择要确认验证码的验证器应用',
    codeAria: '验证器应用 6 位验证码',
    unenrolling: '解除中…',
    confirmCodeUnenroll: '确认验证码并解除',
    codeRequired: '请输入验证器应用显示的 6 位验证码。',
    codeInvalid: '验证码为 6 位数字。请再次确认验证器应用当前的验证码。',
  },
}

function errorText(e: unknown, labels: MfaLabels): string {
  return e instanceof Error ? e.message : labels.unknownError
}

/** lib 검증은 그대로 쓰고, 표시 문구만 locale에 맞춘다. */
function localizedCodeError(code: string, labels: MfaLabels): string | null {
  if (!validateTotpCode(code)) return null
  return code.replace(/[\s-]/g, '') ? labels.codeInvalid : labels.codeRequired
}

/**
 * 설정 화면용 인증 앱(TOTP) 등록·해제.
 *
 * - 등록: QR/secret 표시 → 6자리 코드 검증으로 활성화. secret은 이 화면
 *   state에만 머물고 활성화·취소 시 즉시 지운다(저장·로그 금지).
 * - 해제: 비밀번호 재확인 후에만 진행한다. verified factor 해제는
 *   aal2 세션이 필요하므로, 현재 세션이 aal1이면 비밀번호 확인 뒤
 *   인증 앱 코드 확인으로 승급한 다음 해제한다.
 * - 데모 모드(supabase null)에서는 비활성 안내만 보여준다.
 */
export default function MfaSettings({ email }: { email?: string }) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [factors, setFactors] = useState<MfaFactor[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)

  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [enrollCode, setEnrollCode] = useState('')
  const [copied, setCopied] = useState(false)

  const [unenrollTarget, setUnenrollTarget] = useState<MfaFactor | null>(null)
  const [unenrollStep, setUnenrollStep] = useState<'password' | 'code'>('password')
  const [emailInput, setEmailInput] = useState('')
  const [password, setPassword] = useState('')
  const [unenrollCode, setUnenrollCode] = useState('')
  const [stepUpFactorId, setStepUpFactorId] = useState('')

  function showMessage(text: string, isError = false) {
    setMessage(text)
    setMessageIsError(isError)
  }

  async function load() {
    try {
      setFactors(await listFactors())
      setLoadError('')
    } catch (e) {
      setLoadError(errorText(e, labels))
    }
  }

  useEffect(() => {
    if (!supabase) return
    let cancelled = false
    listFactors()
      .then((all) => {
        if (!cancelled) setFactors(all)
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(errorText(e, LABELS[locale]))
      })
    return () => {
      cancelled = true
    }
    // locale 변경 시 목록을 다시 불러오지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!supabase) {
    return (
      <section className="mt-6 rounded-xl border p-4">
        <h2 className="font-bold break-words">{labels.title}</h2>
        <p className="mt-1 text-sm text-neutral-600 break-words">{labels.demoNotice}</p>
        <button
          disabled
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white opacity-50 break-words"
        >
          {labels.register}
        </button>
      </section>
    )
  }

  const verified = factors ? verifiedTotpFactors(factors) : []
  const unverified = (factors ?? []).filter(
    (f) => f.factorType === 'totp' && f.status !== 'verified',
  )

  async function handleStartEnroll() {
    if (busy) return
    setBusy(true)
    showMessage('')
    try {
      // 중간에 포기한 unverified 등록은 secret을 다시 볼 수 없어 쓸모가
      // 없으므로 새 등록 전에 정리한다(실패해도 등록은 계속 진행).
      for (const stale of unverified) {
        try {
          await unenroll(stale.id)
        } catch {
          // 정리 실패는 무시한다. 목록에 미완료로 남을 뿐이다.
        }
      }
      setEnrollment(await enrollTotp())
      setEnrollCode('')
      setCopied(false)
    } catch (e) {
      showMessage(errorText(e, labels), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleCancelEnroll() {
    if (!enrollment || busy) return
    const factorId = enrollment.factorId
    // secret을 화면 state에서 먼저 지운다.
    setEnrollment(null)
    setEnrollCode('')
    setBusy(true)
    try {
      await unenroll(factorId)
      await load()
      showMessage(labels.cancelledEnroll)
    } catch {
      showMessage(labels.cancelEnrollPartial, true)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyEnroll(e: FormEvent) {
    e.preventDefault()
    if (!enrollment || busy) return
    const formatError = localizedCodeError(enrollCode, labels)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(enrollment.factorId, enrollCode)
      setEnrollment(null)
      setEnrollCode('')
      await load()
      showMessage(labels.enrollDone)
    } catch (err) {
      setEnrollCode('')
      showMessage(errorText(err, labels), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleCopySecret() {
    if (!enrollment) return
    try {
      await navigator.clipboard.writeText(enrollment.secret)
      setCopied(true)
    } catch {
      showMessage(labels.copyFailed, true)
    }
  }

  async function handleDeleteUnverified(factor: MfaFactor) {
    if (busy) return
    setBusy(true)
    try {
      await unenroll(factor.id)
      await load()
      showMessage(labels.cleanedUnverified)
    } catch (e) {
      showMessage(errorText(e, labels), true)
    } finally {
      setBusy(false)
    }
  }

  function openUnenroll(factor: MfaFactor) {
    setUnenrollTarget(factor)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    setStepUpFactorId(factor.id)
    showMessage('')
  }

  function closeUnenroll() {
    setUnenrollTarget(null)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    showMessage(labels.unenrollCancelled)
  }

  async function finishUnenroll(factor: MfaFactor) {
    await unenroll(factor.id)
    setUnenrollTarget(null)
    setUnenrollStep('password')
    setPassword('')
    setUnenrollCode('')
    await load()
    showMessage(labels.unenrolled)
  }

  async function handleUnenrollPassword(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy || !password) return
    const accountEmail = email?.trim() || emailInput.trim()
    if (!accountEmail) {
      showMessage(labels.enterEmailForVerify, true)
      return
    }
    setBusy(true)
    showMessage('')
    try {
      await reauthenticateWithPassword(accountEmail, password)
      setPassword('')
      // verified 해제는 aal2가 필요하므로, aal1 세션이면 코드 확인으로 승급한다.
      if (unenrollTarget.status === 'verified' && (await needsMfaStepUp())) {
        setUnenrollStep('code')
        showMessage(labels.passwordVerifiedEnterCode)
        return
      }
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      showMessage(errorText(err, labels), true)
    } finally {
      setBusy(false)
    }
  }

  async function handleUnenrollCode(e: FormEvent) {
    e.preventDefault()
    if (!unenrollTarget || busy) return
    const formatError = localizedCodeError(unenrollCode, labels)
    if (formatError) {
      showMessage(formatError, true)
      return
    }
    setBusy(true)
    try {
      await verifyTotp(stepUpFactorId || unenrollTarget.id, unenrollCode)
      setUnenrollCode('')
      await finishUnenroll(unenrollTarget)
    } catch (err) {
      setUnenrollCode('')
      showMessage(errorText(err, labels), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="font-bold break-words">{labels.title}</h2>
      <p className="mt-1 text-sm text-neutral-600 break-words">{labels.intro}</p>

      {factors === null && !loadError && (
        <p className="mt-3 text-sm text-neutral-600">{labels.loadingStatus}</p>
      )}
      {loadError && (
        <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 break-words">
          <p>{labels.loadFailed(loadError)}</p>
          <button
            onClick={() => void load()}
            className="mt-2 min-h-11 rounded-lg border border-red-300 px-4 py-2 font-semibold break-words"
          >
            {labels.reload}
          </button>
        </div>
      )}

      {factors !== null && verified.length > 0 && (
        <ul className="mt-3 space-y-2">
          {verified.map((factor) => (
            <li
              key={factor.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold break-words">
                  {factor.friendlyName || labels.authenticatorApp} · {labels.inUse}
                </p>
                {formatDate(factor.createdAt, locale) && (
                  <p className="text-xs text-neutral-500">
                    {labels.registeredOn(formatDate(factor.createdAt, locale))}
                  </p>
                )}
              </div>
              <button
                onClick={() => openUnenroll(factor)}
                disabled={busy || enrollment !== null}
                className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50 break-words"
              >
                {labels.unenroll}
              </button>
            </li>
          ))}
        </ul>
      )}

      {factors !== null && unverified.length > 0 && !enrollment && (
        <ul className="mt-3 space-y-2">
          {unverified.map((factor) => (
            <li
              key={factor.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3"
            >
              <p className="text-sm text-neutral-600 break-words">
                {labels.unverifiedNotice}
              </p>
              <button
                onClick={() => void handleDeleteUnverified(factor)}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50 break-words"
              >
                {labels.cleanupUnverified}
              </button>
            </li>
          ))}
        </ul>
      )}

      {factors !== null && !enrollment && !unenrollTarget && (
        <button
          onClick={() => void handleStartEnroll()}
          disabled={busy}
          className="mt-3 min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
        >
          {busy
            ? labels.processing
            : verified.length > 0
              ? labels.addAnother
              : labels.register}
        </button>
      )}

      {enrollment && (
        <div className="mt-4 space-y-3">
          <p className="text-sm break-words">{labels.scanStep}</p>
          <img
            src={enrollment.qrCodeSvg}
            alt={labels.qrAlt}
            width={192}
            height={192}
            className="rounded-lg border bg-white p-2"
          />
          <div>
            <p className="text-xs font-semibold text-neutral-500">
              {labels.manualSecret}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className="min-w-0 rounded-lg bg-neutral-100 px-3 py-2 text-sm break-all">
                {groupSecret(enrollment.secret)}
              </code>
              <button
                type="button"
                onClick={() => void handleCopySecret()}
                className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold break-words"
              >
                {copied ? labels.copied : labels.copy}
              </button>
            </div>
            <p className="mt-1 text-xs text-neutral-500 break-words">
              {labels.secretWarning}
            </p>
          </div>
          <form onSubmit={handleVerifyEnroll} className="space-y-3">
            <label htmlFor="mfa-enroll-code" className="block text-sm break-words">
              {labels.enterCodeStep}
            </label>
            <input
              id="mfa-enroll-code"
              value={enrollCode}
              onChange={(e) => setEnrollCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={labels.codePlaceholder}
              className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
            />
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy}
                className="min-h-11 rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
              >
                {busy ? labels.verifying : labels.activate}
              </button>
              <button
                type="button"
                onClick={() => void handleCancelEnroll()}
                disabled={busy}
                className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
              >
                {labels.cancel}
              </button>
            </div>
          </form>
        </div>
      )}

      {unenrollTarget && unenrollStep === 'password' && (
        <form
          onSubmit={handleUnenrollPassword}
          className="mt-4 space-y-3 rounded-lg border border-red-200 p-3"
        >
          <p className="text-sm break-words">{labels.unenrollWarning}</p>
          {!email && (
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={labels.emailPlaceholder}
              autoComplete="email"
              className="min-h-11 w-full rounded-lg border p-3"
            />
          )}
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={labels.currentPasswordPlaceholder}
            autoComplete="current-password"
            className="min-h-11 w-full rounded-lg border p-3"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy || !password || (!email && !emailInput.trim())}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? labels.verifying : labels.confirmPasswordUnenroll}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              {labels.cancel}
            </button>
          </div>
        </form>
      )}

      {unenrollTarget && unenrollStep === 'code' && (
        <form
          onSubmit={handleUnenrollCode}
          className="mt-4 space-y-3 rounded-lg border border-red-200 p-3"
        >
          <p className="text-sm break-words">{labels.finalCodePrompt}</p>
          {verified.length > 1 && (
            <select
              value={stepUpFactorId}
              onChange={(e) => setStepUpFactorId(e.target.value)}
              aria-label={labels.selectAppAria}
              className="min-h-11 w-full rounded-lg border p-3"
            >
              {verified.map((factor) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendlyName || labels.authenticatorApp}
                  {formatDate(factor.createdAt, locale)
                    ? ` (${labels.registeredOn(formatDate(factor.createdAt, locale))})`
                    : ''}
                </option>
              ))}
            </select>
          )}
          <input
            value={unenrollCode}
            onChange={(e) => setUnenrollCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={labels.codePlaceholder}
            aria-label={labels.codeAria}
            className="min-h-11 w-full rounded-lg border p-3 tracking-widest"
          />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy}
              className="min-h-11 rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50 break-words"
            >
              {busy ? labels.unenrolling : labels.confirmCodeUnenroll}
            </button>
            <button
              type="button"
              onClick={closeUnenroll}
              disabled={busy}
              className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50 break-words"
            >
              {labels.cancel}
            </button>
          </div>
        </form>
      )}

      {message && (
        <p
          aria-live="polite"
          className={`mt-3 rounded-lg p-3 text-sm break-words ${
            messageIsError ? 'bg-red-50 text-red-800' : 'bg-neutral-100'
          }`}
        >
          {message}
        </p>
      )}
    </section>
  )
}
