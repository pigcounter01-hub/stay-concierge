/**
 * 폼 UX 보조: 목록에서 '수정'을 눌렀을 때 폼이 화면 밖에 있어
 * 아무 반응이 없어 보이는 문제를 막는다.
 */

export interface ScrollableElement {
  scrollIntoView: (options?: ScrollIntoViewOptions) => void
}

export interface FocusableElement {
  focus: (options?: FocusOptions) => void
}

/** 긴 폼에서도 저장 버튼이 항상 보이게 하는 하단 고정 바 클래스. */
export const STICKY_SAVE_BAR_CLASS =
  'sticky bottom-20 z-20 lg:bottom-3 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-300 bg-white/95 p-3 shadow-lg backdrop-blur'

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * 폼으로 스크롤하고 첫 입력칸에 포커스를 준다.
 * 상태 변경으로 폼 내용이 바뀐 뒤에 불러야 하므로 다음 프레임에 실행한다.
 */
export function scrollToFormAndFocus(
  form: ScrollableElement | null | (() => ScrollableElement | null),
  focusTarget?:
    | FocusableElement
    | null
    | (() => FocusableElement | null),
): void {
  const run = () => {
    // 숨겨져 있던 폼은 렌더 뒤에야 ref가 잡히므로 getter도 받는다.
    const formEl = typeof form === 'function' ? form() : form
    const focusEl =
      typeof focusTarget === 'function' ? focusTarget() : focusTarget
    formEl?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    })
    // 포커스가 스크롤을 다시 끌지 않게 preventScroll로 준다.
    focusEl?.focus({ preventScroll: true })
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(run)
  } else {
    run()
  }
}

/** id로 찾은 영역으로 스크롤한다. 아직 렌더 전이면 다음 프레임에 다시 찾는다. */
export function scrollToElementById(id: string): void {
  const run = () => {
    document
      .getElementById(id)
      ?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      })
  }
  if (typeof requestAnimationFrame === 'function') {
    // 선택 상태 변경으로 새로 렌더되는 영역까지 기다린다.
    requestAnimationFrame(() => requestAnimationFrame(run))
  } else {
    run()
  }
}

/**
 * 전체 안내 조회가 실패해도 숙소 기본 정보만으로 동작해야 하는 화면
 * (퇴실·만족도)용 부분 허용 로드.
 * - 전체 성공: partial=false
 * - 전체 실패 + 기본 정보 성공: partial=true로 계속 진행
 * - 기본 정보도 없음(null): 숙소 없음으로 본다
 * - 기본 정보까지 실패: 그 오류를 던진다
 */
export async function loadGuideWithFallback<T>(
  loadFull: () => Promise<T | null>,
  loadBasic: () => Promise<T | null>,
): Promise<{ guide: T | null; partial: boolean }> {
  try {
    const guide = await loadFull()
    return { guide, partial: Boolean((guide as { contentsLoadFailed?: boolean } | null)?.contentsLoadFailed) }
  } catch {
    const guide = await loadBasic()
    return { guide, partial: guide !== null }
  }
}
