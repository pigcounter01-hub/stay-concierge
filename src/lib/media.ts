import type { Locale } from './i18nCore'
/** 콘텐츠 미디어 타입. 새 타입은 여기에 추가하고 렌더러에 케이스를 더한다. */
export type ContentMediaType = 'image' | 'video'

export interface ContentMedia {
  type: ContentMediaType
  url: string
}

const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov']

const VIDEO_MESSAGES: Record<Locale, { invalid: string; https: string; format: string }> = {
  ko: { invalid: '동영상 URL 형식이 올바르지 않아요.', https: '동영상 URL은 https 주소만 사용할 수 있어요.', format: '동영상은 MP4, WebM, MOV 파일 URL만 사용할 수 있어요.' },
  en: { invalid: 'The video URL format is not valid.', https: 'Video URLs must use https.', format: 'Only MP4, WebM, or MOV file URLs can be used for video.' },
  ja: { invalid: '動画URLの形式が正しくありません。', https: '動画URLはhttpsアドレスのみ使用できます。', format: '動画はMP4、WebM、MOVファイルURLのみ使用できます。' },
  zh: { invalid: '视频 URL 格式不正确。', https: '视频 URL 只能使用 https 地址。', format: '视频只能使用 MP4、WebM、MOV 文件 URL。' },
}

export function validateVideoUrl(url: string, locale: Locale = 'ko'): string | null {
  const m = VIDEO_MESSAGES[locale]
  const trimmed = url.trim()
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return m.invalid
  }
  if (parsed.protocol !== 'https:') return m.https
  const path = parsed.pathname.toLowerCase()
  if (!VIDEO_EXTENSIONS.some((ext) => path.endsWith(ext))) {
    return m.format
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
