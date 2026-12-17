/** 콘텐츠 미디어 타입. 새 타입은 여기에 추가하고 렌더러에 케이스를 더한다. */
export type ContentMediaType = 'image' | 'video'

export interface ContentMedia {
  type: ContentMediaType
  url: string
}

const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov']

export function validateVideoUrl(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return '동영상 URL 형식이 올바르지 않아요.'
  }
  if (parsed.protocol !== 'https:') return '동영상 URL은 https 주소만 사용할 수 있어요.'
  const path = parsed.pathname.toLowerCase()
  if (!VIDEO_EXTENSIONS.some((ext) => path.endsWith(ext))) {
    return '동영상은 MP4, WebM, MOV 파일 URL만 사용할 수 있어요.'
  }
  return null
}

export function contentMedia(item: {
  imageUrl?: string
  videoUrl?: string
}): ContentMedia[] {
  const media: ContentMedia[] = []
  if (item.imageUrl) media.push({ type: 'image', url: item.imageUrl })
  if (item.videoUrl) media.push({ type: 'video', url: item.videoUrl })
  return media
}
