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
  FinderChanges,
  HistoryManifest,
  ImportImageInput,
  RestoreCaptureRequest,
  WindowSignature
} from '../../shared/types'
import { dropSharedCovers } from './covers'
import { coverPathFor, formatCaptureFilename, thumbsDir, unsavedDir } from './paths'
import { resolveDestination } from './destination'
import { workspaceFile } from './workspaces'
import { isInsideFolder } from './workspaceState'
import { IMAGE_EXTS } from '../../shared/mediaFiles'
import { listFilesInDestination, listProjectFolders, stableId } from './libraryBrowser'
import { fileKey, findMoves, type FileKeys, type FileMove } from './finderMoves'
import {
  assertMayTrash,
  copyCover,
  copyToNewFile,
  isCaseChange,
  isTaken,
  isTrashNameFor,
  moveFile,
  uniquePathInDir,
  writeNewFile,
  writeStateFile
} from './safeFiles'
import { existingLocalThumb } from './videoCover'
import { helperTrash } from '../helper/nativeHelper'

const execFileAsync = promisify(execFile)

/** Saved details, such as custom covers. Captures themselves come from disk, without a limit. */
const MAX_ITEMS = 500
/** Short TTL so repeated getCapture / To Tidy ticks reuse one disk walk. */
const LIST_CACHE_TTL_MS = 1500

let listCache: { at: number; root: string; items: CaptureRecord[] } | null = null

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

/** A manifest that could not be read. Kept aside before the next save replaces it. */
let damagedManifest: string | null = null

function isJson(raw: string): boolean {
  try {
    JSON.parse(raw)
    return true
  } catch {
    return false
  }
}

export function loadManifest(): HistoryManifest {
  const destRoot = resolveDestination()
  const p = workspaceFile('manifest.json')
  if (!fs.existsSync(p)) return emptyManifest()
  const raw = fs.readFileSync(p, 'utf8')
  if (!isJson(raw)) damagedManifest = p
  return parseManifestFile(raw, destRoot)
}

function saveManifest(manifest: HistoryManifest): void {
  const p = workspaceFile('manifest.json')
  if (damagedManifest === p) {
    copyToNewFile(p, uniquePathInDir(path.dirname(p), 'manifest.damaged.json'))
    damagedManifest = null
  }
  writeStateFile(p, JSON.stringify(manifest, null, 2))
  invalidateCaptureListCache()
}

/** Run at launch, before anything reads the manifest: undo covers shared by older versions. */
export function repairSharedCovers(): void {
  try {
    const manifest = loadManifest()
    const items = dropSharedCovers(manifest.items)
    if (items) saveManifest({ ...manifest, items })
  } catch (err) {
    console.warn('[grabbit] could not repair shared covers', err)
  }
}

/** Where each capture and project folder was the last time the folder was read. */
interface KnownFiles {
  captures: FileKeys
  projects: FileKeys
}

let known: { file: string; json: string; files: KnownFiles } | null = null
/** Where Grabbit itself moved something since then. The code that moved it handles the rest. */
const ownMoves = new Set<string>()
let onFollowed: ((changes: FinderChanges) => void) | null = null

/** Called when captures or projects turn out to have been moved or renamed in Finder. */
export function onFinderChanges(listener: (changes: FinderChanges) => void): void {
  onFollowed = listener
}

function readKnownFiles(file: string): KnownFiles {
  if (known?.file === file) return known.files
  try {
    const { captures, projects } = JSON.parse(fs.readFileSync(file, 'utf8')) as KnownFiles
    if (captures && projects) return { captures, projects }
  } catch {
    /* first run, or damaged: start over from what is there now */
  }
  return { captures: {}, projects: {} }
}

function projectFolderKeys(root: string): FileKeys {
  const keys: FileKeys = {}
  for (const name of listProjectFolders()) {
    const dir = path.join(root, name)
    try {
      keys[dir] = fileKey(fs.statSync(dir))
    } catch {
      /* gone again */
    }
  }
  return keys
}

/** Point the saved details of moved captures at their new paths. Finder's name and folder win. */
function followInManifest(moves: FileMove[], root: string): void {
  if (moves.length === 0) return
  const manifest = loadManifest()
  const newPaths = new Map(moves.map(({ from, to }) => [from, to]))
  if (!manifest.items.some((c) => newPaths.has(c.path))) return
  const taken = new Set(moves.map(({ to }) => to))
  manifest.items = manifest.items
    .filter((c) => !taken.has(c.path))
    .map((c) => {
      const to = newPaths.get(c.path)
      if (!to) return c
      const projectTag = projectFromPath(to, root)
      return { ...c, id: stableId(to), path: to, projectTag, displayName: path.parse(to).name }
    })
  saveManifest(manifest)
}

/** Compare the folder with how it was last seen, and carry over what was moved in Finder. */
function followFinder(captures: FileKeys, root: string): FinderChanges | null {
  const file = workspaceFile('files.json')
  const before = readKnownFiles(file)
  const files: KnownFiles = { captures, projects: projectFolderKeys(root) }
  const isFinders = ({ to }: FileMove): boolean => !ownMoves.has(to)
  const moved = findMoves(before.captures, files.captures).filter(isFinders)
  const projects = findMoves(before.projects, files.projects).filter(isFinders)

  followInManifest(moved, root)
  const json = JSON.stringify(files)
  if (known?.file !== file || known.json !== json) writeStateFile(file, json)
  known = { file, json, files }
  ownMoves.clear()

  if (moved.length === 0 && projects.length === 0) return null
  return {
    captures: moved.map(({ from, to }) => ({
      fromId: stableId(from),
      toId: stableId(to),
      path: to,
      displayName: path.parse(to).name,
      projectTag: projectFromPath(to, root)
    })),
    projects: projects.map(({ from, to }) => ({ from: path.basename(from), to: path.basename(to) }))
  }
}

export function listCaptures(): CaptureRecord[] {
  const root = resolveDestination()
  if (listCache?.root === root && Date.now() - listCache.at < LIST_CACHE_TTL_MS) {
    return listCache.items
  }

  // Only files under the folder in use, so an empty one never shows another's.
  // Disk walk has no thumbnailPath — merge manifest so To Tidy / grids can
  // show persisted covers instead of loading full video files as data URLs.
  const keys: FileKeys = {}
  const fromDisk = listFilesInDestination('all', keys)
  let followed: FinderChanges | null = null
  try {
    followed = followFinder(keys, root)
  } catch (err) {
    console.warn('[grabbit] could not follow changes made in Finder', err)
  }
  const manifest = fromDisk.length ? loadManifest() : emptyManifest()
  const details = detailsLookup(manifest)
  const items = fromDisk.map((disk) => mergeDiskWithManifest(disk, details(disk)))

  listCache = { at: Date.now(), root, items }
  if (followed) onFollowed?.(followed)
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

/** Finds what findManifestIndex does, for a whole list of files without searching each time. */
function detailsLookup(
  manifest: HistoryManifest
): (disk: CaptureRecord) => CaptureRecord | undefined {
  const byId = new Map<string, CaptureRecord>()
  const byPath = new Map<string, CaptureRecord>()
  // Backwards, so the first of several wins.
  for (const item of manifest.items.slice().reverse()) {
    byId.set(item.id, item)
    byPath.set(item.path, item)
  }
  // A path hash matches exactly when the path does.
  return ({ id, path: filePath }) => byId.get(id) ?? byPath.get(filePath)
}

function mergeDiskWithManifest(disk: CaptureRecord, meta: CaptureRecord | undefined): CaptureRecord {
  const thumbnailPath = existingLocalThumb(
    disk.path,
    disk.thumbnailPath ?? meta?.thumbnailPath
  )
  if (!meta) {
    return thumbnailPath ? { ...disk, thumbnailPath } : disk
  }
  return {
    ...disk,
    // Disk path/project win; keep classifier metadata from the manifest.
    windowSignature: disk.windowSignature ?? meta.windowSignature,
    thumbnailPath,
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
  if (nextPath !== previous.path) ownMoves.add(nextPath)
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

function resolveTrashedPath(
  originalPath: string,
  before: Set<string> | null
): string | undefined {
  const base = path.basename(originalPath)
  const matchesName = (name: string) => isTrashNameFor(originalPath, name)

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

/** Where a trashed file is now. The path noted when it was trashed wins over a search by name. */
async function resolveTrashPathForRestore(
  originalPath: string,
  hintedPath?: string
): Promise<string | undefined> {
  if (hintedPath && fs.existsSync(hintedPath)) return hintedPath
  // Last resort: scripting Finder makes macOS ask for Automation access.
  return resolveTrashedPath(originalPath, null) ?? (await findTrashedPathViaFinder(originalPath))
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
      moveFile(landed, dest)
      return true
    } catch {
      return false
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
    const hit = resolveTrashedPath(resolved, before)
    if (hit) return hit
    await sleep(40 * (attempt + 1))
  }
  return hinted
}

/**
 * Move a file or folder to the Trash. Never unlink, and never script Finder: that makes
 * macOS ask for Automation access, in the name of whichever app launched Grabbit.
 * Returns the path inside Trash when we can resolve it (for undo / reveal).
 */
async function moveToTrash(filePath: string): Promise<string | undefined> {
  const resolved = path.resolve(filePath)
  assertMayTrash(resolved, resolveDestination(), thumbsDir())
  if (!fs.existsSync(resolved)) return undefined

  // Snapshot before any trash attempt so conflict-renamed items are discoverable
  // when the helper can't tell us where the item landed.
  const before = trashDirSnapshot(resolved)

  // Primary: the helper returns the exact Trash path (handles "name 2.ext" conflict names).
  const landed = await helperTrash(resolved)
  if (!fs.existsSync(resolved)) return await resolveAfterTrash(resolved, before, landed)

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
    if (item.thumbnailPath && isInsideFolder(thumbsDir(), item.thumbnailPath)) {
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
  ownMoves.add(dest)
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

function sameSizeAndTime(a: string, b: string): boolean {
  try {
    const x = fs.statSync(a)
    const y = fs.statSync(b)
    return x.size === y.size && Math.abs(x.mtimeMs - y.mtimeMs) < 1000
  } catch {
    return false
  }
}

/** Put a trashed capture back at its original path and re-add to the manifest. */
export async function restoreCapture(req: RestoreCaptureRequest): Promise<CaptureRecord | null> {
  const { thumbnailTrashPath } = req
  let record = req.record
  let dest = path.resolve(record.path)
  fs.mkdirSync(path.dirname(dest), { recursive: true })

  const trashPath = await resolveTrashPathForRestore(record.path, req.trashPath)

  // Already back on disk (iCloud race, prior copy-restore, or Put Back) — treat as
  // success so Undo isn't a silent no-op. Leave any Trash twin alone.
  const isExactTrashItem = trashPath !== undefined && trashPath === req.trashPath
  if (isTaken(dest) && isExactTrashItem && !sameSizeAndTime(trashPath, dest)) {
    // Another file took the name meanwhile. Keep both.
    dest = uniquePathInDir(path.dirname(dest), path.basename(dest))
    record = { ...record, path: dest, displayName: path.parse(dest).name }
  } else if (isTaken(dest)) {
    let thumbnailPath = record.thumbnailPath
    if (thumbnailPath && !fs.existsSync(thumbnailPath)) thumbnailPath = undefined
    return commitRestoredCapture(record, thumbnailPath)
  }

  if (!trashPath || !fs.existsSync(trashPath)) return null

  let restoredOk = false
  try {
    moveFile(trashPath, dest)
    restoredOk = fs.existsSync(dest)
  } catch {
    // macOS often blocks moves out of the Trash. Ask Finder, else copy and leave the
    // Trash item where it is.
    restoredOk = await restoreViaFinder(trashPath, dest)
    if (!restoredOk) {
      try {
        copyToNewFile(trashPath, dest)
        restoredOk = true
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
        // Finder only when a plain move is refused, as for the capture itself.
        let thumbOk = false
        try {
          moveFile(thumbnailTrashPath, record.thumbnailPath)
          thumbOk = true
        } catch {
          thumbOk = await restoreViaFinder(thumbnailTrashPath, record.thumbnailPath)
          if (!thumbOk) {
            try {
              copyCover(thumbnailTrashPath, record.thumbnailPath, thumbsDir())
              thumbOk = true
            } catch {
              /* thumbnail is disposable cache */
            }
          }
        }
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

/** Thrown when a new capture can't be put in the library. The file is safe at `keptAt`. */
export class CaptureNotSavedError extends Error {
  constructor(
    readonly keptAt: string,
    cause: unknown
  ) {
    super(`Could not save the capture. It is kept at ${keptAt}`, { cause })
  }
}

/** macOS clears temp files after a few days, so move the capture somewhere it stays. */
function keepUnsaved(sourcePath: string, filename: string): string {
  try {
    const kept = uniquePathInDir(unsavedDir(), filename)
    moveFile(sourcePath, kept)
    return kept
  } catch {
    return sourcePath
  }
}

/** Copy a new capture into the library. The caller can discard its temp file afterwards. */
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
  const filename = opts.displayName ?? formatCaptureFilename(opts.kind)
  let destPath: string
  try {
    fs.mkdirSync(projectDir, { recursive: true })
    // Names only go down to the second, so two quick captures can ask for the same one.
    destPath = uniquePathInDir(projectDir, filename)
    copyToNewFile(opts.sourcePath, destPath)
  } catch (err) {
    throw new CaptureNotSavedError(keepUnsaved(opts.sourcePath, filename), err)
  }

  let thumbnailPath: string | undefined
  if (opts.kind === 'screenshot') {
    thumbnailPath = coverPathFor(destPath)
    try {
      copyCover(destPath, thumbnailPath, thumbsDir())
    } catch {
      thumbnailPath = undefined
    }
  } else if (
    opts.kind === 'recording' &&
    opts.thumbnailSourcePath &&
    fs.existsSync(opts.thumbnailSourcePath)
  ) {
    thumbnailPath = coverPathFor(destPath)
    try {
      copyCover(opts.thumbnailSourcePath, thumbnailPath, thumbsDir())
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
    displayName: path.parse(destPath).name
  }

  const manifest = loadManifest()
  manifest.items = [
    record,
    ...manifest.items.filter((c) => c.id !== record.id && c.path !== record.path)
  ].slice(0, MAX_ITEMS)
  saveManifest(manifest)
  return record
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
    const thumbPath = coverPathFor(destPath)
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
        copyToNewFile(resolved, destPath)
      } else if ('bytes' in item && ArrayBuffer.isView(item.bytes)) {
        const buf = Buffer.from(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
        if (buf.length === 0) continue
        const filename = sanitizeImportFilename(item.name, item.mimeType)
        if (!filename) continue
        destPath = uniquePathInDir(destRoot, filename)
        writeNewFile(destPath, buf)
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

export function moveCaptureToProject(id: string, project: string | undefined): CaptureRecord | undefined {
  const item = getCapture(id)
  if (!item) return undefined
  const projectTag = project
    ? (findProjectFolder(project) ?? sanitizeProjectFolderName(project))
    : undefined
  // Not a name a folder in the library can have.
  if (projectTag === null) return undefined
  const destRoot = resolveDestination()
  const projectDir = projectTag ? path.join(destRoot, projectTag) : destRoot
  fs.mkdirSync(projectDir, { recursive: true })
  const basename = path.basename(item.path)
  // Already there: keep the path, and leave a file in one of the project's subfolders alone.
  const isThere = projectTag
    ? isInsideFolder(projectDir, item.path)
    : path.resolve(path.dirname(item.path)) === path.resolve(projectDir)
  // Otherwise avoid clobbering an existing file.
  const newPath = isThere ? item.path : uniquePathInDir(projectDir, basename)
  if (item.path !== newPath) {
    moveFile(item.path, newPath)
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
  // A leading dot would hide the file, from Finder and from Grabbit.
  const safe =
    newBaseName.replace(/[\\/?:*|"<>]/g, '-').trim().replace(/^[.\s]+/, '') || 'Grabbit'
  const dir = path.dirname(item.path)
  let newPath = path.join(dir, `${safe}${ext}`)
  if (item.path !== newPath) {
    // A change of letter case alone points at this same file and is fine.
    if (!isCaseChange(item.path, newPath)) newPath = uniquePathInDir(dir, `${safe}${ext}`)
    moveFile(item.path, newPath)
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

/**
 * The project folder called `name`, spelled as it is on disk. Look folders up with this
 * and not by a cleaned-up name: that can be a different folder.
 */
function findProjectFolder(name: string): string | null {
  const folders = listProjectFolders()
  return folders.find((f) => f === name) ?? folders.find((f) => sameFolderName(f, name)) ?? null
}

/** True when both are one folder, or one is inside the other, also through links. */
function foldersOverlap(a: string, b: string): boolean {
  const x = fs.realpathSync(a)
  const y = fs.realpathSync(b)
  return x === y || isInsideFolder(x, y) || isInsideFolder(y, x)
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
 * Merge project folder `from` into `to`: move everything in it into the target folder, with
 * subfolders kept whole, rewrite tags/paths, then move the emptied source folder to the Trash.
 */
export async function mergeProjects(
  fromName: string,
  toName: string
): Promise<MergeProjectResult> {
  const fromFolder = findProjectFolder(fromName)
  const from = fromFolder ?? sanitizeProjectFolderName(fromName)
  const to = findProjectFolder(toName) ?? sanitizeProjectFolderName(toName)
  if (!from || !to) return { ok: false }
  if (sameFolderName(from, to)) return { ok: false }

  const destRoot = resolveDestination()
  const oldDir = path.join(destRoot, from)
  const newDir = path.join(destRoot, to)
  const oldResolved = path.resolve(oldDir)
  const oldPrefix = oldResolved + path.sep
  const oldExists = fromFolder !== null

  try {
    fs.mkdirSync(newDir, { recursive: true })
    if (oldExists && foldersOverlap(oldDir, newDir)) return { ok: false }
  } catch {
    return { ok: false }
  }

  const remaps: Array<{ fromId: string; toId: string }> = []
  const pathRemap = new Map<string, string>()

  const noteMoved = (oldPath: string, newPath: string): void => {
    pathRemap.set(path.resolve(oldPath), newPath)
    ownMoves.add(newPath)
    const fromId = stableId(oldPath)
    const toId = stableId(newPath)
    if (fromId !== toId) remaps.push({ fromId, toId })
  }

  const moveFileIntoTarget = (oldPath: string): string | null => {
    const existing = pathRemap.get(path.resolve(oldPath))
    if (existing) return existing
    if (!fs.existsSync(oldPath)) return null
    const destPath = uniquePathInDir(newDir, path.basename(oldPath))
    try {
      moveFile(oldPath, destPath)
    } catch {
      return null
    }
    noteMoved(oldPath, destPath)
    return destPath
  }

  if (oldExists) {
    try {
      for (const entry of fs.readdirSync(oldDir, { withFileTypes: true })) {
        if (entry.name === '.DS_Store') continue
        const full = path.join(oldDir, entry.name)
        const inside = entry.isDirectory() ? collectMediaPaths(full) : []
        // An empty folder goes to the Trash with the project folder.
        if (entry.isDirectory() && !hasLeftoverFiles(full)) continue
        const dest = uniquePathInDir(newDir, entry.name)
        moveFile(full, dest)
        if (entry.isFile()) noteMoved(full, dest)
        for (const p of inside) noteMoved(p, path.join(dest, path.relative(full, p)))
      }
    } catch (err) {
      // What did move is in the target folder. Look again, and follow it like a move in Finder.
      for (const newPath of pathRemap.values()) ownMoves.delete(newPath)
      console.warn('[grabbit] merge stopped part-way', oldDir, err)
      invalidateCaptureListCache()
      return { ok: false }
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
    // A same-named project in a folder used earlier is not this one.
    if (!isInsideFolder(destRoot, item.path)) continue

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
      if (!hasLeftoverFiles(oldDir)) await moveToTrash(oldDir)
    } catch (err) {
      // Leave the folder where it is rather than lose what is in it.
      console.warn('[grabbit] merged folder was not removed', oldDir, err)
    }
  }

  return { ok: true, from, to, remaps }
}

/** Rename a project folder under the destination root and rewrite matching paths/tags. */
export function renameProject(fromName: string, toRawName: string): RenameProjectResult {
  const fromFolder = findProjectFolder(fromName)
  const from = fromFolder ?? sanitizeProjectFolderName(fromName)
  const to = sanitizeProjectFolderName(toRawName)
  if (!from || !to) return { ok: false }
  if (from === to) return { ok: true, from, to, remaps: [] }

  const destRoot = resolveDestination()
  const oldDir = path.join(destRoot, from)
  const newDir = path.join(destRoot, to)

  if (fromFolder !== null) {
    try {
      moveFile(oldDir, newDir)
    } catch {
      return { ok: false }
    }
  } else if (isTaken(newDir)) {
    return { ok: false }
  }

  const remaps: Array<{ fromId: string; toId: string }> = []
  const oldResolved = path.resolve(oldDir)
  const newResolved = path.resolve(newDir)
  const oldPrefix = oldResolved + path.sep

  if (fs.existsSync(newDir)) {
    ownMoves.add(newDir)
    for (const newPath of collectMediaPaths(newDir)) {
      ownMoves.add(newPath)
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
  else invalidateCaptureListCache()

  return { ok: true, from, to, remaps }
}

export type DeleteProjectResult =
  | { ok: false }
  | { ok: true; name: string; removedIds: string[] }

/** Move a project folder (and its captures) to Finder Trash. */
export async function deleteProject(name: string): Promise<DeleteProjectResult> {
  if (typeof name !== 'string' || !name) return { ok: false }
  const project = findProjectFolder(name)
  // Folder already gone — still drop any tag-only leftovers from the options list.
  if (!project) return { ok: true, name, removedIds: [] }

  const projectDir = path.join(resolveDestination(), project)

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
  } else {
    invalidateCaptureListCache()
  }

  return { ok: true, name: project, removedIds }
}
