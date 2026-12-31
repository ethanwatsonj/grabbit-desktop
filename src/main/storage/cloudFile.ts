import fs from 'fs'
import type {
  CloudAvailability,
  CloudAvailabilityState,
  EnsureLocalResult
} from '../../shared/types'
import { helperCloudStatus, helperStartDownload } from '../helper/nativeHelper'

export type { CloudAvailability, CloudAvailabilityState, EnsureLocalResult }

const LOCAL: CloudAvailability = {
  state: 'local',
  isUbiquitous: false,
  fileSize: 0,
  fileAllocatedSize: 0
}

/** Metadata-only availability. Missing helper → local (legacy behavior). */
export async function getCloudAvailability(filePath: string): Promise<CloudAvailability> {
  if (!filePath || !fs.existsSync(filePath)) {
    return { ...LOCAL, state: 'unknown' }
  }
  if (process.platform !== 'darwin') return LOCAL

  const status = await helperCloudStatus(filePath)
  if (!status) return LOCAL

  if (status.isDownloading) {
    return {
      state: 'downloading',
      isUbiquitous: status.isUbiquitous,
      fileSize: status.fileSize,
      fileAllocatedSize: status.fileAllocatedSize
    }
  }
  if (status.isDataless) {
    return {
      state: 'cloudOnly',
      isUbiquitous: status.isUbiquitous,
      fileSize: status.fileSize,
      fileAllocatedSize: status.fileAllocatedSize
    }
  }
  return {
    state: 'local',
    isUbiquitous: status.isUbiquitous,
    fileSize: status.fileSize,
    fileAllocatedSize: status.fileAllocatedSize
  }
}

/**
 * Ensure file contents are on disk. No-op when already local or helper unavailable.
 * Used for explicit open / crop / trim / copy / organize — never for browse covers.
 */
export async function ensureLocalFile(
  filePath: string,
  _opts?: { reason?: string }
): Promise<EnsureLocalResult> {
  const before = await getCloudAvailability(filePath)
  if (before.state === 'local' || before.state === 'unknown') {
    return { ok: true, state: before.state === 'unknown' ? 'local' : before.state, downloaded: false }
  }
  if (before.state === 'downloading') {
    const after = await helperStartDownload(filePath)
    if (!after || after.isDataless) {
      return { ok: false, state: 'downloading', downloaded: false }
    }
    return { ok: true, state: 'local', downloaded: true }
  }

  const after = await helperStartDownload(filePath)
  if (!after) {
    // Helper missing mid-flight — allow Node read to materialize transparently.
    return { ok: true, state: 'unknown', downloaded: false }
  }
  if (after.isDataless) {
    return { ok: false, state: 'cloudOnly', downloaded: false }
  }
  return { ok: true, state: 'local', downloaded: true }
}
