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
import { renameTidyFeedbackProject } from '../organize/tidyFeedback'
import { nudgeToTidyQueue, remapToTidyId } from '../organize/toTidyQueue'
import { invalidateCaptureListCache, listCaptures, onFinderChanges } from './history'
import { readNewCaptures } from './imageContents'
import { refreshTrayMenu } from '../tray'

const DEBOUNCE_MS = 350
const POLL_MS = 8_000

let watcher: fs.FSWatcher | null = null
let watchedRoot = ''
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null
let lastFingerprint = ''
let lastRoot = ''
let started = false

/** Every file and folder, because projects also show their other files and subfolders. */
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
      parts.push(full)
      if (entry.isDirectory()) walk(full, depth + 1)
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

/** Run at launch, before anything lists captures: keep up with moves and renames in Finder. */
export function followFinderChanges(): void {
  onFinderChanges((changes) => {
    for (const { fromId, toId } of changes.captures) remapToTidyId(fromId, toId)
    for (const { from, to } of changes.projects) renameTidyFeedbackProject(from, to)
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.historyFollowed, changes)
    }
  })
}

function onLibraryMutated(): void {
  const root = resolveDestination()
  lastRoot = root
  lastFingerprint = fingerprint(root)
  invalidateCaptureListCache()
  // First, so the queue and the windows know the new paths before they look for the old ones.
  listCaptures()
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
