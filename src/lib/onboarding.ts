export type OnboardingStep = {
  id: 'property' | 'guide' | 'publish' | 'qr'
  label: string
  hint: string
  done: boolean
}

export function onboardingSteps(input: {
  propertyCount: number
  publicGuideCount: number
  published: boolean
}): OnboardingStep[] {
  const hasProperty = input.propertyCount > 0
  const hasGuide = input.publicGuideCount > 0
  return [
    {
      id: 'property',
      label: '숙소 등록하기',
      hint: '숙소명만 넣어도 시작할 수 있어요. 템플릿 안내가 자동으로 만들어집니다.',
      done: hasProperty,
    },
    {
      id: 'guide',
      label: '안내 검수·공개하기',
      hint: '템플릿 내용을 숙소 실정에 맞게 고치고 검수·공개로 바꿔 주세요.',
      done: hasGuide,
    },
    {
      id: 'publish',
      label: '숙소 발행하기',
      hint: '발행해야 게스트가 QR로 안내를 볼 수 있어요.',
      done: input.published,
    },
    {
      id: 'qr',
      label: 'QR 붙이기',
      hint: '발행 후 숙소 QR을 인쇄해 현관·냉장고 등 잘 보이는 곳에 붙여 주세요.',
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
