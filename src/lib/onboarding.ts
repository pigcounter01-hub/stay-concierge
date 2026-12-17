import { getMessages, type Locale } from './i18nCore'

export type OnboardingStep = {
  id: 'property' | 'guide' | 'publish' | 'qr'
  label: string
  hint: string
  done: boolean
}

export function onboardingSteps(
  input: {
    propertyCount: number
    publicGuideCount: number
    published: boolean
  },
  locale: Locale = 'ko',
): OnboardingStep[] {
  const m = getMessages(locale)
  const hasProperty = input.propertyCount > 0
  const hasGuide = input.publicGuideCount > 0
  return [
    {
      id: 'property',
      label: m.onbPropertyLabel,
      hint: m.onbPropertyHint,
      done: hasProperty,
    },
    {
      id: 'guide',
      label: m.onbGuideLabel,
      hint: m.onbGuideHint,
      done: hasGuide,
    },
    {
      id: 'publish',
      label: m.onbPublishLabel,
      hint: m.onbPublishHint,
      done: input.published,
    },
    {
      id: 'qr',
      label: m.onbQrLabel,
      hint: m.onbQrHint,
      done: input.published && hasGuide,
    },
  ]
}

export function onboardingProgress(steps: OnboardingStep[]): {
  doneCount: number
  total: number
  complete: boolean
  next: OnboardingStep | null
} {
  const doneCount = steps.filter((s) => s.done).length
  return {
    doneCount,
    total: steps.length,
    complete: doneCount === steps.length,
    next: steps.find((s) => !s.done) ?? null,
  }
}
