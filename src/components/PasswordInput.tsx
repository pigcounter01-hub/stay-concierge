import { useState, type InputHTMLAttributes } from 'react'
import { nextPasswordVisibility, passwordInputType } from '../lib/passwordInput'
import { useI18n, type Locale } from '../lib/i18n'

const TOGGLE_LABELS: Record<Locale, { show: string; hide: string }> = {
  ko: { show: '비밀번호 보기', hide: '비밀번호 숨기기' },
  en: { show: 'Show password', hide: 'Hide password' },
  ja: { show: 'パスワードを表示', hide: 'パスワードを隠す' },
  zh: { show: '显示密码', hide: '隐藏密码' },
}

/**
 * 비밀번호 입력칸 + 눈 아이콘 보기/숨기기 토글.
 * 기존 input props(className, autoComplete, value, onChange 등)를 그대로 받는다.
 * 토글 버튼은 44px 터치 영역을 확보하고, 입력값이 버튼 아래로 가려지지 않도록
 * 입력칸 오른쪽에 여백(pr-12)을 더한다.
 */
export default function PasswordInput({
  className = '',
  disabled,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  const { locale } = useI18n()
  const toggleLabel = visible ? TOGGLE_LABELS[locale].hide : TOGGLE_LABELS[locale].show
  return (
    <div className="relative">
      <input
        {...props}
        type={passwordInputType(visible)}
        disabled={disabled}
        className={`${className} pr-12`}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={toggleLabel}
        aria-pressed={visible}
        title={toggleLabel}
        onClick={() => setVisible((v) => nextPasswordVisibility(v))}
        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      >
        {visible ? (
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
            <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
            <line x1="2" x2="22" y1="2" y2="22" />
          </svg>
        ) : (
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </div>
  )
}
