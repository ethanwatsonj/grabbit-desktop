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

export function isMediaFile(filePath: string): boolean {
  return isVisualFile(filePath) || AUDIO_EXTS.has(extOf(filePath))
}
