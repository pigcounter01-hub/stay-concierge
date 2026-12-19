import { useI18n } from '../lib/i18n'

/**
 * Stay Concierge CI 로고.
 * 심볼: 검은 모자 + 대문자 B(Butler) + 나비넥타이. 흑백 미니멀.
 * 브랜드 컬러: #000000(기본) · #4A4A4A(보조) · #F2F2F2(배경)
 */

export const BRAND_COLORS = {
  black: '#000000',
  gray: '#4A4A4A',
  background: '#F2F2F2',
} as const

/** 심볼 패스 (viewBox 0 0 64 104). 모자·B·나비넥타이를 한 패스로 그린다. */
export const LOGO_SYMBOL_PATH =
  // 모자: 크라운 + 챙
  'M19 3h26a3 3 0 0 1 3 3v13H16V6a3 3 0 0 1 3-3Z' +
  'M7 19h50a4 4 0 0 1 4 4v1a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-1a4 4 0 0 1 4-4Z' +
  // B 본체 (카운터는 evenodd로 뚫는다)
  'M15 33h25c10.5 0 17 5.2 17 13.2 0 5.6-3 9.8-8 11.9 6.8 2 10.5 6.4 10.5 12.7C59.5 80.4 52 86 41 86H15Z' +
  'M28.5 42.5h9.6c4 0 6.4 1.8 6.4 4.8s-2.4 4.8-6.4 4.8h-9.6Z' +
  'M28.5 61.5h10.8c4.8 0 7.2 2.1 7.2 5.5s-2.4 5.5-7.2 5.5H28.5Z' +
  // 나비넥타이
  'M13 89.5 29.5 96 13 102.5Z' +
  'M51 89.5 34.5 96 51 102.5Z' +
  'M29.8 93.2h4.4v5.6h-4.4Z'

export function LogoSymbol({
  className = 'h-10 w-auto',
  title,
}: {
  className?: string
  title?: string
}) {
  return (
    <svg
      viewBox="0 0 64 104"
      className={className}
      fill="currentColor"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path fillRule="evenodd" clipRule="evenodd" d={LOGO_SYMBOL_PATH} />
    </svg>
  )
}

const SIZES = {
  sm: { symbol: 'h-9 w-auto', name: 'text-[15px] leading-[1.15]', sub: 'text-[11px]' },
  md: { symbol: 'h-12 w-auto', name: 'text-lg leading-[1.15]', sub: 'text-xs' },
  lg: { symbol: 'h-16 w-auto', name: 'text-2xl leading-[1.12]', sub: 'text-sm' },
} as const

/**
 * 가로형 로고: 심볼 | Stay Concierge / 스테이 컨시어지.
 * tone light는 검은 배경 위 흰색 반전.
 */
export default function Logo({
  size = 'md',
  tone = 'dark',
  showKorean = true,
  className = '',
}: {
  size?: keyof typeof SIZES
  tone?: 'dark' | 'light'
  showKorean?: boolean
  className?: string
}) {
  const { t } = useI18n()
  const s = SIZES[size]
  const color = tone === 'light' ? 'text-white' : 'text-black'
  const subColor = tone === 'light' ? 'text-neutral-300' : 'text-[#4A4A4A]'
  const divider = tone === 'light' ? 'bg-white/70' : 'bg-black'
  return (
    <span
      className={`inline-flex items-center gap-3 ${color} ${className}`}
      role="img"
      aria-label={t('logoAria')}
    >
      <LogoSymbol className={`${s.symbol} shrink-0`} />
      <span aria-hidden="true" className={`w-px self-stretch ${divider}`} />
      <span aria-hidden="true" className="min-w-0">
        <span className={`block font-extrabold tracking-tight ${s.name}`}>
          Stay
          <br />
          Concierge
        </span>
        {showKorean && (
          <span className={`mt-0.5 block font-medium tracking-wide ${s.sub} ${subColor}`}>
            스테이 컨시어지
          </span>
        )}
      </span>
    </span>
  )
}
