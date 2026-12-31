/**
 * Watch the capture destination so files dropped into None / project folders
 * show up in the Library and enter the To Tidy queue without waiting for the
 * slow background interval.
 */
import { BrowserWindow } from 'electron'
import fs from 'fs'
import path from 'path'
import { IPC } from '../../shared/ipc'
import { resolveDestination } from './destination'
import { nudgeToTidyQueue } from '../organize/toTidyQueue'
import { invalidateCaptureListCache } from './history'
import { readNewCaptures } from './imageContents'
import { refreshTrayMenu } from '../tray'

const DEBOUNCE_MS = 350
const POLL_MS = 8_000
const MEDIA_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.tif',
  '.tiff',
  '.heic',
  '.bmp',
  '.mp4',
  '.mov',
  '.webm',
  '.m4v',
  '.avi',
  '.mkv'
])

let watcher: fs.FSWatcher | null = null
let watchedRoot = ''
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null
let lastFingerprint = ''
let lastRoot = ''
let started = false

function fingerprint(root: string): string {
  const parts: string[] = []
  const walk = (dir: string, depth: number) => {
    if (depth > 8) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!MEDIA_EXT.has(ext)) continue
      parts.push(full)
    }
  }
  if (fs.existsSync(root)) walk(root, 0)
  parts.sort()
  return parts.join('\n')
}

function broadcastLibraryChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.historyChanged)
  }
}

function onLibraryMutated(): void {
  const root = resolveDestination()
  lastRoot = root
  lastFingerprint = fingerprint(root)
  invalidateCaptureListCache()
  nudgeToTidyQueue()
  readNewCaptures()
  broadcastLibraryChanged()
  try {
    refreshTrayMenu()
  } catch {
    /* tray may not be ready during startup */
  }
}

function scheduleMutation(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    onLibraryMutated()
  }, DEBOUNCE_MS)
}

function closeWatcher(): void {
  if (!watcher) return
  try {
    watcher.close()
  } catch {
    /* ignore */
  }
  watcher = null
  watchedRoot = ''
}

function bindWatcher(): void {
  const root = resolveDestination()
  if (watcher && watchedRoot === root) return
  closeWatcher()
  if (!root || !fs.existsSync(root)) return
  try {
    watcher = fs.watch(root, { recursive: true }, () => {
      scheduleMutation()
    })
    watcher.on('error', () => {
      closeWatcher()
    })
    watchedRoot = root
  } catch (err) {
    console.warn('library watch failed', err)
    watcher = null
    watchedRoot = ''
  }
}

function poll(): void {
  const root = resolveDestination()
  if (root !== watchedRoot) bindWatcher()
  const next = fingerprint(root)
  // The root moves by itself when the folder's disk is disconnected or comes back.
  if (next === lastFingerprint && root === lastRoot) return
  lastFingerprint = next
  onLibraryMutated()
}

export function startLibraryWatch(): void {
  if (started) {
    bindWatcher()
    return
  }
  started = true
  lastRoot = resolveDestination()
  lastFingerprint = fingerprint(resolveDestination())
  bindWatcher()
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = setInterval(poll, POLL_MS)
}

/** Rebind after the destination folder changes. */
export function restartLibraryWatch(): void {
  lastFingerprint = fingerprint(resolveDestination())
  bindWatcher()
  onLibraryMutated()
}
