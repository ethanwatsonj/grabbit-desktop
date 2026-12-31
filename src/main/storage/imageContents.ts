/**
 * What is in each capture: the text it shows, and Apple's names for what it pictures.
 * Read on this Mac, never sent anywhere, and kept per connected folder. Search and Tidy
 * both use it.
 */
import fs from 'fs'
import { isVideoFile, isVisualFile } from '../../shared/mediaFiles'
import type { ImageContents } from '../../shared/types'
import { helperReadImage } from '../helper/nativeHelper'
import { getCloudAvailability } from './cloudFile'
import { listCaptures } from './history'
import { writeStateFile } from './safeFiles'
import { ensureVideoCoverImage, existingLocalThumb } from './videoCover'
import { currentWorkspace, workspaceFile } from './workspaces'

/** Room for a dense page, without letting one capture fill the file. */
const MAX_TEXT = 20_000
const SAVE_DELAY_MS = 2_000
/** Pause between captures, so a big folder never keeps the Mac busy. */
const GAP_MS = 150
/** When to try again after a capture could not be read, such as one only in iCloud. */
const RETRY_MS = 10 * 60_000

interface Store {
  root: string
  items: Map<string, ImageContents>
  saveTimer: ReturnType<typeof setTimeout> | null
}

const stores = new Map<string, Store>()
const inFlight = new Map<string, Promise<ImageContents | null>>()
const retryAt = new Map<string, number>()
let isPassRunning = false
let isPassNeeded = false

function isContents(value: unknown): value is ImageContents {
  const v = value as ImageContents | null
  return typeof v?.text === 'string' && Array.isArray(v.labels) && v.labels.every((l) => typeof l === 'string')
}

function storeFor(root: string): Store {
  const existing = stores.get(root)
  if (existing) return existing
  const items = new Map<string, ImageContents>()
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(workspaceFile('imageContents.json', root), 'utf8'))
    const saved = (parsed as { items?: unknown } | null)?.items
    for (const [key, value] of Object.entries(saved ?? {})) if (isContents(value)) items.set(key, value)
  } catch {
    // Missing or damaged. It is only a cache, so the captures are read again.
  }
  const store: Store = { root, items, saveTimer: null }
  stores.set(root, store)
  return store
}

function scheduleSave(store: Store): void {
  if (store.saveTimer) return
  store.saveTimer = setTimeout(() => {
    store.saveTimer = null
    try {
      const items = Object.fromEntries(store.items)
      writeStateFile(workspaceFile('imageContents.json', store.root), JSON.stringify({ version: 1, items }))
    } catch (err) {
      console.warn('[grabbit] could not save what is in the captures', err)
    }
  }, SAVE_DELAY_MS)
}

/** The same after a rename or move, and different once the file is edited. */
function contentKey(filePath: string): string | null {
  try {
    const { ino, size, mtimeMs } = fs.statSync(filePath)
    return `${ino}-${size}-${Math.round(mtimeMs)}`
  } catch {
    return null
  }
}

async function readFile(filePath: string): Promise<ImageContents | null> {
  // Reading a file that is only in iCloud would download it.
  const { state } = await getCloudAvailability(filePath)
  if (state !== 'local') return null
  let imagePath = filePath
  if (isVideoFile(filePath)) {
    await ensureVideoCoverImage(filePath)
    const cover = existingLocalThumb(filePath)
    if (!cover) return null
    imagePath = cover
  }
  const contents = await helperReadImage(imagePath)
  return contents && { ...contents, text: contents.text.slice(0, MAX_TEXT) }
}

/** What is in an image, or in a video's cover. Null when it can't be read right now. */
export async function readImageContents(filePath: string): Promise<ImageContents | null> {
  const key = isVisualFile(filePath) ? contentKey(filePath) : null
  if (!key) return null
  const store = storeFor(currentWorkspace())
  const known = store.items.get(key)
  if (known) return known
  const flightKey = `${store.root}\n${key}`
  const pending = inFlight.get(flightKey)
  if (pending) return pending
  const work = (async () => {
    const contents = await readFile(filePath)
    // Moved or still being written meanwhile: what was read may be half a picture.
    if (!contents || contentKey(filePath) !== key) {
      retryAt.set(key, Date.now() + RETRY_MS)
      return null
    }
    store.items.set(key, contents)
    retryAt.delete(key)
    scheduleSave(store)
    return contents
  })().finally(() => inFlight.delete(flightKey))
  inFlight.set(flightKey, work)
  return work
}

/** What was already read, by file. `unread` counts the captures still waiting for their turn. */
export function knownContents(paths: string[]): { byPath: Map<string, ImageContents>; unread: number } {
  const { items } = storeFor(currentWorkspace())
  const byPath = new Map<string, ImageContents>()
  let unread = 0
  for (const filePath of paths) {
    const key = isVisualFile(filePath) ? contentKey(filePath) : null
    if (!key) continue
    const contents = items.get(key)
    if (contents) byPath.set(filePath, contents)
    else if ((retryAt.get(key) ?? 0) <= Date.now()) unread += 1
  }
  return { byPath, unread }
}

/** Forget captures that are gone, so their text doesn't outlive them. */
function forgetMissing(root: string): void {
  if (currentWorkspace() !== root) return
  const paths = listCaptures().map((c) => c.path)
  // Nothing at all more likely means a disconnected disk than an emptied folder.
  if (paths.length === 0) return
  const present = new Set(paths.map(contentKey))
  const store = storeFor(root)
  let changed = false
  for (const key of store.items.keys()) if (!present.has(key)) changed = store.items.delete(key) || changed
  if (changed) scheduleSave(store)
}

async function runPass(): Promise<void> {
  const root = currentWorkspace()
  for (const { path: filePath } of listCaptures()) {
    if (currentWorkspace() !== root) return
    if (knownContents([filePath]).unread === 0) continue
    await readImageContents(filePath)
    await new Promise((resolve) => setTimeout(resolve, GAP_MS))
  }
  forgetMissing(root)
}

/** Read captures that are new or changed, newest first and one at a time. */
export function readNewCaptures(): void {
  isPassNeeded = true
  if (isPassRunning) return
  isPassRunning = true
  void (async () => {
    try {
      while (isPassNeeded) {
        isPassNeeded = false
        await runPass()
      }
    } catch (err) {
      console.warn('[grabbit] could not read the captures', err)
    } finally {
      isPassRunning = false
    }
  })()
}
