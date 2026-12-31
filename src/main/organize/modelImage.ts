/** The picture sent to a cloud model, in a format the models can read. */
import { nativeImage } from 'electron'
import fs from 'fs'
import path from 'path'
import { isVideoFilePath } from '../storage/videoCover'

const READABLE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}
const CONVERTED_MAX_EDGE = 2048

export interface ModelImage {
  base64: string
  mimeType: string
}

/** Null when there is no picture to send. A movie is never sent; its cover is. */
export async function readModelImage(filePath: string): Promise<ModelImage | null> {
  if (!filePath || isVideoFilePath(filePath)) return null
  try {
    const mimeType = READABLE[path.extname(filePath).toLowerCase()]
    if (mimeType) return { base64: fs.readFileSync(filePath).toString('base64'), mimeType }
    // HEIC (macOS HDR screenshots), TIFF, GIF and the rest: let macOS turn them into a JPEG.
    const image = await nativeImage.createThumbnailFromPath(filePath, {
      width: CONVERTED_MAX_EDGE,
      height: CONVERTED_MAX_EDGE
    })
    if (image.isEmpty()) return null
    return { base64: image.toJPEG(85).toString('base64'), mimeType: 'image/jpeg' }
  } catch {
    return null
  }
}
