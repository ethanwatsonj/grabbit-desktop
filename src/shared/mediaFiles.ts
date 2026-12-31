/** File types Grabbit treats as captures. Anything else in the save folder is left alone. */
export const IMAGE_EXTS: ReadonlySet<string> = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
  '.avif',
  '.bmp'
])
export const VIDEO_EXTS: ReadonlySet<string> = new Set([
  '.mp4',
  '.mov',
  '.webm',
  '.m4v',
  '.avi',
  '.mkv'
])
export const AUDIO_EXTS: ReadonlySet<string> = new Set([
  '.m4a',
  '.mp3',
  '.wav',
  '.aac',
  '.flac',
  '.aiff',
  '.ogg'
])

function extOf(filePath: string): string {
  const name = filePath.slice(filePath.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

export function isVideoFile(filePath: string): boolean {
  return VIDEO_EXTS.has(extOf(filePath))
}

/** Images and videos: the only files Tidy may read or send to an AI provider. */
export function isVisualFile(filePath: string): boolean {
  const ext = extOf(filePath)
  return IMAGE_EXTS.has(ext) || VIDEO_EXTS.has(ext)
}

/** Containers the Mac helper can trim. */
export function canTrimVideo(filePath: string): boolean {
  return ['.mov', '.mp4', '.m4v'].includes(extOf(filePath))
}

export function videoMimeType(filePath: string): string {
  const types: Record<string, string> = {
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska'
  }
  return types[extOf(filePath)] ?? 'video/mp4'
}

export const VIDEO_SCHEME = 'grabbit-video'

/** Address a window can play a capture from. Change `version` to load the file again. */
export function videoUrl(captureId: string, version: number): string {
  return `${VIDEO_SCHEME}://capture/${encodeURIComponent(captureId)}?v=${version}`
}

export function isMediaFile(filePath: string): boolean {
  return isVisualFile(filePath) || AUDIO_EXTS.has(extOf(filePath))
}
