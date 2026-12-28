import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import { nativeImage, shell } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import type {
  CaptureKind,
  CaptureRecord,
  CreateProjectResult,
  DeleteCaptureResult,
  HistoryManifest,
  ImportImageInput,
  RestoreCaptureRequest,
  WindowSignature
} from '../../shared/types'
import { formatCaptureFilename, manifestPath, thumbsDir } from './paths'
import { resolveDestination } from './destination'
import { IMAGE_EXTS, listFilesInDestination, stableId } from './libraryBrowser'

const execFileAsync = promisify(execFile)

const MAX_ITEMS = 500
/** Short TTL so repeated getCapture / To Tidy ticks reuse one disk walk. */
const LIST_CACHE_TTL_MS = 1500

let listCache: { at: number; items: CaptureRecord[] } | null = null

export function invalidateCaptureListCache(): void {
  listCache = null
}

function emptyManifest(): HistoryManifest {
  return { version: 1, items: [] }
}

/** Apple CFAbsoluteTime (seconds since 2001-01-01) → ISO string */
function appleTimeToIso(value: unknown): string {
  if (typeof value === 'string' && value.includes('T')) return value
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Heuristic: Swift used CFAbsoluteTime (~8e8). Unix ms would be ~1e12.
    if (value > 1e12) return new Date(value).toISOString()
    if (value > 1e10) return new Date(value).toISOString() // unix ms-ish
    const appleEpochMs = Date.UTC(2001, 0, 1)
    return new Date(appleEpochMs + value * 1000).toISOString()
  }
  return new Date().toISOString()
}

function kindFromPath(filePath: string, fallback?: string): CaptureKind {
  const ext = path.extname(filePath).toLowerCase()
  if (['.m4a', '.mp3', '.wav', '.aac'].includes(ext)) return 'audio'
  if (['.mp4', '.mov', '.webm', '.m4v'].includes(ext)) return 'recording'
  if (fallback === 'recording' || fallback === 'screenshot' || fallback === 'audio') {
    return fallback
  }
  return 'screenshot'
}

interface SwiftTag {
  id?: string
  name?: string
  kind?: string
}

interface SwiftCapture {
  id?: string
  path?: string
  kind?: string
  createdAt?: number | string
  thumbnailPath?: string
  tags?: SwiftTag[]
  displayName?: string
  projectTag?: string
  customTags?: string[]
  windowSignature?: WindowSignature
}

function projectFromTags(tags: SwiftTag[] | undefined): string | undefined {
  const project = tags?.find((t) => t.kind === 'project' && t.name)
  return project?.name
}

function projectFromPath(filePath: string, destRoot: string): string | undefined {
  const resolved = path.resolve(filePath)
  const root = path.resolve(destRoot)
  if (!resolved.startsWith(root + path.sep)) return undefined
  const rel = path.relative(root, resolved)
  const parts = rel.split(path.sep)
  if (parts.length >= 2) return parts[0]
  return undefined
}

function normalizeRecord(raw: SwiftCapture, destRoot: string): CaptureRecord | null {
  if (!raw.path) return null
  const customTags =
    raw.customTags ??
    (raw.tags || [])
      .filter((t) => t.kind !== 'project' && t.name)
      .map((t) => t.name as string)

  const projectTag =
    raw.projectTag || projectFromTags(raw.tags) || projectFromPath(raw.path, destRoot)

  return {
    id: raw.id || uuidv4(),
    kind: kindFromPath(raw.path, raw.kind),
    path: raw.path,
    createdAt: appleTimeToIso(raw.createdAt),
    thumbnailPath: raw.thumbnailPath,
    projectTag,
    customTags,
    windowSignature: raw.windowSignature,
    displayName: raw.displayName || path.parse(raw.path).name
  }
}

function parseManifestFile(raw: string, destRoot: string): HistoryManifest {
  try {
    const data = JSON.parse(raw) as unknown
    // Electron format
    if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as HistoryManifest).items)) {
      const items = (data as HistoryManifest).items
        .map((item) => normalizeRecord(item as SwiftCapture, destRoot))
        .filter((x): x is CaptureRecord => Boolean(x))
      return { version: 1, items }
    }
    // Swift format: bare array
    if (Array.isArray(data)) {
      const items = data
        .map((item) => normalizeRecord(item as SwiftCapture, destRoot))
        .filter((x): x is CaptureRecord => Boolean(x))
      return { version: 1, items }
    }
  } catch {
    /* fall through */
  }
  return emptyManifest()
}

export function loadManifest(): HistoryManifest {
  const destRoot = resolveDestination()
  const p = manifestPath()
  if (!fs.existsSync(p)) return emptyManifest()
  const parsed = parseManifestFile(fs.readFileSync(p, 'utf8'), destRoot)
  return parsed
}

function saveManifest(manifest: HistoryManifest): void {
  fs.writeFileSync(manifestPath(), JSON.stringify(manifest, null, 2), 'utf8')
  invalidateCaptureListCache()
}

/** One-shot rewrite of Swift array manifest into Electron shape (keeps same path). */
function persistNormalizedIfNeeded(items: CaptureRecord[]): void {
  const p = manifestPath()
  if (!fs.existsSync(p)) return
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as unknown
    if (Array.isArray(raw)) {
      saveManifest({ version: 1, items })
    }
  } catch {
    /* ignore */
  }
}

export function listCaptures(): CaptureRecord[] {
  if (listCache && Date.now() - listCache.at < LIST_CACHE_TTL_MS) {
    return listCache.items
  }

  // Library / tray source of truth: files under the Settings destination folder.
  const fromDisk = listFilesInDestination('all')
  let items: CaptureRecord[]
  if (fromDisk.length) {
    // Disk walk has no thumbnailPath — merge manifest so To Tidy / grids can
    // show persisted covers instead of loading full video files as data URLs.
    const manifest = loadManifest()
    items = fromDisk
      .slice(0, MAX_ITEMS)
      .map((disk) => mergeDiskWithManifest(disk, manifest))
  } else {
    // Fallback: migrated Swift manifest paths that still exist
    const manifest = loadManifest()
    const existing = manifest.items.filter((item) => {
      try {
        return fs.existsSync(item.path)
      } catch {
        return false
      }
    })
    if (existing.length) persistNormalizedIfNeeded(existing)
    items = existing.slice(0, MAX_ITEMS)
  }

  listCache = { at: Date.now(), items }
  return items
}

/**
 * Library file ids are path hashes (`stableId`). Manifest rows may still carry
 * older UUID ids — match by id, path-hash of the stored path, or exact path.
 */
function findManifestIndex(manifest: HistoryManifest, id: string, filePath?: string): number {
  const byId = manifest.items.findIndex((c) => c.id === id)
  if (byId >= 0) return byId
  const byHash = manifest.items.findIndex((c) => stableId(c.path) === id)
  if (byHash >= 0) return byHash
  if (filePath) {
    const byPath = manifest.items.findIndex((c) => c.path === filePath)
    if (byPath >= 0) return byPath
  }
  return -1
}

function mergeDiskWithManifest(
  disk: CaptureRecord,
  manifest: HistoryManifest = loadManifest()
): CaptureRecord {
  const idx = findManifestIndex(manifest, disk.id, disk.path)
  if (idx < 0) return disk
  const meta = manifest.items[idx]
  const thumbnailPath = disk.thumbnailPath ?? meta.thumbnailPath
  return {
    ...disk,
    // Disk path/project win; keep classifier metadata from the manifest.
    windowSignature: disk.windowSignature ?? meta.windowSignature,
    thumbnailPath:
      thumbnailPath && fs.existsSync(thumbnailPath) ? thumbnailPath : undefined,
    customTags: disk.customTags?.length ? disk.customTags : meta.customTags,
    displayName: meta.displayName || disk.displayName,
    createdAt: meta.createdAt || disk.createdAt
  }
}

export function getCapture(id: string): CaptureRecord | undefined {
  const list = listCaptures()
  const fromDisk = list.find((c) => c.id === id)
  // listCaptures already merges manifest metadata — no second walk.
  if (fromDisk) return fromDisk

  const manifest = loadManifest()
  const idx = findManifestIndex(manifest, id)
  if (idx < 0) return undefined
  const item = manifest.items[idx]
  // Prefer live disk row when the file still exists (ids are path hashes).
  if (fs.existsSync(item.path)) {
    const liveId = stableId(item.path)
    const live = list.find((c) => c.id === liveId || c.path === item.path)
    if (live) return live
  }
  return item
}

/**
 * Persist a capture after rename/move. Always remaps `id` to `stableId(path)` so
 * callers that use folder-scan ids stay consistent. Does not re-lookup by the
 * pre-move id (that id disappears from disk the moment the file is renamed).
 */
function writeCaptureRecord(previous: CaptureRecord, patch: Partial<CaptureRecord>): CaptureRecord {
  const destRoot = resolveDestination()
  const nextPath = patch.path ?? previous.path
  const nextId = stableId(nextPath)
  const record: CaptureRecord = {
    ...normalizeRecord({ ...previous, ...patch, id: nextId, path: nextPath }, destRoot)!,
    ...patch,
    path: nextPath,
    id: nextId
  }

  const manifest = loadManifest()
  const dropIds = new Set([previous.id, stableId(previous.path), nextId])
  const dropPaths = new Set([previous.path, nextPath])
  manifest.items = [
    record,
    ...manifest.items.filter((c) => !dropIds.has(c.id) && !dropPaths.has(c.path) && stableId(c.path) !== previous.id)
  ].slice(0, MAX_ITEMS)
  saveManifest(manifest)
  return record
}

export function updateCapture(id: string, patch: Partial<CaptureRecord>): CaptureRecord | undefined {
  const previous = getCapture(id)
  if (!previous) return undefined
  return writeCaptureRecord(previous, patch)
}

/**
 * Trash folders that may hold a just-trashed file.
 * iCloud Drive uses `Mobile Documents/.Trash`, not `~/.Trash` — looking only at
 * the home Trash makes the 2nd trash/undo lose Show in Finder + Undo.
 */
function trashDirsFor(originalPath: string): string[] {
  const homeTrash = path.join(os.homedir(), '.Trash')
  const dirs: string[] = []
  const resolved = path.resolve(originalPath)
  const mobileMarker = `${path.sep}Mobile Documents${path.sep}`
  const mobileIdx = resolved.indexOf(mobileMarker)
  if (mobileIdx >= 0) {
    dirs.push(path.join(resolved.slice(0, mobileIdx), 'Mobile Documents', '.Trash'))
  }
  // Volume-local trash (external disks, some network volumes).
  const root = path.parse(resolved).root
  if (root && root !== '/') {
    dirs.push(path.join(root, '.Trashes', String(process.getuid?.() ?? '')))
  }
  dirs.push(homeTrash)
  return [...new Set(dirs)]
}

/** Snapshot Trash dir names so we can find where a file landed after trashItem. */
function trashDirSnapshot(originalPath: string): Set<string> | null {
  const names = new Set<string>()
  let any = false
  for (const trashDir of trashDirsFor(originalPath)) {
    try {
      for (const name of fs.readdirSync(trashDir)) names.add(`${trashDir}::${name}`)
      any = true
    } catch {
      /* try next */
    }
  }
  return any ? names : null
}

/** Finder conflict names use a regular space after the stem, then often U+202F before AM/PM. */
function trashNameMatches(originalPath: string, name: string): boolean {
  const base = path.basename(originalPath)
  const stem = path.parse(base).name
  if (name === base || name === stem) return true
  if (name.startsWith(`${stem} `) || name.startsWith(`${stem}.`) || name.startsWith(`${stem}\u202F`)) {
    return true
  }
  // Normalize narrow no-break spaces so "name 6.40 PM.ext" still matches.
  const normalized = name.replace(/\u202F/g, ' ')
  return (
    normalized === base ||
    normalized.startsWith(`${stem} `) ||
    normalized.startsWith(`${stem}.`)
  )
}

function resolveTrashedPath(
  originalPath: string,
  before: Set<string> | null
): string | undefined {
  const base = path.basename(originalPath)
  const matchesName = (name: string) => trashNameMatches(originalPath, name)

  const dirs = trashDirsFor(originalPath)

  if (before) {
    for (const trashDir of dirs) {
      try {
        const added = fs
          .readdirSync(trashDir)
          .filter((name) => !before.has(`${trashDir}::${name}`))
        const match =
          added.find((n) => n === base) ??
          (added.length === 1 ? added[0] : undefined) ??
          added.find(matchesName)
        if (match) return path.join(trashDir, match)
      } catch {
        /* try next dir */
      }
    }
  }

  // Snapshot miss / delayed iCloud trash — pick the newest matching Trash item.
  const matches: { full: string; mtime: number }[] = []
  for (const trashDir of dirs) {
    try {
      for (const name of fs.readdirSync(trashDir)) {
        if (!matchesName(name)) continue
        const full = path.join(trashDir, name)
        try {
          matches.push({ full, mtime: fs.statSync(full).mtimeMs })
        } catch {
          /* skip */
        }
      }
    } catch {
      /* try next */
    }
  }
  matches.sort((a, b) => b.mtime - a.mtime)
  if (matches[0]) return matches[0].full

  for (const trashDir of dirs) {
    const guess = path.join(trashDir, base)
    if (fs.existsSync(guess)) return guess
  }
  return undefined
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms))
}

/**
 * Ask Finder for a just-trashed item path when ~/.Trash listing is incomplete.
 * Prefer the newest match — repeat trash/undo leaves older same-stem leftovers.
 */
async function findTrashedPathViaFinder(originalPath: string): Promise<string | undefined> {
  const base = path.basename(originalPath)
  const stem = path.parse(base).name
  try {
    const { stdout } = await execFileAsync('osascript', [
      '-e',
      [
        'tell application "Finder"',
        `set hits to every item of trash whose name is ${JSON.stringify(base)} or name starts with ${JSON.stringify(`${stem} `)} or name starts with ${JSON.stringify(`${stem}.`)} or name starts with ${JSON.stringify(`${stem}\u202F`)}`,
        'set hitCount to count of hits',
        'if hitCount is 0 then return ""',
        'if hitCount is 1 then return POSIX path of (item 1 of hits as alias)',
        'set best to item 1 of hits',
        'set bestDate to modification date of best',
        'repeat with i from 2 to hitCount',
        '  set candidate to item i of hits',
        '  set candidateDate to modification date of candidate',
        '  if candidateDate > bestDate then',
        '    set best to candidate',
        '    set bestDate to candidateDate',
        '  end if',
        'end repeat',
        'return POSIX path of (best as alias)',
        'end tell'
      ].join('\n')
    ])
    const found = stdout.trim()
    if (found && fs.existsSync(found)) return found
  } catch {
    /* ignore */
  }
  return undefined
}

/** Resolve Trash path for undo — newest same-stem match wins over stale leftovers. */
async function resolveTrashPathForRestore(
  originalPath: string,
  hintedPath?: string
): Promise<string | undefined> {
  const newest =
    resolveTrashedPath(originalPath, null) ?? (await findTrashedPathViaFinder(originalPath))
  if (hintedPath && fs.existsSync(hintedPath)) {
    if (!newest || newest === hintedPath) return hintedPath
    // Prior copy-restore can leave an older Trash twin; prefer the just-trashed file.
    try {
      const hintM = fs.statSync(hintedPath).mtimeMs
      const newM = fs.statSync(newest).mtimeMs
      return newM >= hintM ? newest : hintedPath
    } catch {
      return hintedPath
    }
  }
  return newest
}

/**
 * Finder delete returns the Trash item URL. Prefer this over shell.trashItem —
 * repeat undo/trash leaves same-stem leftovers, and basename guessing then misses
 * the just-trashed "name 6.33.35 PM.ext" file (no Show in Finder / Undo fails).
 *
 * `delete` often returns a list; casting the whole result `as alias` throws after
 * the file is already trashed — handle list/item forms explicitly.
 */
async function trashViaFinder(resolved: string): Promise<string | undefined> {
  const { stdout } = await execFileAsync('osascript', [
    '-e',
    [
      'tell application "Finder"',
      `set deletedItems to delete (POSIX file ${JSON.stringify(resolved)} as alias)`,
      'try',
      '  return POSIX path of (deletedItems as alias)',
      'on error',
      '  try',
      '    return POSIX path of (item 1 of deletedItems as alias)',
      '  on error',
      '    return ""',
      '  end try',
      'end try',
      'end tell'
    ].join('\n')
  ])
  const fromFinder = stdout.trim()
  if (fromFinder && fs.existsSync(fromFinder)) return fromFinder
  return fromFinder || undefined
}

/** Permanently remove a Trash item (delete of something already in Trash). */
async function permanentlyDeleteTrashItem(trashPath: string): Promise<void> {
  if (!trashPath || !fs.existsSync(trashPath)) return
  try {
    await execFileAsync('osascript', [
      '-e',
      `tell application "Finder" to delete (POSIX file ${JSON.stringify(trashPath)} as alias)`
    ])
  } catch {
    try {
      fs.unlinkSync(trashPath)
    } catch {
      /* leftover can remain */
    }
  }
}

/** Move a Trash item back to dest via Finder (avoids TCC rename failures). */
async function restoreViaFinder(trashPath: string, dest: string): Promise<boolean> {
  const destDir = path.dirname(dest)
  const landed = path.join(destDir, path.basename(trashPath))
  try {
    await execFileAsync('osascript', [
      '-e',
      [
        'tell application "Finder"',
        `move (POSIX file ${JSON.stringify(trashPath)} as alias) to (POSIX file ${JSON.stringify(destDir)} as alias)`,
        'end tell'
      ].join('\n')
    ])
  } catch {
    return false
  }
  if (fs.existsSync(dest)) return true
  if (landed !== dest && fs.existsSync(landed)) {
    try {
      fs.renameSync(landed, dest)
      return true
    } catch {
      try {
        fs.copyFileSync(landed, dest)
        fs.unlinkSync(landed)
        return fs.existsSync(dest)
      } catch {
        return false
      }
    }
  }
  return false
}

async function resolveAfterTrash(
  resolved: string,
  before: Set<string> | null,
  hinted?: string
): Promise<string | undefined> {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (hinted && fs.existsSync(hinted)) return hinted
    const hit =
      resolveTrashedPath(resolved, before) ?? (await findTrashedPathViaFinder(resolved))
    if (hit) return hit
    await sleep(40 * (attempt + 1))
  }
  if (hinted) return hinted
  return (
    (await findTrashedPathViaFinder(resolved)) ?? resolveTrashedPath(resolved, before)
  )
}

/**
 * Move a file to Finder Trash. Never unlink.
 * Returns the path inside Trash when we can resolve it (for undo / reveal).
 */
async function moveToTrash(filePath: string): Promise<string | undefined> {
  const resolved = path.resolve(filePath)
  if (!fs.existsSync(resolved)) return undefined

  // Snapshot before any trash attempt so conflict-renamed items are discoverable
  // when Finder's return value is missing / unlistable.
  const before = trashDirSnapshot(resolved)

  // Primary: Finder returns the exact Trash URL (handles "name 2.ext" conflict names).
  try {
    const fromFinder = await trashViaFinder(resolved)
    if (!fs.existsSync(resolved)) {
      return await resolveAfterTrash(resolved, before, fromFinder)
    }
  } catch {
    // Delete often already succeeded before AppleScript failed to coerce the result.
    if (!fs.existsSync(resolved)) {
      return await resolveAfterTrash(resolved, before)
    }
  }

  await shell.trashItem(resolved)

  if (fs.existsSync(resolved)) {
    throw new Error(`File still present after trash: ${resolved}`)
  }

  return await resolveAfterTrash(resolved, before)
}

/** Reveal a just-trashed capture in Finder, re-resolving when the hint is stale. */
export async function revealTrashedCapture(
  originalPath: string,
  hintedPath?: string
): Promise<boolean> {
  const trashPath = await resolveTrashPathForRestore(originalPath, hintedPath)
  if (!trashPath || !fs.existsSync(trashPath)) return false
  shell.showItemInFolder(trashPath)
  return true
}

export async function deleteCapture(id: string): Promise<DeleteCaptureResult> {
  const item = getCapture(id)
  if (!item) return { ok: false }
  let trashPath: string | undefined
  let thumbnailTrashPath: string | undefined
  try {
    trashPath = await moveToTrash(item.path)
    if (item.thumbnailPath) {
      try {
        thumbnailTrashPath = await moveToTrash(item.thumbnailPath)
      } catch {
        /* thumbnail is disposable cache — ignore */
      }
    }
  } catch (err) {
    console.error('[grabbit] move to trash failed', item.path, err)
    return { ok: false }
  }
  const manifest = loadManifest()
  manifest.items = manifest.items.filter((c) => c.id !== id && c.path !== item.path)
  saveManifest(manifest)
  return { ok: true, record: item, trashPath, thumbnailTrashPath }
}

function commitRestoredCapture(record: CaptureRecord, thumbnailPath?: string): CaptureRecord {
  const dest = path.resolve(record.path)
  const restored: CaptureRecord = {
    ...record,
    id: stableId(dest),
    path: dest,
    thumbnailPath
  }
  const manifest = loadManifest()
  manifest.items = [
    restored,
    ...manifest.items.filter((c) => c.id !== restored.id && c.path !== restored.path)
  ].slice(0, MAX_ITEMS)
  saveManifest(manifest)
  return restored
}

/** Put a trashed capture back at its original path and re-add to the manifest. */
export async function restoreCapture(req: RestoreCaptureRequest): Promise<CaptureRecord | null> {
  const { record, thumbnailTrashPath } = req
  const dest = path.resolve(record.path)
  fs.mkdirSync(path.dirname(dest), { recursive: true })

  const trashPath = await resolveTrashPathForRestore(record.path, req.trashPath)

  // Already back on disk (iCloud race, prior copy-restore, or Put Back) — treat as
  // success so Undo isn't a silent no-op. Leave any Trash twin alone.
  if (fs.existsSync(dest)) {
    let thumbnailPath = record.thumbnailPath
    if (thumbnailPath && !fs.existsSync(thumbnailPath)) thumbnailPath = undefined
    return commitRestoredCapture(record, thumbnailPath)
  }

  if (!trashPath || !fs.existsSync(trashPath)) return null

  let restoredOk = false
  try {
    fs.renameSync(trashPath, dest)
    restoredOk = fs.existsSync(dest)
  } catch {
    // Trash often blocks rename/unlink (TCC). Prefer Finder move; else copy + permanent delete.
    restoredOk = await restoreViaFinder(trashPath, dest)
    if (!restoredOk) {
      try {
        fs.copyFileSync(trashPath, dest)
        restoredOk = fs.existsSync(dest)
        if (restoredOk) await permanentlyDeleteTrashItem(trashPath)
      } catch {
        restoredOk = false
      }
    }
  }

  if (!restoredOk) return null

  let thumbnailPath = record.thumbnailPath
  if (thumbnailTrashPath && record.thumbnailPath && fs.existsSync(thumbnailTrashPath)) {
    try {
      fs.mkdirSync(path.dirname(record.thumbnailPath), { recursive: true })
      if (!fs.existsSync(record.thumbnailPath)) {
        const thumbOk =
          (await restoreViaFinder(thumbnailTrashPath, record.thumbnailPath)) ||
          (() => {
            try {
              fs.renameSync(thumbnailTrashPath, record.thumbnailPath)
              return true
            } catch {
              try {
                fs.copyFileSync(thumbnailTrashPath, record.thumbnailPath)
                void permanentlyDeleteTrashItem(thumbnailTrashPath)
                return fs.existsSync(record.thumbnailPath)
              } catch {
                return false
              }
            }
          })()
        if (!thumbOk) thumbnailPath = undefined
      }
    } catch {
      thumbnailPath = undefined
    }
  } else if (record.thumbnailPath && !fs.existsSync(record.thumbnailPath)) {
    thumbnailPath = undefined
  }

  return commitRestoredCapture(record, thumbnailPath)
}

export { resolveDestination }

export function addCaptureFile(opts: {
  kind: CaptureKind
  sourcePath: string
  windowSignature?: WindowSignature
  projectTag?: string
  displayName?: string
  /** Optional still (PNG) used as the recording cover / To Tidy thumb. */
  thumbnailSourcePath?: string
}): CaptureRecord {
  const destRoot = resolveDestination()
  const projectDir = opts.projectTag ? path.join(destRoot, opts.projectTag) : destRoot
  fs.mkdirSync(projectDir, { recursive: true })

  const filename = opts.displayName ?? formatCaptureFilename(opts.kind)
  const destPath = path.join(projectDir, filename)
  fs.copyFileSync(opts.sourcePath, destPath)

  let thumbnailPath: string | undefined
  if (opts.kind === 'screenshot') {
    thumbnailPath = path.join(thumbsDir(), `${path.parse(filename).name}.png`)
    try {
      fs.copyFileSync(destPath, thumbnailPath)
    } catch {
      thumbnailPath = undefined
    }
  } else if (
    opts.kind === 'recording' &&
    opts.thumbnailSourcePath &&
    fs.existsSync(opts.thumbnailSourcePath)
  ) {
    thumbnailPath = path.join(thumbsDir(), `${path.parse(filename).name}.png`)
    try {
      fs.mkdirSync(thumbsDir(), { recursive: true })
      fs.copyFileSync(opts.thumbnailSourcePath, thumbnailPath)
    } catch {
      thumbnailPath = undefined
    }
  }

  const record: CaptureRecord = {
    id: stableId(destPath),
    kind: opts.kind,
    path: destPath,
    createdAt: new Date().toISOString(),
    thumbnailPath,
    projectTag: opts.projectTag,
    customTags: [],
    windowSignature: opts.windowSignature,
    displayName: path.parse(filename).name
  }

  const manifest = loadManifest()
  manifest.items = [
    record,
    ...manifest.items.filter((c) => c.id !== record.id && c.path !== record.path)
  ].slice(0, MAX_ITEMS)
  saveManifest(manifest)
  return record
}

/** Prefer an unused path in `dir` when `basename` already exists. */
function uniquePathInDir(dir: string, basename: string): string {
  const candidate = path.join(dir, basename)
  if (!fs.existsSync(candidate)) return candidate
  const parsed = path.parse(basename)
  let i = 2
  while (true) {
    const next = path.join(dir, `${parsed.name} ${i}${parsed.ext}`)
    if (!fs.existsSync(next)) return next
    i += 1
  }
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/tiff': '.tiff',
  'image/heic': '.heic',
  'image/heif': '.heic',
  'image/bmp': '.bmp'
}

function sanitizeImportFilename(rawName: string | undefined, mimeType?: string): string | null {
  const base = path.basename((rawName || '').trim()).replace(/[\\/?:*|"<>]/g, '-').trim()
  const cleaned = base.replace(/^\.+/, '').trim()
  const ext = path.extname(cleaned).toLowerCase()
  const stem = cleaned ? path.parse(cleaned).name.trim() : ''
  if (ext && IMAGE_EXTS.has(ext)) {
    return `${stem || path.parse(formatCaptureFilename('screenshot')).name}${ext}`
  }
  const fromMime = mimeType ? MIME_TO_EXT[mimeType.toLowerCase().split(';')[0].trim()] : undefined
  if (!fromMime) return null
  return `${stem || path.parse(formatCaptureFilename('screenshot')).name}${fromMime}`
}

function writeImportedThumb(destPath: string): string | undefined {
  try {
    const image = nativeImage.createFromPath(destPath)
    if (image.isEmpty()) return undefined
    const { width, height } = image.getSize()
    const maxEdge = 512
    const scaled =
      width > maxEdge || height > maxEdge
        ? image.resize({
            width: width >= height ? maxEdge : undefined,
            height: height > width ? maxEdge : undefined,
            quality: 'better'
          })
        : image
    const thumbPath = path.join(thumbsDir(), `${path.parse(destPath).name}.png`)
    fs.writeFileSync(thumbPath, scaled.toPNG())
    return thumbPath
  } catch {
    return undefined
  }
}

/**
 * Copy dragged/dropped images into the library root (unfiled, so they enter To Tidy).
 * Always uses a unique filename so existing files — including the source itself — are untouched.
 */
export function importImageFiles(items: ImportImageInput[]): CaptureRecord[] {
  const destRoot = resolveDestination()
  fs.mkdirSync(destRoot, { recursive: true })

  const imported: CaptureRecord[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    try {
      let destPath: string | null = null
      if ('path' in item && typeof item.path === 'string' && item.path.trim()) {
        const resolved = path.resolve(item.path)
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) continue
        const ext = path.extname(resolved).toLowerCase()
        if (!IMAGE_EXTS.has(ext)) continue
        const filename = path.basename(resolved)
        destPath = uniquePathInDir(destRoot, filename)
        fs.copyFileSync(resolved, destPath)
      } else if ('bytes' in item && ArrayBuffer.isView(item.bytes)) {
        const buf = Buffer.from(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
        if (buf.length === 0) continue
        const filename = sanitizeImportFilename(item.name, item.mimeType)
        if (!filename) continue
        destPath = uniquePathInDir(destRoot, filename)
        fs.writeFileSync(destPath, buf)
      }

      if (!destPath) continue
      const importedAt = new Date()
      try {
        // copyFileSync preserves the source file's old mtime on macOS; stamp the
        // copy with the import time so it surfaces as the latest activity.
        fs.utimesSync(destPath, importedAt, importedAt)
      } catch {
        /* ignore timestamp errors */
      }
      const thumbnailPath = writeImportedThumb(destPath)
      imported.push({
        id: stableId(destPath),
        kind: 'screenshot',
        path: destPath,
        createdAt: importedAt.toISOString(),
        thumbnailPath,
        projectTag: undefined,
        customTags: [],
        displayName: path.parse(destPath).name
      })
    } catch (err) {
      console.warn('[grabbit] import image failed', err)
    }
  }

  if (imported.length === 0) return []

  const manifest = loadManifest()
  const dropIds = new Set(imported.map((r) => r.id))
  const dropPaths = new Set(imported.map((r) => r.path))
  manifest.items = [
    ...imported,
    ...manifest.items.filter((c) => !dropIds.has(c.id) && !dropPaths.has(c.path))
  ].slice(0, MAX_ITEMS)
  saveManifest(manifest)
  return imported
}

export function moveCaptureToProject(id: string, projectTag: string | undefined): CaptureRecord | undefined {
  const item = getCapture(id)
  if (!item) return undefined
  const destRoot = resolveDestination()
  const projectDir = projectTag ? path.join(destRoot, projectTag) : destRoot
  fs.mkdirSync(projectDir, { recursive: true })
  const basename = path.basename(item.path)
  // Same folder no-op keeps the path; otherwise avoid clobbering an existing file.
  const newPath =
    path.resolve(path.dirname(item.path)) === path.resolve(projectDir)
      ? path.join(projectDir, basename)
      : uniquePathInDir(projectDir, basename)
  if (item.path !== newPath) {
    fs.renameSync(item.path, newPath)
    if (!projectTag && item.projectTag) {
      const movedAt = new Date()
      try {
        fs.utimesSync(newPath, movedAt, movedAt)
      } catch {
        /* ignore timestamp errors */
      }
      return writeCaptureRecord(item, { path: newPath, projectTag, createdAt: movedAt.toISOString() })
    }
  }
  // Write from the known pre-move record — do not re-query by the old path-hash id.
  return writeCaptureRecord(item, { path: newPath, projectTag })
}

export function renameCaptureFile(id: string, newBaseName: string): CaptureRecord | undefined {
  const item = getCapture(id)
  if (!item) return undefined
  const ext = path.extname(item.path)
  const safe = newBaseName.replace(/[\\/?:*|"<>]/g, '-').trim() || 'Grabbit'
  const dir = path.dirname(item.path)
  let newPath = path.join(dir, `${safe}${ext}`)
  if (item.path !== newPath) {
    // renameSync replaces an existing file, so pick a free name instead. A change
    // of letter case alone points at this same file and is fine.
    const caseOnly = item.path.toLowerCase() === newPath.toLowerCase()
    if (!caseOnly) newPath = uniquePathInDir(dir, `${safe}${ext}`)
    fs.renameSync(item.path, newPath)
  }
  return writeCaptureRecord(item, { path: newPath, displayName: path.basename(newPath, ext) })
}

export function sanitizeProjectFolderName(raw: string): string | null {
  const cleaned = raw.replace(/[\\/:]+/g, '-').replace(/\s+/g, ' ').trim()
  if (!cleaned || cleaned.startsWith('.') || cleaned.toLowerCase() === 'none') return null
  return cleaned.slice(0, 120)
}

function sameFolderName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0
}

function collectMediaPaths(dir: string, depth = 0): string[] {
  if (depth > 8) return []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...collectMediaPaths(full, depth + 1))
      continue
    }
    if (entry.isFile()) out.push(full)
  }
  return out
}

/** Create an empty project folder under the destination root. */
export function createProject(rawName: string): CreateProjectResult {
  const name = sanitizeProjectFolderName(rawName)
  if (!name) return { ok: false, reason: 'invalid' }
  const destRoot = resolveDestination()
  try {
    fs.mkdirSync(destRoot, { recursive: true })
    fs.mkdirSync(path.join(destRoot, name))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, reason: 'exists' }
    console.error('[grabbit] create project failed', name, err)
    return { ok: false, reason: 'failed' }
  }
  return { ok: true, name }
}

export type RenameProjectResult =
  | { ok: false }
  | { ok: true; from: string; to: string; remaps: Array<{ fromId: string; toId: string }> }

export type MergeProjectResult =
  | { ok: false }
  | { ok: true; from: string; to: string; remaps: Array<{ fromId: string; toId: string }> }

/** True when a folder still holds a file. Finder's own .DS_Store does not count. */
function hasLeftoverFiles(dir: string): boolean {
  return fs.readdirSync(dir, { withFileTypes: true }).some((entry) =>
    entry.isDirectory()
      ? hasLeftoverFiles(path.join(dir, entry.name))
      : entry.name !== '.DS_Store'
  )
}

/**
 * Merge project folder `from` into `to`: move captures into the target folder,
 * rewrite tags/paths, then remove the source folder. Files that were not moved, such as
 * hidden ones, go to the Trash with it.
 */
export async function mergeProjects(
  fromName: string,
  toName: string
): Promise<MergeProjectResult> {
  const from = sanitizeProjectFolderName(fromName)
  const to = sanitizeProjectFolderName(toName)
  if (!from || !to) return { ok: false }
  if (sameFolderName(from, to)) return { ok: false }

  const destRoot = resolveDestination()
  const oldDir = path.join(destRoot, from)
  const newDir = path.join(destRoot, to)
  const oldResolved = path.resolve(oldDir)
  const oldPrefix = oldResolved + path.sep
  const oldExists = fs.existsSync(oldDir)

  try {
    fs.mkdirSync(newDir, { recursive: true })
  } catch {
    return { ok: false }
  }

  const remaps: Array<{ fromId: string; toId: string }> = []
  const pathRemap = new Map<string, string>()

  const moveFileIntoTarget = (oldPath: string): string | null => {
    const resolved = path.resolve(oldPath)
    const existing = pathRemap.get(resolved)
    if (existing) return existing
    if (!fs.existsSync(oldPath)) return null
    const destPath = uniquePathInDir(newDir, path.basename(oldPath))
    try {
      if (resolved !== path.resolve(destPath)) fs.renameSync(oldPath, destPath)
    } catch {
      return null
    }
    pathRemap.set(resolved, destPath)
    const fromId = stableId(oldPath)
    const toId = stableId(destPath)
    if (fromId !== toId) remaps.push({ fromId, toId })
    return destPath
  }

  if (oldExists) {
    for (const oldPath of collectMediaPaths(oldDir)) {
      if (!moveFileIntoTarget(oldPath)) return { ok: false }
    }
  }

  const manifest = loadManifest()
  let changed = false
  for (let i = 0; i < manifest.items.length; i++) {
    const item = manifest.items[i]
    const itemPath = path.resolve(item.path)
    const underOld = itemPath === oldResolved || itemPath.startsWith(oldPrefix)
    const tagged = item.projectTag != null && sameFolderName(item.projectTag, from)
    if (!underOld && !tagged) continue

    let nextPath = pathRemap.get(itemPath)
    if (!nextPath && fs.existsSync(item.path)) {
      nextPath = moveFileIntoTarget(item.path) ?? undefined
    }
    if (!nextPath) {
      // File already moved or missing — keep basename under target for the record.
      nextPath = pathRemap.get(itemPath) ?? path.join(newDir, path.basename(item.path))
    }

    const fromId = item.id
    const toId = stableId(nextPath)
    if (fromId !== toId && !remaps.some((r) => r.fromId === fromId)) {
      remaps.push({ fromId, toId })
    }
    manifest.items[i] = {
      ...item,
      path: nextPath,
      projectTag: to,
      id: toId
    }
    changed = true
  }
  if (changed) saveManifest(manifest)
  else invalidateCaptureListCache()

  if (oldExists) {
    try {
      if (hasLeftoverFiles(oldDir)) await moveToTrash(oldDir)
      else fs.rmSync(oldDir, { recursive: true, force: true })
    } catch (err) {
      // Leave the folder where it is rather than lose what is in it.
      console.warn('[grabbit] merged folder was not removed', oldDir, err)
    }
  }

  return { ok: true, from, to, remaps }
}

/** Rename a project folder under the destination root and rewrite matching paths/tags. */
export function renameProject(fromName: string, toRawName: string): RenameProjectResult {
  const from = sanitizeProjectFolderName(fromName)
  const to = sanitizeProjectFolderName(toRawName)
  if (!from || !to) return { ok: false }
  if (from === to) return { ok: true, from, to, remaps: [] }

  const destRoot = resolveDestination()
  const oldDir = path.join(destRoot, from)
  const newDir = path.join(destRoot, to)
  const caseOnly = sameFolderName(from, to)
  const oldExists = fs.existsSync(oldDir)
  const newExists = fs.existsSync(newDir)

  if (oldExists) {
    if (newExists && !caseOnly) return { ok: false }
    try {
      if (caseOnly) {
        const tempDir = path.join(destRoot, `.${uuidv4()}`)
        fs.renameSync(oldDir, tempDir)
        fs.renameSync(tempDir, newDir)
      } else {
        fs.renameSync(oldDir, newDir)
      }
    } catch {
      return { ok: false }
    }
  } else if (newExists && !caseOnly) {
    return { ok: false }
  }

  const remaps: Array<{ fromId: string; toId: string }> = []
  const oldResolved = path.resolve(oldDir)
  const newResolved = path.resolve(newDir)
  const oldPrefix = oldResolved + path.sep

  if (fs.existsSync(newDir)) {
    for (const newPath of collectMediaPaths(newDir)) {
      const rel = path.relative(newResolved, newPath)
      const oldPath = path.join(oldResolved, rel)
      const fromId = stableId(oldPath)
      const toId = stableId(newPath)
      if (fromId !== toId) remaps.push({ fromId, toId })
    }
  }

  const manifest = loadManifest()
  let changed = false
  for (let i = 0; i < manifest.items.length; i++) {
    const item = manifest.items[i]
    const itemPath = path.resolve(item.path)
    const underOld =
      itemPath === oldResolved ||
      itemPath.startsWith(oldPrefix) ||
      (item.projectTag != null && sameFolderName(item.projectTag, from))
    if (!underOld) continue
    const nextPath =
      itemPath === oldResolved || itemPath.startsWith(oldPrefix)
        ? newResolved + itemPath.slice(oldResolved.length)
        : item.path
    manifest.items[i] = {
      ...item,
      path: nextPath,
      projectTag: to,
      id: stableId(nextPath)
    }
    changed = true
  }
  if (changed) saveManifest(manifest)

  return { ok: true, from, to, remaps }
}

export type DeleteProjectResult =
  | { ok: false }
  | { ok: true; name: string; removedIds: string[] }

/** Move a project folder (and its captures) to Finder Trash. */
export async function deleteProject(name: string): Promise<DeleteProjectResult> {
  const project = sanitizeProjectFolderName(name)
  if (!project) return { ok: false }

  const destRoot = resolveDestination()
  const projectDir = path.join(destRoot, project)
  if (!fs.existsSync(projectDir)) {
    // Folder already gone — still drop any tag-only leftovers from the options list.
    return { ok: true, name: project, removedIds: [] }
  }

  const mediaPaths = collectMediaPaths(projectDir)
  const removedIds = mediaPaths.map((p) => stableId(p))
  const pathSet = new Set(mediaPaths.map((p) => path.resolve(p)))

  try {
    await moveToTrash(projectDir)
  } catch (err) {
    console.error('[grabbit] delete project failed', projectDir, err)
    return { ok: false }
  }

  const manifest = loadManifest()
  const next = manifest.items.filter((item) => {
    if (pathSet.has(path.resolve(item.path))) return false
    if (item.projectTag && sameFolderName(item.projectTag, project)) return false
    return true
  })
  if (next.length !== manifest.items.length) {
    saveManifest({ ...manifest, items: next })
  }

  return { ok: true, name: project, removedIds }
}
