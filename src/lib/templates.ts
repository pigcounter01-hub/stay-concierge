import type { ContentItem, PropertyType } from './properties'

export const CATEGORIES = [
  '와이파이',
  '냉난방',
  '온수',
  '세탁',
  '주방',
  '분리수거',
  '주차',
  '택배',
  '생활 규칙',
  '긴급 연락',
  '퇴실 안내',
  '가전',
  '기타',
] as const

interface TemplateItem {
  category: string
  title: string
  body: string
}

/**
 * 한국형 생활 숙소 기본 템플릿.
 * 실제 숙소 정보로 수정·검수하기 전에는 공개되지 않도록
 * visibility private, reviewedAt null 초안으로 생성한다.
 * 와이파이 비밀번호 등 민감 정보는 공개 안내에 넣지 않는다.
 */
const BASE: TemplateItem[] = [
  {
    category: '와이파이',
    title: '와이파이 연결 안내',
    body: '네트워크 이름과 비밀번호는 예약 플랫폼 메시지로 안내드립니다. 연결이 안 되면 공유기 전원을 껐다가 10초 뒤 다시 켜 보세요.',
  },
  {
    category: '냉난방',
    title: '난방 사용법',
    body: '실내 온도조절기에서 난방을 켜고 희망 온도를 설정하세요. 외출 시에는 외출 모드를 사용해 주세요. (실제 조절기 사진과 버튼 위치를 확인해 수정하세요)',
  },
  {
    category: '냉난방',
    title: '냉방(에어컨) 사용법',
    body: '리모컨으로 냉방 모드를 선택하고 희망 온도를 설정하세요. 창문을 닫고 사용하면 더 시원합니다. (실제 리모컨 사진으로 교체하세요)',
  },
  {
    category: '온수',
    title: '온수 사용법',
    body: '온수가 나오지 않으면 보일러 전원과 온수 설정을 확인하세요. 가스 냄새가 나면 사용하지 말고 창문을 열고 안전한 곳으로 이동한 뒤 운영자에게 연락하세요.',
  },
  {
    category: '세탁',
    title: '세탁기 사용법',
    body: '세탁물을 넣고 세제를 투입한 뒤 표준 코스를 선택하세요. 세탁이 끝나면 문을 열어 습기를 빼 주세요. (제품명과 버튼 설명을 확인해 수정하세요)',
  },
  {
    category: '주방',
    title: '주방 사용 안내',
    body: '인덕션·전자레인지 사용 후에는 전원을 꺼 주세요. 음식물 쓰레기는 싱크대에 버리지 마세요.',
  },
  {
    category: '분리수거',
    title: '분리수거 안내',
    body: '일반 쓰레기, 재활용품, 음식물 쓰레기를 나눠서 지정된 장소에 배출해 주세요. (배출 장소와 요일을 실제 건물 규칙으로 수정하세요)',
  },
  {
    category: '분리수거',
    title: '음식물 쓰레기 안내',
    body: '음식물 쓰레기는 물기를 빼고 전용 봉투나 용기에 담아 배출해 주세요.',
  },
  {
    category: '주차',
    title: '주차 안내',
    body: '주차 가능 여부와 위치를 확인해 수정하세요. 주차가 어려우면 주변 공영주차장을 이용해 주세요.',
  },
  {
    category: '택배',
    title: '택배 수령 안내',
    body: '택배는 지정된 수령 장소에서 찾아가 주세요. 다른 세대의 택배를 가져가지 않도록 주의해 주세요.',
  },
  {
    category: '생활 규칙',
    title: '층간소음 주의',
    body: '밤 10시 이후에는 발걸음과 가구 이동 소리를 줄여 주세요. 공동주택이라 이웃 배려가 필요합니다.',
  },
  {
    category: '생활 규칙',
    title: '흡연·소음 규칙',
    body: '실내와 베란다에서 흡연하지 마세요. 파티나 큰 소음은 금지됩니다.',
  },
  {
    category: '긴급 연락',
    title: '긴급 상황 안내',
    body: '화재·가스 냄새·누수·감전 위험이 있으면 안전한 곳으로 이동한 뒤 119와 운영자에게 연락하세요. 이 안내는 24시간 모니터링이 아닙니다.',
  },
  {
    category: '퇴실 안내',
    title: '퇴실 체크리스트',
    body: '개인 물품을 챙기고, 쓰레기를 정리하고, 창문과 냉난방을 끈 뒤 퇴실해 주세요.',
  },
]

const EXTRA: Record<PropertyType, TemplateItem[]> = {
  원룸: [],
  오피스텔: [
    {
      category: '생활 규칙',
      title: '공동현관·엘리베이터 이용',
      body: '공동현관 출입 방법과 엘리베이터 이용 규칙을 실제 건물 안내로 수정하세요. 출입번호는 공개 안내에 적지 마세요.',
    },
  ],
  투룸: [
    {
      category: '냉난방',
      title: '방별 난방 조절',
      body: '방마다 온도조절 밸브가 있으면 사용하는 방만 열어 두세요. (실제 구조에 맞게 수정하세요)',
    },
  ],
  레지던스: [
    {
      category: '생활 규칙',
      title: '프런트·공용시설 안내',
      body: '프런트 운영 시간과 공용시설 이용 규칙을 실제 안내로 수정하세요.',
    },
  ],
}

export function templateItemsFor(type: PropertyType): TemplateItem[] {
  return [...BASE, ...EXTRA[type]]
}

export function createTemplateContents(
  type: PropertyType,
  propertyId: string,
  newId: () => string,
): ContentItem[] {
  return templateItemsFor(type).map((item, index) => ({
    id: newId(),
    propertyId,
    category: item.category,
    title: item.title,
    body: item.body,
    productName: '',
    linkUrl: '',
    imageUrl: '',
    videoUrl: '',
    visibility: 'private',
    sortOrder: (index + 1) * 10,
    reviewedAt: null,
  }))
}
