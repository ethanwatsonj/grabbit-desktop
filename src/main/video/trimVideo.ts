import { randomUUID } from 'crypto'
import os from 'os'
import path from 'path'
import { canTrimVideo } from '../../shared/mediaFiles'
import type { TrimVideoResult } from '../../shared/types'
import { helperTrim } from '../helper/nativeHelper'
import { ensureLocalFile } from '../storage/cloudFile'
import { getCapture, updateCapture } from '../storage/history'
import { originalsDir } from '../storage/paths'
import { discardTempFile, replaceKeepingOriginal, TEMP_PREFIX } from '../storage/safeFiles'
import { ensureVideoCoverImage, existingLocalThumb } from '../storage/videoCover'

/** Keep only the part from `start` to `end` (seconds). The untrimmed video goes to Originals. */
export async function trimVideo(
  captureId: string,
  start: number,
  end: number
): Promise<TrimVideoResult> {
  const item = getCapture(captureId)
  if (!item) return { ok: false, reason: 'failed' }
  if (!canTrimVideo(item.path)) return { ok: false, reason: 'unsupported' }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    return { ok: false, reason: 'failed' }
  }
  if (!(await ensureLocalFile(item.path, { reason: 'read' })).ok) {
    return { ok: false, reason: 'failed' }
  }

  const trimmed = path.join(
    os.tmpdir(),
    `${TEMP_PREFIX}trim-${randomUUID()}${path.extname(item.path).toLowerCase()}`
  )
  try {
    if (!(await helperTrim({ inputPath: item.path, outputPath: trimmed, start, end }))) {
      return { ok: false, reason: 'failed' }
    }
    replaceKeepingOriginal(item.path, { file: trimmed }, originalsDir())
  } catch (err) {
    console.error('[grabbit] could not save the trimmed video', item.path, err)
    return { ok: false, reason: 'failed' }
  } finally {
    discardTempFile(trimmed)
  }

  // The first frame may be another one now.
  await ensureVideoCoverImage(item.path)
  updateCapture(item.id, { thumbnailPath: existingLocalThumb(item.path) })
  return { ok: true }
}
