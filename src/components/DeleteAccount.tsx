import { useState, type FormEvent } from 'react'
import { DELETE_CONFIRMATION_TEXT, validateDeleteConfirmation } from '../lib/auth'
import { DEMO_CONTENTS_KEY, DEMO_PROPERTIES_KEY } from '../lib/demoGuide'
import type { Role } from '../lib/master'
import { supabase } from '../lib/supabase'
import { useI18n, type Locale } from '../lib/i18n'
import PasswordInput from './PasswordInput'

const LABELS: Record<
  Locale,
  {
    confirmError: (text: string) => string
    supabaseNotConnected: string
    passwordRequired: string
    passwordMismatch: string
    deleteFailedWithHint: (message: string) => string
    deleteFailed: (message: string) => string
    unknownError: string
    title: string
    masterNotice: string
    warning: string
    serverFunctionNotice: string
    deleteButton: string
    passwordPlaceholder: string
    confirmationPlaceholder: (text: string) => string
    deleting: string
    deleteAll: string
    cancel: string
  }
> = {
  ko: {
    confirmError: (text) => `탈퇴하려면 '${text}'라고 정확히 입력해 주세요.`,
    supabaseNotConnected: 'Supabase가 연결되지 않아 탈퇴할 수 없어요.',
    passwordRequired: '본인 확인을 위해 현재 비밀번호를 입력해 주세요.',
    passwordMismatch: '비밀번호가 맞지 않아 탈퇴를 진행하지 않았어요.',
    deleteFailedWithHint: (message) =>
      `탈퇴를 완료하지 못했어요: ${message}. 서버 탈퇴 함수(delete-account)가 아직 배포되지 않은 환경이면 이 오류가 날 수 있어요. 데이터가 일부만 지워졌을 수 있으니, 다시 시도하거나 운영자에게 문의해 주세요.`,
    deleteFailed: (message) => `탈퇴를 완료하지 못했어요: ${message}`,
    unknownError: '알 수 없는 오류',
    title: '회원 탈퇴',
    masterNotice:
      '마스터 계정은 감사 로그 보호를 위해 이 화면에서 탈퇴할 수 없어요. 다른 마스터에게 권한을 넘긴 뒤 서버에서 처리해야 합니다.',
    warning:
      '탈퇴하면 계정과 숙소·안내·도움 요청·사진·퇴실·만족도·알림 설정·구독 데이터가 삭제되고 공개 안내(QR)가 종료됩니다. 되돌릴 수 없어요. 마스터 감사 로그는 운영 기록으로 남기되, 본인을 식별할 수 있는 내용은 익명화합니다.',
    serverFunctionNotice:
      '실제 삭제는 서버 탈퇴 함수(delete-account)가 배포된 환경에서만 완료됩니다.',
    deleteButton: '탈퇴하기',
    passwordPlaceholder: '현재 비밀번호 (본인 확인)',
    confirmationPlaceholder: (text) => `확인을 위해 '${text}'라고 입력`,
    deleting: '삭제 중…',
    deleteAll: '모든 데이터 삭제하고 탈퇴',
    cancel: '취소',
  },
  en: {
    confirmError: (text) =>
      `To delete your account, please type '${text}' exactly as shown.`,
    supabaseNotConnected: 'Supabase is not connected, so your account cannot be deleted.',
    passwordRequired: 'Please enter your current password to verify your identity.',
    passwordMismatch: 'The password did not match, so account deletion was not carried out.',
    deleteFailedWithHint: (message) =>
      `Could not complete account deletion: ${message}. This error can occur if the server account-deletion function (delete-account) has not been deployed yet. Some data may have been only partially deleted, so please try again or contact the operator.`,
    deleteFailed: (message) => `Could not complete account deletion: ${message}`,
    unknownError: 'Unknown error',
    title: 'Delete account',
    masterNotice:
      'Master accounts cannot be deleted from this screen, to protect the audit log. Please transfer master authority to another master and handle this on the server.',
    warning:
      'Deleting your account removes your account and your property, guide, help request, photo, checkout, feedback, notification setting, and subscription data, and ends your public guide (QR). This cannot be undone. Master audit logs are kept as operational records, with anything that could identify you anonymized.',
    serverFunctionNotice:
      'Actual deletion is completed only in an environment where the server account-deletion function (delete-account) is deployed.',
    deleteButton: 'Delete account',
    passwordPlaceholder: 'Current password (identity check)',
    confirmationPlaceholder: (text) => `Type '${text}' to confirm`,
    deleting: 'Deleting…',
    deleteAll: 'Delete all data and delete account',
    cancel: 'Cancel',
  },
  ja: {
    confirmError: (text) =>
      `退会するには「${text}」と正確に入力してください。`,
    supabaseNotConnected: 'Supabaseが接続されていないため退会できません。',
    passwordRequired: '本人確認のため、現在のパスワードを入力してください。',
    passwordMismatch: 'パスワードが一致しないため、退会手続きを行いませんでした。',
    deleteFailedWithHint: (message) =>
      `退会を完了できませんでした: ${message}。サーバー退会関数（delete-account）がまだデプロイされていない環境では、このエラーが発生する場合があります。データが一部だけ削除されている可能性があるため、もう一度お試しいただくか、運営者にお問い合わせください。`,
    deleteFailed: (message) => `退会を完了できませんでした: ${message}`,
    unknownError: '不明なエラー',
    title: '会員退会',
    masterNotice:
      'マスターアカウントは監査ログ保護のため、この画面では退会できません。別のマスターに権限を渡した後、サーバーで処理する必要があります。',
    warning:
      '退会すると、アカウントと宿泊施設・案内・ヘルプリクエスト・写真・チェックアウト・満足度・通知設定・サブスクリプションのデータが削除され、公開案内（QR）が終了します。元に戻すことはできません。マスター監査ログは運営記録として残りますが、本人を特定できる内容は匿名化されます。',
    serverFunctionNotice:
      '実際の削除は、サーバー退会関数（delete-account）がデプロイされた環境でのみ完了します。',
    deleteButton: '退会する',
    passwordPlaceholder: '現在のパスワード（本人確認）',
    confirmationPlaceholder: (text) => `確認のため「${text}」と入力`,
    deleting: '削除中…',
    deleteAll: 'すべてのデータを削除して退会',
    cancel: 'キャンセル',
  },
  zh: {
    confirmError: (text) => `如需注销账号，请准确输入“${text}”。`,
    supabaseNotConnected: 'Supabase尚未连接，无法注销账号。',
    passwordRequired: '请输入当前密码以确认本人身份。',
    passwordMismatch: '密码不正确，因此未执行注销。',
    deleteFailedWithHint: (message) =>
      `无法完成注销：${message}。如果服务器注销函数（delete-account）尚未部署，可能会出现此错误。数据可能仅被部分删除，请重试或联系运营方。`,
    deleteFailed: (message) => `无法完成注销：${message}`,
    unknownError: '未知错误',
    title: '注销账号',
    masterNotice:
      '为保护审计日志，主账号无法在此页面注销。请先将主账号权限转交给其他主账号，再在服务器上处理。',
    warning:
      '注销后，您的账号以及房源、指南、帮助请求、照片、退房、满意度、通知设置和订阅数据将被删除，公开指南（QR）也将关闭。此操作无法撤销。主账号审计日志将作为运营记录保留，但可识别您身份的内容会被匿名化。',
    serverFunctionNotice: '实际删除仅在已部署服务器注销函数（delete-account）的环境中完成。',
    deleteButton: '注销账号',
    passwordPlaceholder: '当前密码（身份确认）',
    confirmationPlaceholder: (text) => `请输入“${text}”以确认`,
    deleting: '删除中…',
    deleteAll: '删除所有数据并注销',
    cancel: '取消',
  },
}

/**
 * 회원 탈퇴: 비밀번호 재확인과 '탈퇴' 입력 후 서버 함수(delete-account)가
 * 숙소·안내·요청·사진·설정·구독·프로필과 auth 계정을 삭제한다.
 * auth 계정 삭제는 service role이 필요해 클라이언트만으로는 할 수 없으므로,
 * Edge Function이 배포되지 않은 환경에서는 완료되지 않음을 화면에 명시한다.
 * 마스터 계정은 감사 로그 작성 이력 보호를 위해 탈퇴할 수 없다.
 */
export default function DeleteAccount({
  email,
  demo,
  role,
  onDeleted,
}: {
  email: string
  demo: boolean
  role: Role | null
  onDeleted: () => void
}) {
  const { locale } = useI18n()
  const labels = LABELS[locale]
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleDelete(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const confirmError = validateDeleteConfirmation(confirmation)
    if (confirmError) {
      setMessage(labels.confirmError(DELETE_CONFIRMATION_TEXT))
      return
    }
    if (demo) {
      // 데모 모드에는 서버 계정이 없어 브라우저에 저장된 데모 데이터만 지운다.
      localStorage.removeItem(DEMO_PROPERTIES_KEY)
      localStorage.removeItem(DEMO_CONTENTS_KEY)
      onDeleted()
      return
    }
    if (!supabase) {
      setMessage(labels.supabaseNotConnected)
      return
    }
    if (!password) {
      setMessage(labels.passwordRequired)
      return
    }
    setBusy(true)
    setMessage('')
    try {
      // 비밀번호 재확인: 틀리면 탈퇴를 진행하지 않는다.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (signInError) {
        setMessage(labels.passwordMismatch)
        return
      }
      const { error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: DELETE_CONFIRMATION_TEXT },
      })
      if (error) {
        setMessage(labels.deleteFailedWithHint(error.message))
        return
      }
      onDeleted()
    } catch (err) {
      setMessage(
        labels.deleteFailed(err instanceof Error ? err.message : labels.unknownError),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-red-200 p-4">
      <h2 className="font-bold text-red-800">{labels.title}</h2>
      {role === 'master' ? (
        <p className="mt-1 text-sm text-neutral-600">{labels.masterNotice}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-neutral-600">{labels.warning}</p>
          <p className="mt-1 text-sm text-neutral-600">
            {labels.serverFunctionNotice}
          </p>
          {!open ? (
            <button
              onClick={() => setOpen(true)}
              className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700"
            >
              {labels.deleteButton}
            </button>
          ) : (
            <form onSubmit={handleDelete} className="mt-3 space-y-3">
              {!demo && (
                <PasswordInput
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={labels.passwordPlaceholder}
                  className="w-full rounded-lg border p-3"
                />
              )}
              <input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder={labels.confirmationPlaceholder(DELETE_CONFIRMATION_TEXT)}
                className="w-full rounded-lg border p-3"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {busy ? labels.deleting : labels.deleteAll}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    setPassword('')
                    setConfirmation('')
                    setMessage('')
                  }}
                  className="rounded-lg border px-4 py-2"
                >
                  {labels.cancel}
                </button>
              </div>
            </form>
          )}
          {message && (
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>
          )}
        </>
      )}
    </section>
  )
}
