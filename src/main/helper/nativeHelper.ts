import { app, systemPreferences } from 'electron'
import { spawn, execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import type { ImageContents } from '../../shared/types'

const execFileAsync = promisify(execFile)

export interface HelperStatus {
  available: boolean
  path: string | null
  accessibilityTrusted: boolean
  appleFMAvailable: boolean
  version?: string
}

function candidateHelperPaths(): string[] {
  const resources = process.resourcesPath
  return [
    path.join(resources, 'grabbit-helper'),
    path.join(app.getAppPath(), 'native/helper/.build/release/grabbit-helper'),
    path.join(process.cwd(), 'native/helper/.build/release/grabbit-helper'),
    path.join(process.cwd(), 'native/helper/.build/debug/grabbit-helper')
  ]
}

export function resolveHelperPath(): string | null {
  for (const p of candidateHelperPaths()) {
    if (fs.existsSync(p)) return p
  }
  return null
}

export async function getHelperStatus(): Promise<HelperStatus> {
  const helperPath = resolveHelperPath()
  const accessibilityTrusted =
    process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true

  if (!helperPath) {
    return {
      available: false,
      path: null,
      accessibilityTrusted,
      appleFMAvailable: false
    }
  }

  try {
    const { stdout } = await execFileAsync(helperPath, ['status'], { timeout: 5000 })
    const parsed = JSON.parse(stdout) as {
      appleFMAvailable?: boolean
      version?: string
    }
    return {
      available: true,
      path: helperPath,
      accessibilityTrusted,
      appleFMAvailable: Boolean(parsed.appleFMAvailable),
      version: parsed.version
    }
  } catch {
    return {
      available: true,
      path: helperPath,
      accessibilityTrusted,
      appleFMAvailable: false
    }
  }
}

export async function helperOcr(imagePath: string): Promise<string> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return ''
  try {
    const { stdout } = await execFileAsync(helperPath, ['ocr', imagePath], { timeout: 15000 })
    const parsed = JSON.parse(stdout) as { text?: string }
    return parsed.text ?? ''
  } catch {
    return ''
  }
}

/** Text and subject of an image. Null when it can't be read, or the helper predates this. */
export async function helperReadImage(imagePath: string): Promise<ImageContents | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['read-image', imagePath], {
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024
    })
    const parsed = JSON.parse(stdout) as Partial<ImageContents>
    if (typeof parsed.text !== 'string' || !Array.isArray(parsed.labels)) return null
    return { text: parsed.text, labels: parsed.labels }
  } catch {
    return null
  }
}

export async function helperAppleFMSuggest(prompt: string): Promise<{
  name?: string
  project?: string
  rationale?: string
} | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['apple-fm', 'suggest', prompt], {
      // Reading the image takes longer than text alone.
      timeout: 45000
    })
    return JSON.parse(stdout) as { name?: string; project?: string; rationale?: string }
  } catch {
    return null
  }
}

/** Short sidebar chat label via Apple FM — expects JSON `{ title }` from Foundation Models. */
export async function helperAppleFMTitle(prompt: string): Promise<string | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['apple-fm', 'title', prompt], {
      timeout: 15000
    })
    const parsed = JSON.parse(stdout) as { title?: string }
    const title = typeof parsed.title === 'string' ? parsed.title.trim() : ''
    return title || null
  } catch {
    return null
  }
}

/** Free-text Apple FM call — expects JSON `{ description }` from Foundation Models. */
export async function helperAppleFMDescribe(prompt: string): Promise<string | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['apple-fm', 'describe', prompt], {
      timeout: 30000
    })
    const parsed = JSON.parse(stdout) as { description?: string }
    const description = typeof parsed.description === 'string' ? parsed.description.trim() : ''
    return description || null
  } catch {
    return null
  }
}

export interface HelperCloudStatus {
  isUbiquitous: boolean
  downloadingStatus: 'notDownloaded' | 'downloaded' | 'current' | 'unknown'
  isDataless: boolean
  isDownloading: boolean
  fileSize: number
  fileAllocatedSize: number
}

/** Metadata-only probe — never opens file contents. Missing helper → treat as local. */
export async function helperCloudStatus(filePath: string): Promise<HelperCloudStatus | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath || process.platform !== 'darwin') return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['cloud-status', filePath], {
      timeout: 5000
    })
    const parsed = JSON.parse(stdout) as Partial<HelperCloudStatus>
    return {
      isUbiquitous: Boolean(parsed.isUbiquitous),
      downloadingStatus:
        parsed.downloadingStatus === 'notDownloaded' ||
        parsed.downloadingStatus === 'downloaded' ||
        parsed.downloadingStatus === 'current'
          ? parsed.downloadingStatus
          : 'unknown',
      isDataless: Boolean(parsed.isDataless),
      isDownloading: Boolean(parsed.isDownloading),
      fileSize: Number(parsed.fileSize) || 0,
      fileAllocatedSize: Number(parsed.fileAllocatedSize) || 0
    }
  } catch {
    return null
  }
}

/** Trigger iCloud materialization and wait until local (or timeout). */
export async function helperStartDownload(filePath: string): Promise<HelperCloudStatus | null> {
  const helperPath = resolveHelperPath()
  if (!helperPath || process.platform !== 'darwin') return null
  try {
    const { stdout } = await execFileAsync(helperPath, ['start-download', filePath], {
      timeout: 70000
    })
    const parsed = JSON.parse(stdout) as Partial<HelperCloudStatus>
    return {
      isUbiquitous: Boolean(parsed.isUbiquitous),
      downloadingStatus:
        parsed.downloadingStatus === 'notDownloaded' ||
        parsed.downloadingStatus === 'downloaded' ||
        parsed.downloadingStatus === 'current'
          ? parsed.downloadingStatus
          : 'unknown',
      isDataless: Boolean(parsed.isDataless),
      isDownloading: Boolean(parsed.isDownloading),
      fileSize: Number(parsed.fileSize) || 0,
      fileAllocatedSize: Number(parsed.fileAllocatedSize) || 0
    }
  } catch {
    return null
  }
}

/**
 * Move an item to the Trash and return its exact path there. Undefined when the helper is
 * missing, predates `trash`, or fails; callers must check whether the item is still there.
 */
export async function helperTrash(filePath: string): Promise<string | undefined> {
  const helperPath = resolveHelperPath()
  if (!helperPath || process.platform !== 'darwin') return undefined
  try {
    const { stdout } = await execFileAsync(helperPath, ['trash', filePath])
    const parsed = JSON.parse(stdout) as { path?: string }
    return parsed.path || undefined
  } catch {
    return undefined
  }
}

/**
 * Copy the part of a video between two times to a new file, without re-encoding. False when
 * the helper is missing, predates `trim`, or can't read the video.
 */
export async function helperTrim(opts: {
  inputPath: string
  outputPath: string
  start: number
  end: number
}): Promise<boolean> {
  const helperPath = resolveHelperPath()
  if (!helperPath) return false
  try {
    await execFileAsync(helperPath, [
      'trim',
      opts.inputPath,
      opts.outputPath,
      opts.start.toFixed(3),
      opts.end.toFixed(3)
    ])
    return fs.existsSync(opts.outputPath)
  } catch (err) {
    console.error('[grabbit] could not trim', opts.inputPath, err)
    return false
  }
}

export function openAccessibilityPrefs(): void {
  if (process.platform === 'darwin') {
    systemPreferences.isTrustedAccessibilityClient(true)
  }
  spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'], {
    detached: true,
    stdio: 'ignore'
  }).unref()
}
