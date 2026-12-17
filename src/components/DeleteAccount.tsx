import { useState, type FormEvent } from 'react'
import { DELETE_CONFIRMATION_TEXT, validateDeleteConfirmation } from '../lib/auth'
import { DEMO_CONTENTS_KEY, DEMO_PROPERTIES_KEY } from '../lib/demoGuide'
import type { Role } from '../lib/master'
import { supabase } from '../lib/supabase'
import PasswordInput from './PasswordInput'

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
      setMessage(confirmError)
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
      setMessage('Supabase가 연결되지 않아 탈퇴할 수 없어요.')
      return
    }
    if (!password) {
      setMessage('본인 확인을 위해 현재 비밀번호를 입력해 주세요.')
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
        setMessage('비밀번호가 맞지 않아 탈퇴를 진행하지 않았어요.')
        return
      }
      const { error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: DELETE_CONFIRMATION_TEXT },
      })
      if (error) {
        setMessage(
          `탈퇴를 완료하지 못했어요: ${error.message}. 서버 탈퇴 함수(delete-account)가 아직 배포되지 않은 환경이면 이 오류가 날 수 있어요. 데이터가 일부만 지워졌을 수 있으니, 다시 시도하거나 운영자에게 문의해 주세요.`,
        )
        return
      }
      onDeleted()
    } catch (err) {
      setMessage(
        `탈퇴를 완료하지 못했어요: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-red-200 p-4">
      <h2 className="font-bold text-red-800">회원 탈퇴</h2>
      {role === 'master' ? (
        <p className="mt-1 text-sm text-neutral-600">
          마스터 계정은 감사 로그 보호를 위해 이 화면에서 탈퇴할 수 없어요. 다른 마스터에게
          권한을 넘긴 뒤 서버에서 처리해야 합니다.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-neutral-600">
            탈퇴하면 계정과 숙소·안내·도움 요청·사진·퇴실·만족도·알림 설정·구독 데이터가
            삭제되고 공개 안내(QR)가 종료됩니다. 되돌릴 수 없어요. 마스터 감사 로그는 운영
            기록으로 남기되, 본인을 식별할 수 있는 내용은 익명화합니다.
          </p>
          <p className="mt-1 text-sm text-neutral-600">
            실제 삭제는 서버 탈퇴 함수(delete-account)가 배포된 환경에서만 완료됩니다.
          </p>
          {!open ? (
            <button
              onClick={() => setOpen(true)}
              className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700"
            >
              탈퇴하기
            </button>
          ) : (
            <form onSubmit={handleDelete} className="mt-3 space-y-3">
              {!demo && (
                <PasswordInput
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="현재 비밀번호 (본인 확인)"
                  className="w-full rounded-lg border p-3"
                />
              )}
              <input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder={`확인을 위해 '${DELETE_CONFIRMATION_TEXT}'라고 입력`}
                className="w-full rounded-lg border p-3"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy}
                  className="rounded-lg bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {busy ? '삭제 중…' : '모든 데이터 삭제하고 탈퇴'}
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
                  취소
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
