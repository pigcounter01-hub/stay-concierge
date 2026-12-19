import type { Locale } from './i18nCore'

/**
 * 안내 동영상 직접 업로드 규칙.
 * 사진과 달리 브라우저에서 재인코딩하지 않으므로 원본이 그대로 공개 버킷에
 * 올라간다. 그래서 타입·크기·길이·매직바이트를 업로드 전에 모두 검사하고,
 * 메타데이터(촬영 위치 등)가 제거되지 않는다는 경고를 폼에 함께 보여준다.
 */
export const GUIDE_VIDEOS_BUCKET = 'guide-videos'
/** Storage 버킷 file_size_limit와 같은 값이어야 한다. */
export const GUIDE_VIDEO_MAX_BYTES = 30 * 1024 * 1024
export const GUIDE_VIDEO_MAX_DURATION_SECONDS = 120

export const GUIDE_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const
export type GuideVideoMimeType = (typeof GUIDE_VIDEO_MIME_TYPES)[number]

const EXTENSION_BY_MIME: Record<GuideVideoMimeType, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}

const MIME_BY_EXTENSION: Record<string, GuideVideoMimeType> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function guideVideoMimeType(
  file: Pick<File, 'name' | 'type'>,
): GuideVideoMimeType | null {
  const type = file.type.toLowerCase()
  if ((GUIDE_VIDEO_MIME_TYPES as readonly string[]).includes(type)) {
    return type as GuideVideoMimeType
  }
  // 일부 모바일 브라우저는 파일 타입을 비워 보낸다. 확장자로만 보완하고,
  // 매직바이트 검사가 뒤에서 실제 형식을 다시 확인한다.
  if (!type) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    return MIME_BY_EXTENSION[extension] ?? null
  }
  return null
}

interface VideoMessages {
  type: string
  empty: string
  tooLarge: string
  signature: string
  duration: string
  unreadable: string
}

const VIDEO_MESSAGES: Record<Locale, VideoMessages> = {
  ko: {
    type: '동영상은 MP4, WebM 파일만 올릴 수 있어요.',
    empty: '빈 파일은 올릴 수 없어요.',
    tooLarge: '동영상은 30MB 이하만 올릴 수 있어요. 더 짧거나 작은 동영상을 선택해 주세요.',
    signature: '동영상 파일 형식이 올바르지 않아요. 다른 MP4, WebM 동영상을 선택해 주세요.',
    duration: '동영상은 2분(120초) 이하만 올릴 수 있어요.',
    unreadable: '동영상을 읽지 못했어요. 다른 MP4, WebM 동영상을 선택해 주세요.',
  },
  en: {
    type: 'Only MP4 or WebM video files can be uploaded.',
    empty: 'Empty files cannot be uploaded.',
    tooLarge: 'Videos must be 30MB or smaller. Choose a shorter or smaller video.',
    signature: 'The video file format is not valid. Choose a different MP4 or WebM video.',
    duration: 'Videos must be 2 minutes (120 seconds) or shorter.',
    unreadable: 'Could not read the video. Choose a different MP4 or WebM video.',
  },
  ja: {
    type: '動画はMP4、WebMファイルのみアップロードできます。',
    empty: '空のファイルはアップロードできません。',
    tooLarge: '動画は30MB以下のみアップロードできます。より短い、または小さい動画を選んでください。',
    signature: '動画ファイルの形式が正しくありません。別のMP4、WebM動画を選んでください。',
    duration: '動画は2分（120秒）以下のみアップロードできます。',
    unreadable: '動画を読み取れませんでした。別のMP4、WebM動画を選んでください。',
  },
  zh: {
    type: '视频只能上传 MP4、WebM 文件。',
    empty: '无法上传空文件。',
    tooLarge: '视频只能上传 30MB 以下。请选择更短或更小的视频。',
    signature: '视频文件格式不正确。请选择其他 MP4、WebM 视频。',
    duration: '视频只能上传 2 分钟（120 秒）以下。',
    unreadable: '无法读取视频。请选择其他 MP4、WebM 视频。',
  },
}

/** 타입·크기만 보는 동기 검사. 매직바이트·길이는 validateGuideVideo가 본다. */
export function validateGuideVideoFile(
  file: Pick<File, 'name' | 'type' | 'size'>,
  locale: Locale = 'ko',
): string | null {
  const m = VIDEO_MESSAGES[locale]
  if (!guideVideoMimeType(file)) return m.type
  if (file.size <= 0) return m.empty
  if (file.size > GUIDE_VIDEO_MAX_BYTES) return m.tooLarge
  return null
}

/**
 * 매직바이트 판정(순수 함수).
 * MP4는 ftyp 박스(오프셋 4), WebM은 EBML 헤더(1A 45 DF A3)로 본다.
 */
export function sniffVideoType(bytes: Uint8Array): GuideVideoMimeType | null {
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 && // f
    bytes[5] === 0x74 && // t
    bytes[6] === 0x79 && // y
    bytes[7] === 0x70 // p
  ) {
    return 'video/mp4'
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return 'video/webm'
  }
  return null
}

/** 길이 검사(순수 함수). 길이를 알 수 없으면 읽지 못한 것으로 막는다. */
export function validateGuideVideoDuration(
  durationSeconds: number,
  locale: Locale = 'ko',
): string | null {
  const m = VIDEO_MESSAGES[locale]
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return m.unreadable
  if (durationSeconds > GUIDE_VIDEO_MAX_DURATION_SECONDS) return m.duration
  return null
}

/** 파일 앞부분 매직바이트가 선언한 타입과 일치하는지 확인한다. */
export async function validateGuideVideoSignature(
  file: File,
  locale: Locale = 'ko',
): Promise<string | null> {
  const mimeType = guideVideoMimeType(file)
  if (!mimeType) return VIDEO_MESSAGES[locale].type
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  return sniffVideoType(head) === mimeType
    ? null
    : VIDEO_MESSAGES[locale].signature
}

/** 브라우저 메타데이터로 동영상 길이를 읽는다. 실패하면 예외를 던진다. */
export function readGuideVideoDuration(file: File): Promise<number> {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('동영상을 처리할 수 없는 환경입니다.'))
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const timer = window.setTimeout(() => finish(new Error('timeout')), 15000)
    function finish(error: Error | null, duration = 0) {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
      video.removeAttribute('src')
      if (error) reject(error)
      else resolve(duration)
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () => finish(null, video.duration)
    video.onerror = () => finish(new Error('metadata'))
    video.src = url
  })
}

/**
 * 업로드 전 전체 검사: 타입·30MB·매직바이트·길이 120초.
 * 하나라도 실패하면 오류 문구를 돌려주고 업로드하지 않는다.
 */
export async function validateGuideVideo(
  file: File,
  locale: Locale = 'ko',
): Promise<string | null> {
  const fileError = validateGuideVideoFile(file, locale)
  if (fileError) return fileError
  const signatureError = await validateGuideVideoSignature(file, locale)
  if (signatureError) return signatureError
  let duration: number
  try {
    duration = await readGuideVideoDuration(file)
  } catch {
    return VIDEO_MESSAGES[locale].unreadable
  }
  return validateGuideVideoDuration(duration, locale)
}

export function guideVideoExtension(mimeType: GuideVideoMimeType): string {
  return EXTENSION_BY_MIME[mimeType]
}

export interface GuideVideoPathParts {
  ownerId: string
  propertyId: string
  contentId: string
  fileId: string
  extension: string
}

/** 경로 규칙: owner_id/property_id/content_id/file_id.ext (사진과 동일) */
export function buildGuideVideoPath(parts: GuideVideoPathParts): string {
  const extension = parts.extension.toLowerCase().replace(/^\./, '')
  if (
    !UUID_PATTERN.test(parts.ownerId) ||
    !UUID_PATTERN.test(parts.propertyId) ||
    !UUID_PATTERN.test(parts.contentId) ||
    !UUID_PATTERN.test(parts.fileId) ||
    !Object.values(EXTENSION_BY_MIME).includes(extension)
  ) {
    throw new Error('동영상 저장 경로를 만들 수 없어요.')
  }
  return `${parts.ownerId}/${parts.propertyId}/${parts.contentId}/${parts.fileId}.${extension}`
}

export function parseGuideVideoPath(path: string): GuideVideoPathParts | null {
  const segments = path.split('/')
  if (segments.length !== 4) return null
  const [ownerId, propertyId, contentId, fileName] = segments
  const match = /^([0-9a-f-]{36})\.(mp4|webm)$/i.exec(fileName)
  if (!match) return null
  const parts = {
    ownerId,
    propertyId,
    contentId,
    fileId: match[1],
    extension: match[2].toLowerCase(),
  }
  try {
    return buildGuideVideoPath(parts) === path ? parts : null
  } catch {
    return null
  }
}

export function isGuideVideoPathFor(
  path: string,
  expected: { ownerId: string; propertyId: string; contentId: string },
): boolean {
  const parsed = parseGuideVideoPath(path)
  return Boolean(
    parsed &&
      parsed.ownerId === expected.ownerId &&
      parsed.propertyId === expected.propertyId &&
      parsed.contentId === expected.contentId,
  )
}

/** video_url에 저장된 공개 주소에서 업로드 경로만 안전하게 꺼낸다. */
export function extractGuideVideoPath(videoUrl: string): string | null {
  const marker = `/storage/v1/object/public/${GUIDE_VIDEOS_BUCKET}/`
  const index = videoUrl.indexOf(marker)
  if (index < 0) return null
  const rawPath = videoUrl.slice(index + marker.length).split(/[?#]/)[0]
  try {
    const path = decodeURIComponent(rawPath)
    return parseGuideVideoPath(path) ? path : null
  } catch {
    return null
  }
}
