import { nativeImage } from 'electron'
import fs from 'fs'
import path from 'path'
import { thumbsDir } from './paths'

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.avi', '.mkv'])
const COVER_MAX_EDGE = 512
const inflight = new Map<string, Promise<Electron.NativeImage | null>>()

export function isVideoFilePath(filePath: string): boolean {
  return VIDEO_EXTS.has(path.extname(filePath).toLowerCase())
}

/** Application Support still named after the capture basename. */
export function localThumbPathFor(filePath: string): string {
  return path.join(thumbsDir(), `${path.parse(filePath).name}.png`)
}

export function existingLocalThumb(filePath: string, preferred?: string): string | undefined {
  if (preferred) {
    try {
      if (fs.existsSync(preferred)) return preferred
    } catch {
      /* ignore */
    }
  }
  try {
    const conventional = localThumbPathFor(filePath)
    if (fs.existsSync(conventional)) return conventional
  } catch {
    /* ignore */
  }
  return undefined
}

function downscaleCover(image: Electron.NativeImage): Electron.NativeImage {
  const decoded = nativeImage.createFromBuffer(image.toPNG())
  const src = decoded.isEmpty() ? image : decoded
  const { width, height } = src.getSize()
  if (width <= COVER_MAX_EDGE && height <= COVER_MAX_EDGE) return src
  return src.resize({
    width: width >= height ? COVER_MAX_EDGE : undefined,
    height: height > width ? COVER_MAX_EDGE : undefined,
    quality: 'better'
  })
}

function persistCover(filePath: string, image: Electron.NativeImage): void {
  try {
    const thumbPath = localThumbPathFor(filePath)
    fs.mkdirSync(thumbsDir(), { recursive: true })
    fs.writeFileSync(thumbPath, image.toPNG())
  } catch {
    /* disposable cache */
  }
}

async function generateVideoCover(filePath: string): Promise<Electron.NativeImage | null> {
  const existing = existingLocalThumb(filePath)
  if (existing) {
    const image = nativeImage.createFromPath(existing)
    if (!image.isEmpty()) return downscaleCover(image)
  }

  try {
    // QuickLook stills keep the video aspect ratio; createFromPath cannot decode movies.
    const raw = await nativeImage.createThumbnailFromPath(filePath, {
      width: 1024,
      height: 1024
    })
    if (raw.isEmpty()) return null
    const scaled = downscaleCover(raw)
    if (scaled.isEmpty()) return null
    persistCover(filePath, scaled)
    return scaled
  } catch {
    return null
  }
}

/** Local PNG cover for a recording — generated once, then reused. */
export async function ensureVideoCoverImage(
  filePath: string
): Promise<Electron.NativeImage | null> {
  const pending = inflight.get(filePath)
  if (pending) return pending
  const work = generateVideoCover(filePath).finally(() => {
    inflight.delete(filePath)
  })
  inflight.set(filePath, work)
  return work
}
