import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import type {
  AppSettings,
  CaptureLocationSnapshot,
  CaptureRecord,
  FinderChanges,
  CreateProjectResult,
  DeleteCaptureResult,
  ImportImageInput,
  LibraryChatThreadSummary,
  LibraryGroupBy,
  LibraryMediaKind,
  OrganizeApplyResult,
  OrganizeSuggestion,
  ProjectContents,
  ToTidySnapshot
} from '../../../shared/types'
import { searchFolders } from '../../../shared/librarySearch'
import { needsTidying } from '../../../shared/needsTidying'
import { getLibraryView, saveLibraryView } from '../../../shared/libraryView'
import { remapReviewIds } from '../../../shared/reviewIds'
import { alsoMovesNote, insideLabel } from '../../../shared/projectContents'
import { stripLeadingListMarker } from '../../../shared/projectLabel'
import { AutoOrganizeButton } from '../design/AutoOrganizeButton'
import {
  ArrowLeftIcon,
  DotsHorizontalIcon,
  FolderIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Cross2Icon,
  ExclamationTriangleIcon,
  GearIcon,
  ImageIcon,
  ListBulletIcon,
  MixerHorizontalIcon,
  Pencil2Icon,
  PlusIcon,
  ResetIcon,
  TrashIcon,
  VideoIcon
} from '../design/Icons'
import { LazyBlocks, useIsNear } from '../design/LazyBlocks'
import { RabbitHopLoader, RabbitIcon } from '../design/RabbitHopLoader'
import { ShimmerText } from '../design/Shimmer'
import { SidebarReveal } from '../design/SidebarReveal'
import { SlideUpReplace, SUGGESTION_ACCEPT_MS } from '../design/SlideUpReplace'
import {
  SoftDropdown,
  SoftDropdownDivider,
  SoftDropdownHeader,
  SoftDropdownPanel,
  SoftDropdownRow
} from '../design/SoftDropdown'
import { TagKindDropdown, TidyNameField } from '../design/TagControls'
import {
  clampSidebarWidth,
  getCachedSidebarWidth,
  setCachedSidebarWidth
} from '../librarySidebar'
import {
  LibraryChatPanel,
  type LibraryChatMergeNotice,
  type LibraryChatRequest
} from './LibraryChatPanel'
import { canTrimVideo } from '../../../shared/mediaFiles'
import { ImageCropper, type MediaToolHandle } from './ImageCropper'
import {
  LibrarySearchField,
  LibrarySearchFolder,
  LibrarySearchNote,
  useLibrarySearch
} from './LibrarySearch'
import { ProjectMenu, TrashProjectDialog } from './ProjectContents'
import { VideoTrimmer } from './VideoTrimmer'

/* ───────────────────────── constants / small helpers ───────────────────────── */

const ACCEPT_ALL_MIN_CONFIDENCE = 0.7
const NONE_GROUP = 'None'
/** Drop target key for the To Tidy row — not a valid folder name, so no project matches it. */
const TO_TIDY_DROP = '/to-tidy'
const DRAG_TYPE = 'application/x-grabbit-capture-ids'
const PROJECT_DRAG_TYPE = 'application/x-grabbit-project-name'
const IMPORT_IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.tif',
  '.tiff',
  '.heic',
  '.bmp'
])

function isExternalImageDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false
  const types = Array.from(dt.types || [])
  if (types.includes(DRAG_TYPE) || types.includes(PROJECT_DRAG_TYPE)) return false
  if (!types.includes('Files')) return false
  const items = Array.from(dt.items || [])
  if (items.length === 0) return true
  return items.some((item) => item.kind === 'file' && (!item.type || item.type.startsWith('image/')))
}

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true
  const dot = file.name.lastIndexOf('.')
  if (dot < 0) return false
  return IMPORT_IMAGE_EXTS.has(file.name.slice(dot).toLowerCase())
}

type SidebarNavItem =
  | { kind: 'group'; name: string }
  | { kind: 'capture'; id: string }

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i > 0 ? p.slice(0, i) : p
}

function isRecording(entry: CaptureRecord): boolean {
  return entry.kind === 'recording'
}

/** Extension-based label for sidebar capture context menus (e.g. PNG, MOV). */
function captureFileTypeLabel(entry: CaptureRecord): string {
  const base = entry.path.split(/[/\\]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  if (dot > 0 && dot < base.length - 1) {
    return base.slice(dot + 1).toUpperCase()
  }
  if (entry.kind === 'recording') return 'Video'
  if (entry.kind === 'audio') return 'Audio'
  return 'Image'
}

/** Empty-folder copy when a single media filter is active. */
function mediaFilterEmptyLabel(filters: LibraryMediaKind[]): string | null {
  if (filters.length !== 1) return null
  return filters[0] === 'video' ? 'No videos' : 'No images'
}

function projectOf(entry: CaptureRecord): string | undefined {
  const tag = entry.projectTag?.trim()
  return tag ? tag : undefined
}

function nameOf(entry: CaptureRecord): string {
  return entry.displayName || 'Untitled'
}

function sameCI(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0
}

/** Date.compactRelativeLabel */
function compactRelativeLabel(iso: string): string {
  const date = new Date(iso)
  const seconds = (Date.now() - date.getTime()) / 1000
  const abbreviated = (withYear: boolean) =>
    date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(withYear ? { year: 'numeric' } : {})
    })
  if (!Number.isFinite(seconds)) return ''
  if (seconds < 0) return abbreviated(true)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  const weeks = Math.floor(days / 7)
  if (weeks < 5) return `${weeks}w`
  return abbreviated(date.getFullYear() !== new Date().getFullYear())
}

function patchOf(record: CaptureRecord): Partial<CaptureRecord> {
  return { path: record.path, displayName: record.displayName, projectTag: record.projectTag }
}

function patchOfResult(result: OrganizeApplyResult): Partial<CaptureRecord> {
  return { path: result.path, displayName: result.name, projectTag: result.projectTag }
}

function sanitizeProjectName(raw: string): string | null {
  const cleaned = raw.replace(/[\\/:]+/g, '-').replace(/\s+/g, ' ').trim()
  if (!cleaned || cleaned.startsWith('.')) return null
  return cleaned
}

function useThrottledTick(ms: number): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), ms)
    return () => window.clearInterval(t)
  }, [ms])
  return tick
}

/* ───────────────────────── suggestion row state ───────────────────────── */

interface TrashedPending {
  record: CaptureRecord
  trashPath?: string
  thumbnailTrashPath?: string
}

interface RowState {
  isLoading: boolean
  suggestion: OrganizeSuggestion | null
  /** AO finished with nothing usable — show empty caption once. */
  didCompleteWithoutSuggestion: boolean
  /** Tidied by hand from the preview — show the suggestion bar without a click. */
  revealsSuggestion: boolean
  /** null = fall back to the suggestion's name. */
  selectedName: string | null
  /** True after the To Tidy name field accepts or edits a name. */
  nameChosen: boolean
  /** null = fall back to suggestion; '' = explicitly cleared to None. */
  selectedProject: string | null
  acceptedSnapshot: (CaptureLocationSnapshot & { captureId: string }) | null
  acceptHandoffName: string | null
  acceptHandoffProject: string | null
  slidesNameOnAccept: boolean
  slidesProjectOnAccept: boolean
  isAccepting: boolean
  /** Just moved to Trash — sidebar shows undo chrome until selection changes. */
  trashed: TrashedPending | null
}

function emptyRow(): RowState {
  return {
    isLoading: false,
    suggestion: null,
    didCompleteWithoutSuggestion: false,
    revealsSuggestion: false,
    selectedName: null,
    nameChosen: false,
    selectedProject: null,
    acceptedSnapshot: null,
    acceptHandoffName: null,
    acceptHandoffProject: null,
    slidesNameOnAccept: false,
    slidesProjectOnAccept: false,
    isAccepting: false,
    trashed: null
  }
}

const hasProject = (s: OrganizeSuggestion | null | undefined): boolean =>
  Boolean(s?.suggestedProject && s.suggestedProject.trim())
const hasRename = (s: OrganizeSuggestion | null | undefined): boolean =>
  Boolean(s?.suggestedName && s.suggestedName.trim())
const hasDiscardRecommendation = (s: OrganizeSuggestion | null | undefined): boolean =>
  Boolean(s?.recommendDiscard)

function effectiveName(row: RowState): string | null {
  if (row.selectedName !== null) {
    const t = stripLeadingListMarker(row.selectedName)
    return t ? t : null
  }
  const n = row.suggestion?.suggestedName
    ? stripLeadingListMarker(row.suggestion.suggestedName)
    : ''
  return n ? n : null
}

function effectiveProject(row: RowState): string | null {
  if (row.selectedProject !== null) {
    const t = stripLeadingListMarker(row.selectedProject)
    return t ? t : null
  }
  const p = row.suggestion?.suggestedProject
    ? stripLeadingListMarker(row.suggestion.suggestedProject)
    : ''
  return p ? p : null
}

/** The name the preview's suggestion bar still has to offer for this capture. */
function openSuggestedName(entry: CaptureRecord, row: RowState): string | null {
  if (!row.suggestion) return null
  const name = effectiveName(row)
  return name && !sameCI(name, nameOf(entry)) ? name : null
}

const showsNameEditor = (row: RowState): boolean =>
  row.suggestion !== null && effectiveName(row) !== null

const showsProjectPicker = (row: RowState): boolean => {
  if (!row.suggestion) return false
  if (row.selectedProject !== null) return true
  return hasProject(row.suggestion)
}

/** Primary Tidy project first, then alternate recommendations. */
function suggestedProjectNames(row: RowState): string[] {
  const names: string[] = []
  const add = (raw?: string | null) => {
    const t = raw ? stripLeadingListMarker(raw) : ''
    if (!t) return
    if (names.some((n) => sameCI(n, t))) return
    names.push(t)
  }
  add(effectiveProject(row) ?? row.suggestion?.suggestedProject)
  for (const rec of row.suggestion?.projectRecommendations ?? []) add(rec.project)
  return names
}

const TO_TIDY_GROUPED_KEY = 'grabbit.toTidyGrouped'
/** Sentinel for To Tidy rows that still have no suggestion. */
const PENDING_GROUP = '\u0000pending'

function readToTidyGrouped(): boolean {
  try {
    return window.localStorage.getItem(TO_TIDY_GROUPED_KEY) === '1'
  } catch {
    return false
  }
}

function persistToTidyGrouped(grouped: boolean): void {
  try {
    window.localStorage.setItem(TO_TIDY_GROUPED_KEY, grouped ? '1' : '0')
  } catch {
    /* ignore quota / private mode */
  }
}

function displayReviewGroupName(name: string): string {
  return name === PENDING_GROUP ? 'Pending' : name
}

/** Destination a To Tidy row is suggested to land in — used by the grouped view. */
function reviewGroupName(entry: CaptureRecord, row: RowState): string {
  if (row.trashed) return projectOf(row.trashed.record) ?? NONE_GROUP
  if (row.acceptedSnapshot) {
    const handed = row.acceptHandoffProject?.trim()
    return handed || projectOf(entry) || NONE_GROUP
  }
  const suggested = effectiveProject(row)
  if (suggested) return suggested
  if (row.suggestion) return NONE_GROUP
  return PENDING_GROUP
}

interface ReviewProjectGroup {
  name: string
  entries: CaptureRecord[]
}

function entryActivityTime(entry: CaptureRecord | undefined): number {
  if (!entry) return 0
  const t = Date.parse(entry.createdAt)
  return Number.isFinite(t) ? t : 0
}

function sortByLatestActivity<T extends CaptureRecord>(items: T[]): T[] {
  return [...items].sort((a, b) => entryActivityTime(b) - entryActivityTime(a))
}

function groupReviewEntries(
  entries: CaptureRecord[],
  rows: Record<string, RowState>
): ReviewProjectGroup[] {
  const buckets = new Map<string, CaptureRecord[]>()
  const canon = new Map<string, string>()
  for (const entry of sortByLatestActivity(entries)) {
    const row = rows[entry.id] ?? emptyRow()
    const raw = reviewGroupName(entry, row)
    const key = raw === PENDING_GROUP ? PENDING_GROUP : raw.toLocaleLowerCase()
    const name = canon.get(key) ?? raw
    if (!canon.has(key)) canon.set(key, name)
    const list = buckets.get(name) ?? []
    list.push(entry)
    buckets.set(name, list)
  }
  const latestInBucket = (name: string) => entryActivityTime(buckets.get(name)?.[0])
  const names = Array.from(buckets.keys())
  names.sort((a, b) => {
    const d = latestInBucket(b) - latestInBucket(a)
    if (d !== 0) return d
    return a.localeCompare(b, undefined, { sensitivity: 'accent' })
  })
  return names.map((name) => ({ name, entries: buckets.get(name) ?? [] }))
}

/* ───────────────────────── image loading ───────────────────────── */

const dataUrlCache = new Map<string, string>()
const DATA_URL_CACHE_MAX = 60
let mediaEpoch = 0
const mediaEpochListeners = new Set<() => void>()

function bumpMediaEpoch() {
  mediaEpoch += 1
  mediaEpochListeners.forEach((cb) => cb())
}

function useMediaEpoch() {
  const [epoch, setEpoch] = useState(mediaEpoch)
  useEffect(() => {
    const cb = () => setEpoch(mediaEpoch)
    mediaEpochListeners.add(cb)
    return () => {
      mediaEpochListeners.delete(cb)
    }
  }, [])
  return epoch
}

type FileDataUnavailable = 'cloudOnly' | 'downloading' | 'missing'

interface FileDataUrlResult {
  url: string | null
  unavailable: FileDataUnavailable | null
}

function isReadUnavailable(
  value: unknown
): value is { unavailable: FileDataUnavailable } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'unavailable' in value &&
    (value as { unavailable: string }).unavailable !== undefined
  )
}

/**
 * Load a file as a data URL.
 * Covers / grids pass `allowDownload: false` so iCloud dataless files stay cold.
 */
function invalidateCachedDataUrls(...paths: Array<string | null | undefined>) {
  const needles = paths.filter((p): p is string => Boolean(p))
  if (needles.length === 0) return
  Array.from(dataUrlCache.keys()).forEach((key) => {
    if (needles.some((p) => key.startsWith(`${p}|`))) dataUrlCache.delete(key)
  })
}

function useFileDataUrl(
  path: string | null,
  version: string,
  opts?: boolean | {
    cache?: boolean
    allowDownload?: boolean
    fullResolution?: boolean
    asCover?: boolean
  }
): FileDataUrlResult {
  const cache = typeof opts === 'boolean' ? opts : opts?.cache !== false
  const allowDownload = typeof opts === 'boolean' ? true : opts?.allowDownload !== false
  const fullResolution = typeof opts === 'boolean' ? false : opts?.fullResolution === true
  const asCover = typeof opts === 'boolean' ? false : opts?.asCover === true
  const epoch = useMediaEpoch()
  const key = path
    ? `${path}|${version}|e:${epoch}|dl:${allowDownload ? 1 : 0}|fr:${fullResolution ? 1 : 0}|cv:${asCover ? 1 : 0}`
    : null
  const pathRef = useRef(path)
  const [state, setState] = useState<FileDataUrlResult>(() => {
    if (!key) return { url: null, unavailable: null }
    const cached = cache ? dataUrlCache.get(key) : undefined
    return { url: cached ?? null, unavailable: null }
  })

  useEffect(() => {
    const pathChanged = pathRef.current !== path
    pathRef.current = path
    if (!key || !path) {
      setState({ url: null, unavailable: null })
      return
    }
    const cached = cache ? dataUrlCache.get(key) : undefined
    if (cached) {
      setState({ url: cached, unavailable: null })
      return
    }
    setState((prev) => ({
      url: pathChanged ? null : prev.url,
      unavailable: null
    }))
    let cancelled = false
    void (async () => {
      try {
        const next = await window.grabbit.readFileDataUrl(path, {
          allowDownload,
          fullResolution,
          asCover
        })
        if (cancelled) return
        if (isReadUnavailable(next)) {
          setState({ url: null, unavailable: next.unavailable })
          return
        }
        if (typeof next !== 'string' || !next) {
          setState({ url: null, unavailable: null })
          return
        }
        if (cache) {
          dataUrlCache.set(key, next)
          if (dataUrlCache.size > DATA_URL_CACHE_MAX) {
            const oldest = dataUrlCache.keys().next().value
            if (oldest !== undefined) dataUrlCache.delete(oldest)
          }
        }
        setState({ url: next, unavailable: null })
      } catch {
        if (!cancelled) setState({ url: null, unavailable: null })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [key, path, cache, allowDownload, fullResolution, asCover])

  return state
}

/** Address to play a video of any size from, once it is on this Mac. */
function usePlayableVideo(entry: CaptureRecord | null): FileDataUrlResult {
  const epoch = useMediaEpoch()
  const id = entry?.id
  const path = entry?.path
  const [localPath, setLocalPath] = useState<string | null>(null)
  const [isMissing, setIsMissing] = useState(false)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    void window.grabbit
      .ensureLocal(path)
      .then(({ ok }) => {
        if (cancelled) return
        setIsMissing(!ok)
        if (ok) setLocalPath(path)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [path])

  return {
    url: id && localPath === path ? window.grabbit.videoUrl(id, epoch) : null,
    unavailable: isMissing ? 'cloudOnly' : null
  }
}

/**
 * Prefer Application Support thumb. Fallback to the destination file is OK —
 * callers pass allowDownload:false so cloud-only originals stay cold.
 * Video fallbacks are read as still covers, never as movie bytes.
 */
function coverSourcePath(entry: CaptureRecord): string | null {
  return entry.thumbnailPath ?? entry.path
}

function isImageDataUrl(url: string | null): url is string {
  return Boolean(url?.startsWith('data:image'))
}

/* ───────────────────────── page ───────────────────────── */

type ContextMenuState =
  | { kind: 'capture'; x: number; y: number; id: string; site: 'sidebar' | 'preview' }
  | { kind: 'project'; x: number; y: number; name: string }

export function LibraryPage() {
  /** What was open before Settings took over the window; null on first open. */
  const [restoredView] = useState(getLibraryView)
  const [entries, setEntries] = useState<CaptureRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [projects, setProjects] = useState<string[]>([])
  const [projectContents, setProjectContents] = useState<Record<string, ProjectContents>>({})
  const [groupBy, setGroupByState] = useState<LibraryGroupBy>('none')
  const [mediaFilters, setMediaFiltersState] = useState<LibraryMediaKind[]>([])
  const [sidebarWidth, setSidebarWidth] = useState(getCachedSidebarWidth)
  const [resizing, setResizing] = useState(false)
  const [resizeHover, setResizeHover] = useState(false)

  const [selection, setSelectionState] = useState<Set<string>>(
    () => new Set(restoredView?.selection)
  )
  const selectionRef = useRef(selection)
  const anchorRef = useRef<string | null>(restoredView?.anchor ?? null)
  /** Came back with nothing selected: don't pick a capture until the list changes. */
  const keepsEmptySelectionRef = useRef(restoredView !== null && restoredView.selection.length === 0)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(restoredView?.expandedGroups)
  )
  /** Keyboard focus on a project header (not a capture row). */
  const [navFocusGroup, setNavFocusGroup] = useState<string | null>(
    restoredView?.navFocusGroup ?? null
  )
  const navFocusGroupRef = useRef<string | null>(null)
  navFocusGroupRef.current = navFocusGroup
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const draggingIdsRef = useRef<string[] | null>(null)
  const draggingProjectRef = useRef<string | null>(null)
  const [mergeConfirm, setMergeConfirm] = useState<{
    from: string
    to: string
    as?: string
  } | null>(null)
  const [trashProject, setTrashProject] = useState<{ name: string; note: string } | null>(null)
  const [chatOpen, setChatOpen] = useState(restoredView?.chatOpen ?? false)
  const [chatMergeNotice, setChatMergeNotice] = useState<LibraryChatMergeNotice | null>(null)
  const [chatThreads, setChatThreads] = useState<LibraryChatThreadSummary[]>([])
  const [activeChatId, setActiveChatId] = useState<string | null>(
    restoredView?.activeChatId ?? null
  )
  const [chatRequest, setChatRequest] = useState<LibraryChatRequest | null>(() => {
    if (!restoredView?.chatOpen) return null
    const id = restoredView.activeChatId
    return id ? { kind: 'open', id, token: Date.now() } : { kind: 'new', token: Date.now() }
  })
  const [showAllChats, setShowAllChats] = useState(false)
  const [loadingChatIds, setLoadingChatIds] = useState<Set<string>>(() => new Set())
  const [unreadChatIds, setUnreadChatIds] = useState<Set<string>>(() => new Set())
  const chatOpenRef = useRef(chatOpen)
  chatOpenRef.current = chatOpen
  const activeChatIdRef = useRef(activeChatId)
  activeChatIdRef.current = activeChatId

  const [rows, setRows] = useState<Record<string, RowState>>({})
  const rowsRef = useRef(rows)
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  /** Capture ids the user scheduled via Tidy (run-now); waiting or in flight. */
  const scheduledRef = useRef<string[]>([])
  const acceptTokensRef = useRef<Map<string, string>>(new Map())

  const [renameTarget, setRenameTarget] = useState<{ id: string; site: 'sidebar' | 'preview' } | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  /** Last file rename, so ⌘Z can restore the previous name after accepting a suggestion. */
  const renameUndoRef = useRef<{ captureId: string; previousName: string; appliedName: string } | null>(
    null
  )
  const renameRedoRef = useRef<{ captureId: string; previousName: string; appliedName: string } | null>(
    null
  )
  const renameIsLatestRef = useRef(false)
  const renameTaskRef = useRef<Promise<void>>(Promise.resolve())
  const [projectRenameTarget, setProjectRenameTarget] = useState<string | null>(null)
  const [projectRenameDraft, setProjectRenameDraft] = useState('')
  /** `id` is the capture to file into the new project; null creates an empty one. */
  const [createProject, setCreateProject] = useState<{
    id: string | null
    draft: string
    error?: string
  } | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const contextMenuRef = useRef<HTMLDivElement | null>(null)
  const projectRenameSkipCommit = useRef(false)
  const lastClickRef = useRef<{ id: string; at: number } | null>(null)
  const prevIdsRef = useRef<string[]>([])
  const prevSelectionRef = useRef<Set<string>>(new Set())
  const reloadSeq = useRef(0)
  const reloadTimer = useRef<number | null>(null)
  const [toTidy, setToTidy] = useState<ToTidySnapshot>({
    drafts: [],
    candidateCount: 0,
    readyCount: 0,
    isWorking: false
  })
  const toTidyRef = useRef(toTidy)
  toTidyRef.current = toTidy
  /**
   * Ordered ids for an active To Tidy / bulk review session. Keeps accepted
   * tombstones in the list after path-hash remaps (selection alone can drop them).
   */
  const [reviewIds, setReviewIds] = useState<string[] | null>(restoredView?.reviewIds ?? null)
  const reviewIdsRef = useRef(reviewIds)
  reviewIdsRef.current = reviewIds
  /** True while the open review session is the To Tidy queue, so new drops can join it. */
  const reviewFromQueueRef = useRef(restoredView?.reviewFromQueue ?? false)
  /** Capture opened from To Tidy so preview Back returns there even if it has a project. */
  const [previewFromToTidyId, setPreviewFromToTidyId] = useState<string | null>(
    restoredView?.previewFromToTidyId ?? null
  )
  /** Post-accept entries pinned by id so reload/remap races can’t drop tombstones. */
  const reviewPinsRef = useRef<Map<string, CaptureRecord>>(new Map())
  const [reviewTick, setReviewTick] = useState(0)
  const bumpReview = useCallback(() => setReviewTick((n) => n + 1), [])

  useThrottledTick(30_000)

  const search = useLibrarySearch(restoredView?.searchQuery ?? '', entries, (id) =>
    Boolean(rowsRef.current[id]?.trashed)
  )
  const searchInputRef = useRef<HTMLInputElement>(null)

  const saveViewRef = useRef(() => {})
  saveViewRef.current = () =>
    saveLibraryView(
      {
        selection: Array.from(selectionRef.current),
        anchor: anchorRef.current,
        navFocusGroup,
        expandedGroups: Array.from(expandedGroups),
        chatOpen,
        activeChatId,
        reviewIds: reviewIdsRef.current,
        reviewFromQueue: reviewFromQueueRef.current,
        previewFromToTidyId,
        searchQuery: search.query
      },
      rowsRef.current
    )
  useEffect(() => () => saveViewRef.current(), [])

  /* — selection helpers — */

  const commitSelection = useCallback((next: Set<string>, anchor?: string | null) => {
    selectionRef.current = next
    setSelectionState(next)
    if (anchor !== undefined) anchorRef.current = anchor
    if (next.size > 0) {
      navFocusGroupRef.current = null
      setNavFocusGroup(null)
      const active = document.activeElement
      if (active instanceof HTMLElement && active.classList.contains('library-group__name-btn')) {
        active.blur()
      }
    }
  }, [])

  const clearReviewSession = useCallback(() => {
    reviewFromQueueRef.current = false
    reviewIdsRef.current = null
    reviewPinsRef.current.clear()
    setReviewIds(null)
    bumpReview()
  }, [bumpReview])

  const beginReviewSession = useCallback(
    (ordered: string[]) => {
      const ids = ordered.filter(Boolean)
      reviewFromQueueRef.current = false
      reviewPinsRef.current.clear()
      reviewIdsRef.current = ids.length ? ids : null
      setReviewIds(ids.length ? ids : null)
      bumpReview()
    },
    [bumpReview]
  )

  const pinReviewEntry = useCallback(
    (entry: CaptureRecord, fromId?: string) => {
      if (fromId && fromId !== entry.id) reviewPinsRef.current.delete(fromId)
      reviewPinsRef.current.set(entry.id, entry)
      bumpReview()
    },
    [bumpReview]
  )

  /* — settings persistence — */

  const persist = useCallback((partial: Partial<AppSettings>) => {
    void window.grabbit.settingsSet(partial)
  }, [])

  useEffect(() => {
    void (async () => {
      const s = (await window.grabbit.settingsGet()) as AppSettings
      setGroupByState(s.libraryGroupBy === 'project' ? 'project' : 'none')
      setMediaFiltersState(Array.isArray(s.libraryMediaFilter) ? s.libraryMediaFilter : [])
      const w = Number(s.librarySidebarWidth)
      if (Number.isFinite(w) && w > 0) {
        setSidebarWidth(setCachedSidebarWidth(w))
      }
    })()
  }, [])

  const setGroupBy = (next: LibraryGroupBy) => {
    setGroupByState(next)
    setExpandedGroups(new Set())
    navFocusGroupRef.current = null
    setNavFocusGroup(null)
    setRenameTarget(null)
    persist({ libraryGroupBy: next })
  }

  const toggleMediaFilter = (kind: LibraryMediaKind) => {
    const next = mediaFilters.includes(kind)
      ? mediaFilters.filter((k) => k !== kind)
      : [...mediaFilters, kind].sort()
    setMediaFiltersState(next)
    persist({ libraryMediaFilter: next })
  }

  /* — data — */

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current
    const [list, projectList, contents] = await Promise.all([
      window.grabbit.historyList() as Promise<CaptureRecord[]>,
      window.grabbit.libraryListProjects() as Promise<string[]>,
      window.grabbit.libraryProjectContents()
    ])
    if (seq !== reloadSeq.current) return
    const live = (list || []).filter((c) => c.kind === 'screenshot' || c.kind === 'recording')
    // Keep just-trashed / just-tidied tombstones in place until the user selects away / undoes.
    const liveById = new Map(live.map((c) => [c.id, c]))
    const merged: CaptureRecord[] = []
    const seen = new Set<string>()
    let rowsNext: Record<string, RowState> | null = null
    const clearTrashedRow = (id: string) => {
      if (!rowsRef.current[id]?.trashed) return
      if (!rowsNext) rowsNext = { ...rowsRef.current }
      rowsNext[id] = emptyRow()
    }
    for (const prev of entriesRef.current) {
      const row = rowsRef.current[prev.id]
      if (row?.trashed && !liveById.has(prev.id)) {
        merged.push(row.trashed.record)
        seen.add(prev.id)
        continue
      }
      if (row?.acceptedSnapshot && !liveById.has(prev.id)) {
        merged.push(prev)
        seen.add(prev.id)
        continue
      }
      const next = liveById.get(prev.id)
      if (next) {
        // File is live again (Put Back / iCloud / restore race) — drop zombie trash chrome.
        clearTrashedRow(prev.id)
        merged.push(next)
        seen.add(prev.id)
      }
    }
    for (const c of live) {
      if (!seen.has(c.id)) {
        clearTrashedRow(c.id)
        merged.push(c)
      }
    }
    for (const [id, row] of Object.entries(rowsRef.current)) {
      if (seen.has(id) || liveById.has(id)) continue
      if (row.trashed) {
        merged.push(row.trashed.record)
        seen.add(id)
      } else if (row.acceptedSnapshot) {
        const prev = entriesRef.current.find((e) => e.id === id)
        if (prev) {
          merged.push(prev)
          seen.add(id)
        }
      }
    }
    if (rowsNext) {
      rowsRef.current = rowsNext
      setRows(rowsNext)
    }
    setEntries(merged)
    setProjects(Array.isArray(projectList) ? projectList : [])
    setProjectContents(contents)
    setLoaded(true)
  }, [])

  const scheduleReload = useCallback(() => {
    if (reloadTimer.current !== null) window.clearTimeout(reloadTimer.current)
    reloadTimer.current = window.setTimeout(() => {
      reloadTimer.current = null
      void reload()
    }, 60)
  }, [reload])

  useEffect(() => {
    void reload()
    const onFocus = () => void reload()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    const unsubHistory = window.grabbit.onHistoryChanged(() => scheduleReload())
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      unsubHistory()
    }
  }, [reload, scheduleReload])

  useEffect(() => {
    if (!mergeConfirm) return
    // Count again, so the dialog is right about what else will move.
    void window.grabbit.libraryProjectContents().then(setProjectContents)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMergeConfirm(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mergeConfirm])

  // A capture picked in the menu bar.
  useEffect(() => {
    if (!loaded) return
    const open = async () => {
      const id = await window.grabbit.libraryTakeOpenRequest()
      if (!id) return
      clearReviewSession()
      setPreviewFromToTidyId(null)
      setChatOpen(false)
      commitSelection(new Set([id]), id)
    }
    void open()
    return window.grabbit.onLibraryOpenRequested(() => void open())
  }, [loaded, clearReviewSession, commitSelection])

  const filteredEntries = useMemo(() => {
    if (mediaFilters.length === 0) return entries
    return entries.filter((e) =>
      mediaFilters.some((k) => (k === 'image' ? !isRecording(e) : isRecording(e)))
    )
  }, [entries, mediaFilters])

  const filterEmptyLabel = mediaFilterEmptyLabel(mediaFilters)

  const projectOptions = useMemo(() => {
    const set = new Map<string, string>()
    for (const name of projects) set.set(name.toLowerCase(), name)
    for (const e of entries) {
      const p = projectOf(e)
      if (p && !set.has(p.toLowerCase())) set.set(p.toLowerCase(), p)
    }
    return Array.from(set.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    )
  }, [projects, entries])

  const contentsOf = (name: string): ProjectContents | undefined =>
    Object.entries(projectContents).find(([project]) => sameCI(project, name))?.[1]

  /**
   * Group by Project — sections A→Z (unfiled captures live in To Tidy; existing folders seed
   * empty projects). Captures in a project's subfolders are only counted: see ProjectMenu.
   */
  const projectGroups = useMemo(() => {
    const grouped = new Map<string, CaptureRecord[]>()
    for (const name of projects) grouped.set(name, [])
    for (const e of filteredEntries) {
      const name = projectOf(e)
      if (!name || e.inSubfolder) continue
      const bucket = grouped.get(name)
      if (bucket) bucket.push(e)
      else grouped.set(name, [e])
    }
    return Array.from(grouped.keys())
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .map((name) => ({ name, entries: grouped.get(name) ?? [] }))
  }, [projects, filteredEntries])

  const visibleInGroup = useCallback(
    (group: { name: string; entries: CaptureRecord[] }) =>
      expandedGroups.has(group.name) ? group.entries : [],
    [expandedGroups]
  )

  /** Null when not searching, or while the first results are on their way. */
  const searchResults = useMemo(() => {
    if (!search.result) return null
    const byId = new Map(filteredEntries.map((e) => [e.id, e]))
    return search.result.matches.flatMap(({ id, snippet }) => {
      const entry = byId.get(id)
      return entry ? [{ id, entry, snippet }] : []
    })
  }, [search.result, filteredEntries])

  const folderResults = useMemo(() => {
    const names = new Set(searchFolders(search.query, projectGroups.map((g) => g.name)))
    return projectGroups.filter((g) => names.has(g.name))
  }, [search.query, projectGroups])

  const sidebarNavItems = useMemo((): SidebarNavItem[] => {
    if (search.isSearching) {
      if (!searchResults) return []
      return [
        ...folderResults.map((g): SidebarNavItem => ({ kind: 'group', name: g.name })),
        ...searchResults.map(({ entry }): SidebarNavItem => ({ kind: 'capture', id: entry.id }))
      ]
    }
    if (groupBy !== 'project') {
      return filteredEntries.map((e) => ({ kind: 'capture', id: e.id }))
    }
    return projectGroups.flatMap((g) => [
      { kind: 'group', name: g.name },
      ...visibleInGroup(g).map((e): SidebarNavItem => ({ kind: 'capture', id: e.id }))
    ])
  }, [
    groupBy,
    projectGroups,
    visibleInGroup,
    filteredEntries,
    search.isSearching,
    searchResults,
    folderResults
  ])
  const sidebarNavItemsRef = useRef(sidebarNavItems)
  sidebarNavItemsRef.current = sidebarNavItems

  const selectableIds = useMemo(
    () =>
      sidebarNavItems.flatMap((item) => (item.kind === 'capture' ? [item.id] : [])),
    [sidebarNavItems]
  )
  const selectableIdsRef = useRef(selectableIds)
  selectableIdsRef.current = selectableIds

  /* — row-state helpers — */

  const updateRow = useCallback((id: string, fn: (draft: RowState) => void) => {
    const next = { ...rowsRef.current }
    const draft = { ...(next[id] ?? emptyRow()) }
    fn(draft)
    next[id] = draft
    rowsRef.current = next
    setRows(next)
  }, [])

  const removeRow = useCallback((id: string) => {
    if (!(id in rowsRef.current)) return
    const next = { ...rowsRef.current }
    delete next[id]
    rowsRef.current = next
    setRows(next)
  }, [])

  /** Apply pre-queued To Tidy drafts onto row state (doesn’t clobber in-flight manual Tidy). */
  const hydrateFromToTidy = useCallback(
    (snapshot: ToTidySnapshot) => {
      const draftIds = new Set(snapshot.drafts.map((d) => d.captureId))
      // Draft left the queue (accept / dismiss / delete) — drop stale chrome.
      // Keep a rename suggestion while the capture still needs tidying (e.g. user
      // filed a project first; macOS Screenshot / opaque CDN names stay renameable).
      for (const id of Object.keys(rowsRef.current)) {
        const row = rowsRef.current[id]
        if (!row || draftIds.has(id)) continue
        if (row.isAccepting || row.acceptedSnapshot || row.trashed) continue
        const entry = entriesRef.current.find((e) => e.id === id)
        // An open suggestion bar also stays: filing the capture must not drop the name.
        if (entry && row.suggestion && (needsTidying(entry) || row.revealsSuggestion)) {
          updateRow(id, (r) => {
            r.isLoading = false
          })
          continue
        }
        scheduledRef.current = scheduledRef.current.filter((x) => x !== id)
        if (row.isLoading || row.suggestion || row.didCompleteWithoutSuggestion) {
          updateRow(id, (r) => {
            r.isLoading = false
            r.suggestion = null
            r.didCompleteWithoutSuggestion = false
            r.revealsSuggestion = false
            r.selectedName = null
            r.nameChosen = false
            r.selectedProject = null
          })
        }
      }

      for (const draft of snapshot.drafts) {
        const row = rowsRef.current[draft.captureId]
        if (row?.isAccepting || row?.acceptedSnapshot || row?.trashed) continue
        if (draft.phase === 'ready' && draft.suggestion) {
          const usable =
            hasProject(draft.suggestion) ||
            hasRename(draft.suggestion) ||
            hasDiscardRecommendation(draft.suggestion)
              ? draft.suggestion
              : null
          if (!usable) continue
          scheduledRef.current = scheduledRef.current.filter((id) => id !== draft.captureId)
          if (row?.suggestion && sameCI(
            `${row.suggestion.suggestedName ?? ''}|${row.suggestion.suggestedProject ?? ''}`,
            `${usable.suggestedName ?? ''}|${usable.suggestedProject ?? ''}`
          )) {
            updateRow(draft.captureId, (r) => {
              r.isLoading = false
            })
            continue
          }
          updateRow(draft.captureId, (r) => {
            r.isLoading = false
            r.suggestion = usable
            r.didCompleteWithoutSuggestion = false
            if (r.selectedName === null) r.selectedName = usable.suggestedName ?? null
            if (r.selectedProject === null) r.selectedProject = usable.suggestedProject ?? null
          })
        } else if (draft.phase === 'empty') {
          scheduledRef.current = scheduledRef.current.filter((id) => id !== draft.captureId)
          updateRow(draft.captureId, (r) => {
            if (r.suggestion) return
            r.isLoading = false
            r.didCompleteWithoutSuggestion = true
          })
        } else if (draft.phase === 'loading') {
          // Only the capture actually running gets shimmer / rabbit.
          updateRow(draft.captureId, (r) => {
            if (r.suggestion || r.didCompleteWithoutSuggestion) return
            r.isLoading = true
          })
        } else if (draft.phase === 'pending') {
          // Background-queued: idle. User-scheduled run-now: keep shimmer until loading.
          updateRow(draft.captureId, (r) => {
            if (r.suggestion || r.didCompleteWithoutSuggestion) return
            r.isLoading = scheduledRef.current.includes(draft.captureId)
          })
        }
      }
    },
    [updateRow]
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const snap = (await window.grabbit.toTidyGet()) as ToTidySnapshot
      if (cancelled) return
      setToTidy(snap)
      hydrateFromToTidy(snap)
    })()
    const unsub = window.grabbit.onToTidyChanged((raw) => {
      const snap = raw as ToTidySnapshot
      setToTidy(snap)
      hydrateFromToTidy(snap)
      // Keep an open To Tidy review list in sync: add new queue drafts, and
      // drop captures that left the queue after manual name/project tidy
      // (tombstones from Accept / trash stay until the session ends).
      if (reviewFromQueueRef.current && reviewIdsRef.current) {
        const draftIds = new Set(snap.drafts.map((d) => d.captureId))
        const seen = new Set(reviewIdsRef.current)
        const kept = reviewIdsRef.current.filter((id) => {
          if (draftIds.has(id)) return true
          const row = rowsRef.current[id]
          if (row?.acceptedSnapshot || row?.trashed || row?.isAccepting) return true
          const entry = entriesRef.current.find((e) => e.id === id)
          return Boolean(entry && needsTidying(entry))
        })
        const additions = snap.drafts.map((d) => d.captureId).filter((id) => id && !seen.has(id))
        if (kept.length !== reviewIdsRef.current.length || additions.length > 0) {
          const byId = new Map(entriesRef.current.map((e) => [e.id, e]))
          reviewPinsRef.current.forEach((pin, id) => {
            if (!byId.has(id)) byId.set(id, pin)
          })
          const additionSet = new Set(additions)
          const now = Date.now()
          const timeOf = (id: string) => {
            const entry = byId.get(id)
            if (entry) return entryActivityTime(entry)
            return additionSet.has(id) ? now : 0
          }
          const next = [...additions, ...kept].sort((a, b) => timeOf(b) - timeOf(a))
          if (next.length === 0) {
            clearReviewSession()
          } else {
            reviewIdsRef.current = next
            setReviewIds(next)
            bumpReview()
          }
        }
      }
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [hydrateFromToTidy, bumpReview, clearReviewSession])

  /** File ids are path hashes — follow a capture to its new id after rename / move. */
  const remapId = useCallback(
    (oldId: string, newId: string | undefined | null, patch?: Partial<CaptureRecord>) => {
      if (!newId) return
      if (newId !== oldId || patch) {
        // A reload may have listed the new id already — keep one entry per file.
        const hasOld = entriesRef.current.some((e) => e.id === oldId)
        const nextEntries = entriesRef.current
          .filter((e) => !hasOld || e.id === oldId || e.id !== newId)
          .map((e) => (e.id === oldId ? { ...e, ...patch, id: newId } : e))
        entriesRef.current = nextEntries
        setEntries(nextEntries)
      }
      if (newId === oldId) return
      if (oldId in rowsRef.current) {
        const next = { ...rowsRef.current }
        next[newId] = next[oldId]
        delete next[oldId]
        rowsRef.current = next
        setRows(next)
      }
      const review = reviewIdsRef.current
      if (review?.includes(oldId)) {
        const nextReview = remapReviewIds(review, oldId, newId)
        reviewIdsRef.current = nextReview
        setReviewIds(nextReview)
      }
      if (selectionRef.current.has(oldId)) {
        const sel = new Set<string>()
        selectionRef.current.forEach((id) => sel.add(id === oldId ? newId : id))
        // Remap isn't a real deselection — keep undo chrome on the new id.
        prevSelectionRef.current = sel
        commitSelection(sel, anchorRef.current === oldId ? newId : undefined)
      }
      setRenameTarget((t) => (t && t.id === oldId ? { ...t, id: newId } : t))
      setPreviewFromToTidyId((id) => (id === oldId ? newId : id))
      if (renameUndoRef.current?.captureId === oldId) {
        renameUndoRef.current = { ...renameUndoRef.current, captureId: newId }
      }
      if (renameRedoRef.current?.captureId === oldId) {
        renameRedoRef.current = { ...renameRedoRef.current, captureId: newId }
      }
    },
    [commitSelection]
  )

  /* — selection reconcile on list changes (Swift entries.map(\.id) onChange) — */

  useEffect(() => {
    if (!loaded) return
    const ids = entries.map((e) => e.id)
    const idSet = new Set(ids)
    for (const id of Array.from(reviewPinsRef.current.keys())) idSet.add(id)
    const prevIds = prevIdsRef.current
    prevIdsRef.current = ids

    const review = reviewIdsRef.current
    // Active To Tidy / bulk review: never let reload remap churn abandon the session.
    if (review && review.length > 0) {
      const next = new Set<string>()
      for (const id of review) {
        if (idSet.has(id) || reviewPinsRef.current.has(id)) next.add(id)
      }
      if (next.size > 0) {
        const sel = selectionRef.current
        const same = next.size === sel.size && Array.from(next).every((id) => sel.has(id))
        if (!same) {
          prevSelectionRef.current = next
          const anchor =
            anchorRef.current && next.has(anchorRef.current)
              ? undefined
              : (next.values().next().value ?? null)
          commitSelection(next, anchor)
        }
        return
      }
    }

    const sel = selectionRef.current
    if (keepsEmptySelectionRef.current) {
      const listChanged =
        prevIds.length > 0 && (prevIds.length !== ids.length || prevIds.some((id, i) => id !== ids[i]))
      if (sel.size === 0 && !listChanged) return
      keepsEmptySelectionRef.current = false
    }
    const remaining = new Set<string>()
    sel.forEach((id) => {
      if (idSet.has(id)) remaining.add(id)
    })
    const filteredIds = new Set(filteredEntries.map((e) => e.id))
    // Project page focus intentionally clears capture selection — don't yank it back.
    const projectPageFocus = Boolean(navFocusGroupRef.current)

    let next: Set<string>
    let anchor: string | null | undefined
    if (remaining.size > 0) {
      next = remaining
      if (anchorRef.current && !remaining.has(anchorRef.current)) {
        anchor = remaining.values().next().value ?? null
      }
    } else if (projectPageFocus) {
      next = new Set()
      anchor = null
    } else {
      const oldAnchor = prevIds.find((id) => sel.has(id))
      const oldIndex = oldAnchor ? prevIds.indexOf(oldAnchor) : -1
      if (oldIndex >= 0) {
        const after = prevIds[oldIndex + 1]
        const before = prevIds[oldIndex - 1]
        const pick =
          after && idSet.has(after) ? after : before && idSet.has(before) ? before : ids[0]
        next = pick ? new Set([pick]) : new Set()
        anchor = pick ?? null
      } else if (sel.size === 0 && ids[0]) {
        const first = filteredEntries[0]?.id ?? ids[0]
        next = new Set([first])
        anchor = first
      } else {
        next = new Set()
        anchor = null
      }
    }

    // Prune to the media-filtered list; fall back to the first visible row.
    const pruned = new Set<string>()
    next.forEach((id) => {
      if (filteredIds.has(id) || reviewPinsRef.current.has(id)) pruned.add(id)
    })
    if (pruned.size === 0) {
      if (projectPageFocus) return
      const first = filteredEntries[0]
      if (first) {
        commitSelection(new Set([first.id]), first.id)
      } else {
        commitSelection(new Set(), null)
      }
      return
    }
    const sameSelection = pruned.size === sel.size && Array.from(pruned).every((id) => sel.has(id))
    if (!sameSelection) {
      const keepAnchor = anchorRef.current !== null && pruned.has(anchorRef.current)
      commitSelection(
        pruned,
        anchor !== undefined ? anchor : keepAnchor ? undefined : (pruned.values().next().value ?? null)
      )
    } else if (anchor !== undefined) {
      anchorRef.current = anchor
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filteredEntries, loaded, reviewTick])

  /* Temporary undo affordance after accept / trash — dismiss when selection changes. */
  useEffect(() => {
    const deselected: string[] = []
    prevSelectionRef.current.forEach((id) => {
      if (!selection.has(id)) deselected.push(id)
    })
    prevSelectionRef.current = selection
    const review = new Set(reviewIdsRef.current ?? [])
    for (const id of deselected) {
      const row = rowsRef.current[id]
      if (!row) continue
      // Stay in an active review session as a tombstone — don't yank undo chrome.
      if (row.acceptedSnapshot && !review.has(id)) removeRow(id)
      if (row.trashed && !review.has(id)) {
        // Drop the tombstone from the list — file stays in Trash.
        removeRow(id)
        const nextEntries = entriesRef.current.filter((e) => e.id !== id)
        entriesRef.current = nextEntries
        setEntries(nextEntries)
      }
    }
  }, [selection, removeRow])

  const selectedEntries = useMemo(
    () => entries.filter((e) => selection.has(e.id)),
    [entries, selection]
  )
  const selectedEntry = selectedEntries[0] ?? null

  /** To Tidy / bulk review list — To Tidy stays newest-activity-first, manual bulk stays pinned. */
  const reviewEntries = useMemo(() => {
    if (!reviewIds || reviewIds.length === 0) return selectedEntries
    const byId = new Map(entries.map((e) => [e.id, e]))
    Array.from(reviewPinsRef.current.entries()).forEach(([id, pin]) => {
      if (!byId.has(id)) byId.set(id, pin)
    })
    const list = reviewIds.map((id) => byId.get(id)).filter((e): e is CaptureRecord => Boolean(e))
    return reviewFromQueueRef.current ? sortByLatestActivity(list) : list
  }, [reviewIds, entries, selectedEntries, reviewTick])

  // Keep bulk review mounted for the whole session, even if entries briefly lag remap.
  const showBulkReview = (reviewIds !== null && reviewIds.length > 0) || selectedEntries.length >= 2
  const isOnToTidy = !chatOpen && showBulkReview && reviewFromQueueRef.current
  const isPreviewFromToTidy = Boolean(
    !chatOpen && !showBulkReview && selectedEntry && previewFromToTidyId === selectedEntry.id
  )
  const [isImportDropActive, setIsImportDropActive] = useState(false)
  const [toTidyScrollTopTick, setToTidyScrollTopTick] = useState(0)

  useEffect(() => {
    if (previewFromToTidyId && !isPreviewFromToTidy) setPreviewFromToTidyId(null)
  }, [previewFromToTidyId, isPreviewFromToTidy])

  useEffect(() => {
    if (!isOnToTidy) setIsImportDropActive(false)
  }, [isOnToTidy])

  useEffect(() => {
    const clear = () => setIsImportDropActive(false)
    window.addEventListener('blur', clear)
    window.addEventListener('dragend', clear)
    return () => {
      window.removeEventListener('blur', clear)
      window.removeEventListener('dragend', clear)
    }
  }, [])

  /** Show files that just arrived in To Tidy, when its list is already open. */
  const addToOpenToTidy = useCallback(
    (ids: string[]) => {
      if (ids.length === 0 || !reviewFromQueueRef.current || !reviewIdsRef.current) return
      const byId = new Map(entriesRef.current.map((e) => [e.id, e]))
      reviewPinsRef.current.forEach((pin, id) => {
        if (!byId.has(id)) byId.set(id, pin)
      })
      const nextReview = Array.from(new Set([...ids, ...reviewIdsRef.current])).sort(
        (a, b) => entryActivityTime(byId.get(b)) - entryActivityTime(byId.get(a))
      )
      reviewIdsRef.current = nextReview
      setReviewIds(nextReview)
      setToTidyScrollTopTick((n) => n + 1)
      bumpReview()
    },
    [bumpReview]
  )

  const handleImportDroppedImages = useCallback(
    async (fileList: FileList) => {
      const files = Array.from(fileList).filter(isImageFile)
      if (files.length === 0) return
      const payload: ImportImageInput[] = []
      for (const file of files) {
        const filePath = window.grabbit.getPathForFile(file)
        if (filePath) {
          payload.push({ path: filePath })
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (bytes.byteLength > 0) {
            payload.push({ name: file.name, mimeType: file.type || undefined, bytes })
          }
        }
      }
      if (payload.length === 0) return
      const imported = (await window.grabbit.historyImportImages(payload)) as CaptureRecord[]
      if (!Array.isArray(imported) || imported.length === 0) return

      const importedIds = new Set(imported.map((c) => c.id))
      const nextEntries = sortByLatestActivity([
        ...imported,
        ...entriesRef.current.filter((e) => !importedIds.has(e.id))
      ])
      entriesRef.current = nextEntries
      setEntries(nextEntries)

      addToOpenToTidy(imported.map((c) => c.id))
      scheduleReload()
    },
    [addToOpenToTidy, scheduleReload]
  )

  /* — sidebar click handling — */

  const beginRename = (entry: CaptureRecord, site: 'sidebar' | 'preview') => {
    if (rowsRef.current[entry.id]?.trashed) return
    commitSelection(new Set([entry.id]), entry.id)
    setRenameDraft(nameOf(entry))
    setRenameTarget({ id: entry.id, site })
  }

  const commitRename = async (
    overrideName?: string,
    target: { id: string } | null = renameTarget
  ): Promise<CaptureRecord | null> => {
    let renamed: CaptureRecord | null = null
    setRenameTarget(null)
    if (!target) return null
    const entry = entriesRef.current.find((e) => e.id === target.id)
    const trimmed = (overrideName ?? renameDraft).trim()
    if (!entry || !trimmed || trimmed === entry.displayName) return null
    const previousName = nameOf(entry)
    const hadUndo = renameUndoRef.current
    renameIsLatestRef.current = true
    const run = (async () => {
      const res = (await window.grabbit.historyRename(entry.id, trimmed)) as CaptureRecord | null
      if (res) {
        renamed = res
        remapId(entry.id, res.id, patchOf(res))
        // Name is settled — the suggestion bar stops offering it.
        if (rowsRef.current[res.id]?.revealsSuggestion) {
          updateRow(res.id, (r) => {
            r.selectedName = nameOf(res)
          })
        }
        renameUndoRef.current = {
          captureId: res.id,
          previousName,
          appliedName: nameOf(res)
        }
        renameRedoRef.current = null
        renameIsLatestRef.current = true
      } else if (!hadUndo) {
        renameIsLatestRef.current = false
      }
      scheduleReload()
    })()
    renameTaskRef.current = run
    await run
    return renamed
  }

  const undoFileRename = async () => {
    await renameTaskRef.current
    const pending = renameUndoRef.current
    if (!pending) return
    const entry = entriesRef.current.find((e) => e.id === pending.captureId)
    if (!entry) {
      renameUndoRef.current = null
      renameIsLatestRef.current = false
      return
    }
    const run = (async () => {
      const res = (await window.grabbit.historyRename(
        entry.id,
        pending.previousName
      )) as CaptureRecord | null
      if (!res) return
      remapId(entry.id, res.id, patchOf(res))
      renameRedoRef.current = {
        captureId: res.id,
        previousName: pending.previousName,
        appliedName: pending.appliedName
      }
      renameUndoRef.current = null
      renameIsLatestRef.current = true
      scheduleReload()
    })()
    renameTaskRef.current = run
    await run
  }

  const redoFileRename = async () => {
    await renameTaskRef.current
    const pending = renameRedoRef.current
    if (!pending) return
    const entry = entriesRef.current.find((e) => e.id === pending.captureId)
    if (!entry) {
      renameRedoRef.current = null
      renameIsLatestRef.current = false
      return
    }
    const run = (async () => {
      const res = (await window.grabbit.historyRename(
        entry.id,
        pending.appliedName
      )) as CaptureRecord | null
      if (!res) return
      remapId(entry.id, res.id, patchOf(res))
      renameUndoRef.current = {
        captureId: res.id,
        previousName: pending.previousName,
        appliedName: pending.appliedName
      }
      renameRedoRef.current = null
      renameIsLatestRef.current = true
      scheduleReload()
    })()
    renameTaskRef.current = run
    await run
  }

  const selectRange = useCallback(
    (endId: string) => {
      const ordered = selectableIdsRef.current
      const endIndex = ordered.indexOf(endId)
      if (endIndex < 0) {
        commitSelection(new Set([endId]), endId)
        return
      }
      const sel = selectionRef.current
      let startId = anchorRef.current
      if (!startId) {
        const idxs = Array.from(sel).map((id) => ordered.indexOf(id)).filter((i) => i >= 0)
        startId = idxs.length ? ordered[Math.min(...idxs)] : endId
      }
      const startIndex = ordered.indexOf(startId)
      if (startIndex < 0) {
        commitSelection(new Set([endId]), endId)
        return
      }
      const lower = Math.min(startIndex, endIndex)
      const upper = Math.max(startIndex, endIndex)
      commitSelection(new Set(ordered.slice(lower, upper + 1)), anchorRef.current ? undefined : startId)
    },
    [commitSelection]
  )

  const handleRowClick = (e: ReactMouseEvent, entry: CaptureRecord) => {
    setChatOpen(false)
    // Tombstones are single-select only (undo chrome).
    if (rowsRef.current[entry.id]?.trashed) {
      clearReviewSession()
      commitSelection(new Set([entry.id]), entry.id)
      return
    }

    const hasModifier = e.shiftKey || e.metaKey || e.ctrlKey || e.altKey
    const now = Date.now()
    const last = lastClickRef.current
    if (!hasModifier && last && last.id === entry.id && now - last.at <= 500) {
      lastClickRef.current = null
      beginRename(entry, 'sidebar')
      return
    }
    lastClickRef.current = { id: entry.id, at: now }

    if (e.shiftKey) {
      selectRange(entry.id)
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(selectionRef.current)
      if (next.has(entry.id)) next.delete(entry.id)
      else next.add(entry.id)
      commitSelection(next, entry.id)
    } else {
      // Plain click leaves bulk / To Tidy review.
      clearReviewSession()
      commitSelection(new Set([entry.id]), entry.id)
    }
  }

  const toggleGroupExpanded = (name: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const scrollSidebarItemIntoView = (id: string) => {
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`.library-item[data-capture-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  }

  const openFirstSearchResult = () => {
    const first = search.isSearching ? sidebarNavItemsRef.current[0] : undefined
    if (!first) return
    // The arrow keys move through the list once the field has let go of them.
    searchInputRef.current?.blur()
    if (first.kind === 'group') {
      focusGroupHeader(first.name)
      return
    }
    const { id } = first
    setChatOpen(false)
    clearReviewSession()
    commitSelection(new Set([id]), id)
    scrollSidebarItemIntoView(id)
  }

  const focusGroupHeader = useCallback(
    (name: string) => {
      setChatOpen(false)
      navFocusGroupRef.current = name
      setNavFocusGroup(name)
      commitSelection(new Set(), null)
      clearReviewSession()
      requestAnimationFrame(() => {
        if (navFocusGroupRef.current !== name) return
        const el = document.querySelector<HTMLElement>(
          `.library-group__name-btn[data-group-name="${CSS.escape(name)}"]`
        )
        el?.focus()
        el?.scrollIntoView({ block: 'nearest' })
      })
    },
    [clearReviewSession, commitSelection]
  )

  const openNewChat = useCallback(() => {
    clearReviewSession()
    navFocusGroupRef.current = null
    setNavFocusGroup(null)
    commitSelection(new Set(), null)
    setActiveChatId(null)
    setChatRequest({ kind: 'new', token: Date.now() })
    setChatOpen(true)
  }, [clearReviewSession, commitSelection])

  const clearChatUnread = useCallback((id: string) => {
    setUnreadChatIds((prev) => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }, [])

  const openChatThread = useCallback(
    (id: string) => {
      clearReviewSession()
      navFocusGroupRef.current = null
      setNavFocusGroup(null)
      commitSelection(new Set(), null)
      clearChatUnread(id)
      setActiveChatId(id)
      setChatRequest({ kind: 'open', id, token: Date.now() })
      setChatOpen(true)
    },
    [clearChatUnread, clearReviewSession, commitSelection]
  )

  const handleChatLoadingChange = useCallback(
    (id: string, loading: boolean, threads?: LibraryChatThreadSummary[]) => {
      if (threads) setChatThreads(threads)
      setLoadingChatIds((prev) => {
        const has = prev.has(id)
        if (has === loading) return prev
        const next = new Set(prev)
        if (loading) next.add(id)
        else next.delete(id)
        return next
      })
      if (loading) clearChatUnread(id)
    },
    [clearChatUnread]
  )

  const handleChatReplyReady = useCallback(
    (id: string, threads?: LibraryChatThreadSummary[]) => {
      if (threads) setChatThreads(threads)
      if (!(chatOpenRef.current && activeChatIdRef.current === id)) {
        setUnreadChatIds((prev) => {
          if (prev.has(id)) return prev
          const next = new Set(prev)
          next.add(id)
          return next
        })
      }
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = (await window.grabbit.libraryChatList()) as LibraryChatThreadSummary[]
        if (!cancelled && Array.isArray(list)) setChatThreads(list)
      } catch {
        /* ignore */
      }
    })()
    const unsubscribe = window.grabbit.onLibraryChatChanged?.((list) => {
      if (!cancelled && Array.isArray(list)) setChatThreads(list as LibraryChatThreadSummary[])
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  /* — moves — */

  const moveEntryToProject = useCallback(
    async (id: string, project: string): Promise<CaptureRecord | null> => {
      const res = (await window.grabbit.historyUpdate(id, { projectTag: project })) as CaptureRecord | null
      if (res) {
        remapId(id, res.id, patchOf(res))
        // Folder is settled — keep the chosen one over the suggested one.
        if (rowsRef.current[res.id]?.revealsSuggestion) {
          updateRow(res.id, (r) => {
            r.selectedProject = projectOf(res) ?? ''
          })
        }
      }
      scheduleReload()
      return res ?? null
    },
    [remapId, scheduleReload, updateRow]
  )

  const clearDragState = useCallback(() => {
    draggingIdsRef.current = null
    draggingProjectRef.current = null
    setDropTarget(null)
  }, [])

  /** True when dropping would move at least one dragged capture into this group. */
  const canDropOnGroup = useCallback((groupName: string) => {
    const ids = draggingIdsRef.current
    if (!ids?.length) return false
    return ids.some((id) => {
      const entry = entriesRef.current.find((e) => e.id === id)
      if (!entry) return false
      const current = projectOf(entry) ?? NONE_GROUP
      return !sameCI(current, groupName)
    })
  }, [])

  /** True when dropping a project folder would merge into this group. */
  const canDropProjectOnGroup = useCallback((groupName: string) => {
    const from = draggingProjectRef.current
    if (!from || groupName === NONE_GROUP) return false
    return !sameCI(from, groupName)
  }, [])

  const moveCaptures = async (ids: string[], groupName: string) => {
    clearDragState()
    for (const id of ids) {
      const entry = entriesRef.current.find((e) => e.id === id)
      if (!entry) continue
      const current = projectOf(entry)
      if (groupName === NONE_GROUP) {
        if (current) await moveEntryToProject(id, '')
      } else if (!current || !sameCI(current, groupName)) {
        await moveEntryToProject(id, groupName)
      }
    }
    setExpandedGroups((prev) => new Set(prev).add(groupName))
  }

  /** Dropped on To Tidy: out of their projects, back in the queue. */
  const moveCapturesToTidy = async (ids: string[]) => {
    clearDragState()
    const moved: string[] = []
    for (const id of ids) {
      const entry = entriesRef.current.find((e) => e.id === id)
      if (!entry || !projectOf(entry)) continue
      try {
        const res = await moveEntryToProject(id, '')
        if (!res) continue
        moved.push(res.id)
        // No longer tidied — drop the finished state so it can be reviewed again.
        if (rowsRef.current[res.id]?.acceptedSnapshot) {
          updateRow(res.id, (r) => {
            r.acceptedSnapshot = null
            r.acceptHandoffName = null
            r.acceptHandoffProject = null
          })
        }
      } catch {
        /* one file that can't move shouldn't stop the rest */
      }
    }
    addToOpenToTidy(moved)
  }

  /* — Tidy — */

  /** User-scheduled (run-now) or currently loading — second Tidy click cancels. */
  const isSuggestionActive = (id: string) =>
    scheduledRef.current.includes(id) || rowsRef.current[id]?.isLoading === true

  const cancelSuggestions = useCallback(
    (ids: Iterable<string>) => {
      const idSet = new Set(ids)
      if (idSet.size === 0) return
      scheduledRef.current = scheduledRef.current.filter((id) => !idSet.has(id))
      idSet.forEach((id) => {
        updateRow(id, (r) => {
          r.isLoading = false
        })
      })
      void window.grabbit.toTidyCancel(Array.from(idSet)).then((raw) => {
        const snap = raw as ToTidySnapshot
        setToTidy(snap)
        hydrateFromToTidy(snap)
      })
    },
    [hydrateFromToTidy, updateRow]
  )

  const requestSuggestions = useCallback(
    (ids: Iterable<string>) => {
      const idSet = new Set(ids)
      const targets = entriesRef.current.filter((e) => idSet.has(e.id))
      if (targets.length === 0) return
      // Second click on a loading/scheduled target cancels only those ids.
      const active = targets.filter((e) => isSuggestionActive(e.id)).map((e) => e.id)
      if (active.length > 0) {
        cancelSuggestions(active)
        return
      }
      const runIds: string[] = []
      for (const entry of targets) {
        updateRow(entry.id, (r) => {
          // Manual Tidy — show progress immediately; main flips to loading next.
          r.isLoading = true
          r.suggestion = null
          r.didCompleteWithoutSuggestion = false
          r.selectedName = null
          r.nameChosen = false
          r.selectedProject = null
          r.acceptedSnapshot = null
        })
        if (!scheduledRef.current.includes(entry.id)) scheduledRef.current.push(entry.id)
        runIds.push(entry.id)
      }
      void window.grabbit.toTidyRunNow(runIds).then((raw) => {
        const snap = raw as ToTidySnapshot
        setToTidy(snap)
        hydrateFromToTidy(snap)
      })
    },
    [cancelSuggestions, hydrateFromToTidy, updateRow]
  )

  /** Tidy the capture open in the preview and show its suggestion bar when ready. */
  const tidyOpenCapture = (id: string) => {
    // Opening an untidied capture already started a quiet run — surface it
    // rather than letting the toggle cancel it.
    const isQuietRun = isSuggestionActive(id) && !rowsRef.current[id]?.revealsSuggestion
    if (!isQuietRun) requestSuggestions([id])
    const reveals = isSuggestionActive(id)
    updateRow(id, (r) => {
      r.revealsSuggestion = reveals
    })
  }

  const hideSuggestionBar = useCallback(
    (id: string) => {
      updateRow(id, (r) => {
        r.revealsSuggestion = false
      })
      // Drops the suggestion too if its draft already left the queue.
      hydrateFromToTidy(toTidyRef.current)
    },
    [hydrateFromToTidy, updateRow]
  )

  // The suggested name was taken (or already matched) — put the bar away.
  useEffect(() => {
    if (!selectedEntry) return
    const row = rows[selectedEntry.id]
    if (!row?.revealsSuggestion || !row.suggestion) return
    if (!openSuggestedName(selectedEntry, row)) hideSuggestionBar(selectedEntry.id)
  }, [selectedEntry, rows, hideSuggestionBar])

  const setSuggestedName = (name: string, id: string) =>
    updateRow(id, (r) => {
      r.selectedName = name
      r.nameChosen = true
    })
  const setSuggestedProject = (project: string, id: string) =>
    updateRow(id, (r) => {
      r.selectedProject = project
    })
  const clearSuggestedProject = (id: string) =>
    updateRow(id, (r) => {
      // Empty string = explicit None; keeps the picker visible.
      r.selectedProject = ''
    })

  const clearAcceptState = (r: RowState) => {
    r.suggestion = null
    r.revealsSuggestion = false
    r.didCompleteWithoutSuggestion = false
    r.selectedName = null
    r.nameChosen = false
    r.selectedProject = null
    r.isLoading = false
    r.acceptHandoffName = null
    r.acceptHandoffProject = null
    r.slidesNameOnAccept = false
    r.slidesProjectOnAccept = false
    r.isAccepting = false
  }

  const dismissSuggestion = (id: string) => {
    acceptTokensRef.current.delete(id)
    updateRow(id, clearAcceptState)
    void window.grabbit.toTidyDismiss(id)
  }

  const dismissAllSuggestions = (ids: Iterable<string>) => {
    for (const id of Array.from(ids)) {
      const r = rowsRef.current[id]
      if (!r) continue
      if (!(r.suggestion || r.didCompleteWithoutSuggestion || r.isAccepting)) continue
      acceptTokensRef.current.delete(id)
      updateRow(id, clearAcceptState)
      void window.grabbit.toTidyDismiss(id)
    }
  }

  const acceptSuggestion = async (id: string, token: string) => {
    const entry = entriesRef.current.find((e) => e.id === id)
    const row = rowsRef.current[id]
    if (!entry || !row || !row.suggestion) return
    const snapshot: CaptureLocationSnapshot & { captureId: string } = {
      captureId: id,
      name: nameOf(entry),
      directoryPath: dirname(entry.path),
      projectTag: projectOf(entry)
    }
    const suggestion: OrganizeSuggestion = {
      ...row.suggestion,
      captureId: id,
      suggestedName: effectiveName(row),
      suggestedProject: effectiveProject(row)
    }
    let result: OrganizeApplyResult | null = null
    try {
      result = (await window.grabbit.organizeApply(suggestion)) as OrganizeApplyResult | null
    } catch (err) {
      console.warn('organizeApply failed', err)
      result = null
    }
    if (acceptTokensRef.current.get(id) !== token) return
    acceptTokensRef.current.delete(id)
    if (!result) {
      updateRow(id, (r) => {
        r.isAccepting = false
        r.acceptHandoffName = null
        r.acceptHandoffProject = null
        r.slidesNameOnAccept = false
        r.slidesProjectOnAccept = false
      })
      // Rename may have landed on disk even when apply aborted — resync ids/paths.
      scheduleReload()
      return
    }
    snapshot.captureId = result.captureId
    const pinned: CaptureRecord = {
      ...entry,
      id: result.captureId,
      path: result.path,
      displayName: result.name,
      projectTag: result.projectTag ?? undefined
    }
    // If accept happened outside an explicit To Tidy open, start a review session
    // from the current multi-selection so the tombstone has somewhere to live.
    if (!reviewIdsRef.current) {
      const ordered = Array.from(selectionRef.current)
      if (!ordered.includes(id)) ordered.unshift(id)
      beginReviewSession(ordered)
    }
    pinReviewEntry(pinned, id)
    updateRow(id, (r) => {
      clearAcceptState(r)
      r.acceptedSnapshot = snapshot
    })
    remapId(id, result.captureId, patchOfResult(result))
    // Remap moves row state; re-assert tombstone on the post-move id.
    if (result.captureId !== id) {
      updateRow(result.captureId, (r) => {
        clearAcceptState(r)
        r.acceptedSnapshot = snapshot
      })
    }
    // Keep selection locked to the review list through the reload.
    const review = reviewIdsRef.current
    if (review && review.length > 0) {
      const sel = new Set(review)
      prevSelectionRef.current = sel
      commitSelection(sel, anchorRef.current && sel.has(anchorRef.current) ? undefined : review[0])
    }
    scheduleReload()
  }

  /** Slide-up changed fields, wait for the motion, then apply. */
  const acceptWithMotion = async (id: string) => {
    const entry = entriesRef.current.find((e) => e.id === id)
    const row = rowsRef.current[id]
    if (!entry || !row || !row.suggestion || row.isAccepting) return

    // Ensure Accept always has a review session to collapse into.
    if (!reviewIdsRef.current) {
      const ordered =
        selectedEntries.length > 0
          ? selectedEntries.map((e) => e.id)
          : Array.from(selectionRef.current)
      if (!ordered.includes(id)) ordered.unshift(id)
      beginReviewSession(ordered.length ? ordered : [id])
    }

    const nextName = showsNameEditor(row) ? effectiveName(row) : null
    const nextProject = showsProjectPicker(row) ? effectiveProject(row) ?? NONE_GROUP : null
    const currentProject = projectOf(entry) ?? NONE_GROUP
    const nameChanges = nextName !== null && !sameCI(nextName, nameOf(entry))
    const projectChanges = nextProject !== null && !sameCI(nextProject, currentProject)

    const token = `${id}:${Date.now()}`
    acceptTokensRef.current.set(id, token)
    updateRow(id, (r) => {
      r.isAccepting = true
      r.slidesNameOnAccept = nameChanges
      r.slidesProjectOnAccept = projectChanges
    })

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    if (acceptTokensRef.current.get(id) !== token) return

    if (nameChanges || projectChanges) {
      updateRow(id, (r) => {
        if (nameChanges) r.acceptHandoffName = nextName
        if (projectChanges) r.acceptHandoffProject = nextProject
      })
      await new Promise<void>((resolve) => window.setTimeout(resolve, SUGGESTION_ACCEPT_MS))
      if (acceptTokensRef.current.get(id) !== token) return
    }
    await acceptSuggestion(id, token)
  }

  const acceptAllSuggestions = (ids: Iterable<string>) => {
    for (const id of Array.from(ids)) {
      const s = rowsRef.current[id]?.suggestion
      if (!s || s.confidence < ACCEPT_ALL_MIN_CONFIDENCE) continue
      void acceptWithMotion(id)
    }
  }

  const revertSuggestion = async (id: string) => {
    const snapshot = rowsRef.current[id]?.acceptedSnapshot
    if (!snapshot) return
    const result = (await window.grabbit.organizeRevert({
      ...snapshot,
      captureId: id
    })) as OrganizeApplyResult | null
    const nextId = result?.captureId ?? id
    if (result) remapId(id, result.captureId, patchOfResult(result))
    // Clear tidied chrome but keep the capture in the review list.
    removeRow(nextId)
    if (nextId !== id) removeRow(id)
    scheduleReload()
  }

  /* — banner — */

  const loadingCount = useMemo(() => Object.values(rows).filter((r) => r.isLoading).length, [rows])
  const awaitingCount = useMemo(() => Object.values(rows).filter((r) => r.suggestion).length, [rows])
  const waitingCount = Math.max(awaitingCount, toTidy.readyCount)
  const unfiledCount = useMemo(
    () => entries.filter((e) => !projectOf(e) && !rows[e.id]?.trashed).length,
    [entries, rows]
  )
  const showToTidyEntry =
    toTidy.candidateCount > 0 || toTidy.readyCount > 0 || toTidy.isWorking || unfiledCount > 0
  const showsFooter = showToTidyEntry || loadingCount > 0 || waitingCount > 0

  const openActivityInBulk = () => {
    setChatOpen(false)
    const active = new Set(
      Object.entries(rows)
        .filter(([, r]) => r.isLoading || r.suggestion || r.acceptedSnapshot)
        .map(([id]) => id)
    )
    if (active.size === 0) return
    const ordered = entries.map((e) => e.id).filter((id) => active.has(id))
    const ids = ordered.length ? ordered : Array.from(active)
    const sel = new Set(ids)
    beginReviewSession(ids)
    commitSelection(sel, ids[0] ?? null)
    if (groupBy === 'project') {
      setExpandedGroups((prev) => {
        const next = new Set(prev)
        for (const g of projectGroups) {
          if (g.entries.some((e) => sel.has(e.id))) next.add(g.name)
        }
        return next
      })
    }
  }

  /** Open the To Tidy review list — select candidates and hydrate pre-queued suggestions. */
  const openToTidy = (excludeIds?: Iterable<string>): boolean => {
    setChatOpen(false)
    const exclude = new Set(excludeIds ?? [])
    const snap = toTidyRef.current
    hydrateFromToTidy(snap)
    void window.grabbit.toTidyNudge()

    const byId = new Map(entries.map((e) => [e.id, e]))
    const usable = (id: string) =>
      byId.has(id) && !exclude.has(id) && !rowsRef.current[id]?.trashed
    const fromQueue = snap.drafts.map((d) => d.captureId).filter(usable)
    const ordered = Array.from(
      new Set(
        fromQueue.length > 0
          ? fromQueue
          : entries.filter((e) => needsTidying(e) && usable(e.id)).map((e) => e.id)
      )
    ).sort((a, b) => entryActivityTime(byId.get(b)) - entryActivityTime(byId.get(a)))
    if (ordered.length === 0) return false

    const sel = new Set(ordered)
    beginReviewSession(ordered)
    reviewFromQueueRef.current = true
    commitSelection(sel, ordered[0] ?? null)
    if (groupBy === 'project') {
      setExpandedGroups((prev) => {
        const next = new Set(prev)
        for (const g of projectGroups) {
          if (g.entries.some((e) => sel.has(e.id))) next.add(g.name)
        }
        return next
      })
    }
    return true
  }

  /* — create project — */

  const beginCreateProject = (id: string) => {
    const row = rowsRef.current[id]
    const entry = entriesRef.current.find((e) => e.id === id)
    const draft = (row && effectiveProject(row)) || (entry && projectOf(entry)) || ''
    setCreateProject({ id, draft })
  }

  const createEmptyProject = async (draft: string) => {
    let result: CreateProjectResult
    try {
      result = (await window.grabbit.libraryCreateProject(draft)) as CreateProjectResult
    } catch {
      result = { ok: false, reason: 'failed' }
    }
    if (!result.ok) {
      const error =
        result.reason === 'exists'
          ? 'A project with that name already exists.'
          : result.reason === 'invalid'
            ? 'That name can’t be used. Try another.'
            : 'Couldn’t create the project. Try again.'
      setCreateProject((prev) => (prev && prev.id === null ? { ...prev, error } : prev))
      return
    }
    const { name } = result
    setCreateProject(null)
    setProjects((prev) => (prev.some((p) => sameCI(p, name)) ? prev : [...prev, name]))
    scheduleReload()
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-group-name="${CSS.escape(name)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  }

  const confirmCreateProject = () => {
    const target = createProject
    if (!target) return
    if (target.id === null) {
      if (target.draft.trim()) void createEmptyProject(target.draft)
      return
    }
    setCreateProject(null)
    const name = sanitizeProjectName(target.draft)
    if (!name) return
    // Bulk review still edits a pending suggestion; preview applies the move immediately.
    const inBulkSuggest =
      Boolean(reviewIdsRef.current) && Boolean(rowsRef.current[target.id]?.suggestion)
    if (inBulkSuggest) setSuggestedProject(name, target.id)
    else void moveEntryToProject(target.id, name)
  }

  /* — project rename / delete — */

  const beginProjectRename = (name: string) => {
    if (name === NONE_GROUP) return
    setRenameTarget(null)
    setContextMenu(null)
    setProjectRenameDraft(name)
    setProjectRenameTarget(name)
  }

  const cancelProjectRename = () => {
    setProjectRenameTarget(null)
  }

  const rewriteSuggestionProjects = (from: string, to: string) => {
    const next = { ...rowsRef.current }
    let changed = false
    for (const id of Object.keys(next)) {
      const row = { ...next[id] }
      let rowChanged = false
      if (row.selectedProject && sameCI(row.selectedProject, from)) {
        row.selectedProject = to
        rowChanged = true
      }
      if (row.suggestion?.suggestedProject && sameCI(row.suggestion.suggestedProject, from)) {
        row.suggestion = { ...row.suggestion, suggestedProject: to }
        rowChanged = true
      }
      if (row.suggestion?.projectRecommendations?.some((r) => sameCI(r.project, from))) {
        row.suggestion = {
          ...row.suggestion,
          projectRecommendations: row.suggestion.projectRecommendations.map((r) =>
            sameCI(r.project, from) ? { ...r, project: to } : r
          )
        }
        rowChanged = true
      }
      if (row.acceptHandoffProject && sameCI(row.acceptHandoffProject, from)) {
        row.acceptHandoffProject = to
        rowChanged = true
      }
      if (rowChanged) {
        next[id] = row
        changed = true
      }
    }
    if (changed) {
      rowsRef.current = next
      setRows(next)
    }
  }

  /** Keep a renamed project open and selected, and suggestions pointing at it. */
  const followProjectRename = (from: string, to: string) => {
    setExpandedGroups((prev) => {
      if (!prev.has(from)) return prev
      const next = new Set(prev)
      next.delete(from)
      next.add(to)
      return next
    })
    if (navFocusGroupRef.current && sameCI(navFocusGroupRef.current, from)) {
      navFocusGroupRef.current = to
      setNavFocusGroup(to)
    }
    rewriteSuggestionProjects(from, to)
  }

  /** Moved or renamed in Finder: keep what is open, selected or suggested on the same files. */
  const followFinderRef = useRef((_changes: FinderChanges) => {})
  followFinderRef.current = ({ captures, projects: renamed }) => {
    for (const { from, to } of renamed) {
      followProjectRename(from, to)
      setProjects((prev) => prev.map((p) => (p === from ? to : p)))
    }
    for (const { fromId, toId, path, displayName, projectTag } of captures) {
      remapId(fromId, toId, { path, displayName, projectTag })
    }
    scheduleReload()
  }
  useEffect(
    () => window.grabbit.onHistoryFollowed((changes) => followFinderRef.current(changes)),
    []
  )

  const commitProjectRename = async () => {
    const oldName = projectRenameTarget
    setProjectRenameTarget(null)
    if (!oldName) return
    const trimmed = projectRenameDraft.trim()
    if (!trimmed || trimmed === oldName) return
    const newName = sanitizeProjectName(trimmed)
    if (!newName || sameCI(newName, NONE_GROUP)) return
    if (sameCI(newName, oldName) && newName === oldName) return

    const result = (await window.grabbit.libraryRenameProject(oldName, newName)) as {
      ok: boolean
      from?: string
      to?: string
      remaps?: Array<{ fromId: string; toId: string }>
    }
    if (!result?.ok || !result.to) return

    followProjectRename(oldName, result.to)
    for (const remap of result.remaps ?? []) {
      remapId(remap.fromId, remap.toId)
    }
    scheduleReload()
  }

  const confirmMergeProjects = async () => {
    const pending = mergeConfirm
    setMergeConfirm(null)
    if (!pending) return
    const result = (await window.grabbit.libraryMergeProjects(pending.from, pending.to)) as {
      ok: boolean
      from?: string
      to?: string
      remaps?: Array<{ fromId: string; toId: string }>
    }
    if (!result?.ok || !result.to) return

    let finalName = result.to
    const remaps = [...(result.remaps ?? [])]
    const renameTo = pending.as?.trim()
    if (renameTo && !sameCI(renameTo, result.to)) {
      const renamed = (await window.grabbit.libraryRenameProject(result.to, renameTo)) as {
        ok: boolean
        from?: string
        to?: string
        remaps?: Array<{ fromId: string; toId: string }>
      }
      if (renamed?.ok && renamed.to) {
        finalName = renamed.to
        for (const remap of renamed.remaps ?? []) remaps.push(remap)
      }
    }

    setExpandedGroups((prev) => {
      const next = new Set(prev)
      next.delete(pending.from)
      next.delete(result.to!)
      next.add(finalName)
      return next
    })
    if (
      navFocusGroupRef.current &&
      (sameCI(navFocusGroupRef.current, pending.from) ||
        sameCI(navFocusGroupRef.current, result.to!))
    ) {
      navFocusGroupRef.current = finalName
      setNavFocusGroup(finalName)
    }
    rewriteSuggestionProjects(pending.from, finalName)
    if (!sameCI(result.to, finalName)) rewriteSuggestionProjects(result.to, finalName)
    setProjects((prev) => {
      const without = prev.filter(
        (p) =>
          !sameCI(p, pending.from) && !sameCI(p, result.to!) && !sameCI(p, finalName)
      )
      return [...without, finalName].sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' })
      )
    })
    for (const remap of remaps) {
      remapId(remap.fromId, remap.toId)
    }
    setChatMergeNotice({
      from: pending.from,
      into: finalName,
      remaps,
      token: Date.now()
    })
    scheduleReload()
  }

  /** Asks first when more would go than the project shows. */
  const requestTrashProject = async (name: string) => {
    const contents = await window.grabbit.libraryProjectContents()
    setProjectContents(contents)
    const note = alsoMovesNote(contents[name])
    if (note) setTrashProject({ name, note })
    else await deleteProjectFolder(name)
  }

  const deleteProjectFolder = async (name: string) => {
    if (name === NONE_GROUP) return
    const result = (await window.grabbit.libraryDeleteProject(name)) as {
      ok: boolean
      removedIds?: string[]
    }
    if (!result?.ok) return

    const removed = new Set(result.removedIds ?? [])
    if (removed.size) {
      const nextEntries = entriesRef.current.filter((e) => !removed.has(e.id))
      entriesRef.current = nextEntries
      setEntries(nextEntries)
      const nextRows = { ...rowsRef.current }
      for (const id of Array.from(removed)) delete nextRows[id]
      rowsRef.current = nextRows
      setRows(nextRows)
      if (Array.from(selectionRef.current).some((id) => removed.has(id))) {
        const sel = new Set(Array.from(selectionRef.current).filter((id) => !removed.has(id)))
        commitSelection(sel)
      }
    }
    setProjects((prev) => prev.filter((p) => !sameCI(p, name)))
    setExpandedGroups((prev) => {
      if (!prev.has(name)) return prev
      const next = new Set(prev)
      next.delete(name)
      return next
    })
    if (navFocusGroupRef.current && sameCI(navFocusGroupRef.current, name)) {
      navFocusGroupRef.current = null
      setNavFocusGroup(null)
    }
    if (projectRenameTarget && sameCI(projectRenameTarget, name)) {
      setProjectRenameTarget(null)
    }
    scheduleReload()
  }

  /* — destructive / misc — */

  const showInFinder = (id: string) => {
    const trashed = rowsRef.current[id]?.trashed
    if (trashed) {
      // Re-resolve when trashPath was missing/stale (repeat trash conflict names).
      void window.grabbit.historyRevealTrashed({
        originalPath: trashed.record.path,
        trashPath: trashed.trashPath
      })
      return
    }
    void window.grabbit.historyReveal(id)
  }

  const undoTrash = async (id: string): Promise<string | null> => {
    const pending = rowsRef.current[id]?.trashed
    if (!pending) return null
    const restored = (await window.grabbit.historyRestore({
      record: pending.record,
      // May be empty when Trash listing lagged; main re-resolves by basename.
      trashPath: pending.trashPath ?? '',
      thumbnailTrashPath: pending.thumbnailTrashPath
    })) as CaptureRecord | null
    if (!restored) {
      scheduleReload()
      return null
    }
    // Clear the trash tombstone into a fresh focusable row so To Tidy can
    // re-expand this item (removeRow would leave no row → focus picker skips it).
    updateRow(id, (r) => {
      Object.assign(r, emptyRow())
    })
    remapId(id, restored.id, patchOf(restored))
    // Remap moves row state; re-assert a clean focusable row on the post-restore id.
    if (restored.id !== id) {
      updateRow(restored.id, (r) => {
        Object.assign(r, emptyRow())
      })
    }
    const restoredEntry: CaptureRecord = {
      ...pending.record,
      ...patchOf(restored),
      id: restored.id
    }
    // Ensure the restored record stays in its prior list slot before reload settles.
    if (!entriesRef.current.some((e) => e.id === restored.id)) {
      const idx = entriesRef.current.findIndex((e) => e.id === id)
      const without = entriesRef.current.filter((e) => e.id !== id)
      const next =
        idx >= 0
          ? [...without.slice(0, idx), restoredEntry, ...without.slice(idx)]
          : [...without, restoredEntry]
      entriesRef.current = next
      setEntries(next)
    }
    // Keep To Tidy order pinned across the restore remap.
    if (reviewIdsRef.current?.includes(restored.id) || reviewIdsRef.current?.includes(id)) {
      pinReviewEntry(restoredEntry, id)
    }
    // Keep selection locked to the review list (same as trash / accept).
    const review = reviewIdsRef.current
    if (review && review.length > 0) {
      const sel = new Set(review)
      if (!sel.has(restored.id)) sel.add(restored.id)
      sel.delete(id)
      prevSelectionRef.current = sel
      commitSelection(sel, restored.id)
    } else {
      commitSelection(new Set([restored.id]), restored.id)
    }
    scheduleReload()
    return restored.id
  }

  const moveToTrash = async (id: string, opts?: { revealDestination?: boolean }) => {
    const entry = entriesRef.current.find((e) => e.id === id)
    if (!entry) return

    // Optimistic tombstone first — same tick as To Tidy collapse, so we never flash
    // the old collapsed thumbnail/name while Finder trash is still in flight.
    if (renameTarget?.id === id) setRenameTarget(null)
    cancelSuggestions([id])
    updateRow(id, (r) => {
      Object.assign(r, emptyRow(), {
        trashed: { record: entry }
      })
    })
    if (reviewIdsRef.current?.includes(id)) {
      pinReviewEntry(entry)
    }
    const review = reviewIdsRef.current
    if (review && review.length > 0) {
      const sel = new Set(review)
      prevSelectionRef.current = sel
      commitSelection(sel, anchorRef.current && sel.has(anchorRef.current) ? undefined : review[0])
    } else if (opts?.revealDestination) {
      // Right-click trash: land on the project page, or To Tidy when unfiled.
      const project = projectOf(entry)
      if (project) {
        // Leaving for the project page — drop the undo tombstone so the
        // trashed file never shows in the project grid / group list.
        removeRow(id)
        const nextEntries = entriesRef.current.filter((e) => e.id !== id)
        entriesRef.current = nextEntries
        setEntries(nextEntries)
        if (groupByRef.current !== 'project') {
          setGroupByState('project')
          persist({ libraryGroupBy: 'project' })
        }
        setExpandedGroups((prev) => {
          const next = new Set(prev)
          next.add(project)
          return next
        })
        focusGroupHeader(project)
      } else if (!openToTidy([id])) {
        removeRow(id)
        const nextEntries = entriesRef.current.filter((e) => e.id !== id)
        entriesRef.current = nextEntries
        setEntries(nextEntries)
        clearReviewSession()
        commitSelection(new Set(), null)
      }
    } else {
      commitSelection(new Set([id]), id)
    }

    // Drop cached preview bytes before Finder trash (avoids locked-file failures).
    if (entry.path) {
      for (const key of Array.from(dataUrlCache.keys())) {
        if (key.startsWith(`${entry.path}|`)) dataUrlCache.delete(key)
      }
    }

    const result = (await window.grabbit.historyDelete(id)) as DeleteCaptureResult
    if (!result?.ok) {
      updateRow(id, (r) => {
        Object.assign(r, emptyRow())
      })
      scheduleReload()
      return
    }

    updateRow(id, (r) => {
      if (!r.trashed) return
      r.trashed = {
        record: result.record,
        trashPath: result.trashPath,
        thumbnailTrashPath: result.thumbnailTrashPath
      }
    })
    if (reviewIdsRef.current?.includes(id)) {
      pinReviewEntry(result.record)
    }
    scheduleReload()
  }

  /** Trash from a chat card: no undo tombstone or selection change, the chat stays put. */
  const trashFromChat = async (id: string): Promise<boolean> => {
    const entry = entriesRef.current.find((e) => e.id === id)
    if (!entry) return false
    cancelSuggestions([id])
    // Drop cached preview bytes before Finder trash (avoids locked-file failures).
    for (const key of Array.from(dataUrlCache.keys())) {
      if (key.startsWith(`${entry.path}|`)) dataUrlCache.delete(key)
    }
    const result = (await window.grabbit.historyDelete(id)) as DeleteCaptureResult
    if (result?.ok) {
      removeRow(id)
      const nextEntries = entriesRef.current.filter((e) => e.id !== id)
      entriesRef.current = nextEntries
      setEntries(nextEntries)
    }
    scheduleReload()
    return Boolean(result?.ok)
  }

  const openCapture = (entry: CaptureRecord) => commitSelection(new Set([entry.id]), entry.id)

  /* — sidebar resize — */

  const onResizeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = sidebarWidth
    let latest = startWidth
    setResizing(true)
    const move = (ev: PointerEvent) => {
      latest = clampSidebarWidth(startWidth + (ev.clientX - startX))
      setSidebarWidth(latest)
      setCachedSidebarWidth(latest)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setResizing(false)
      persist({ librarySidebarWidth: Math.round(setCachedSidebarWidth(latest)) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /* — context menu dismissal — */

  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    const onMouseDown = (e: MouseEvent) => {
      if (contextMenuRef.current?.contains(e.target as Node)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [contextMenu])

  const undoFileRenameRef = useRef(undoFileRename)
  undoFileRenameRef.current = undoFileRename
  const redoFileRenameRef = useRef(redoFileRename)
  redoFileRenameRef.current = redoFileRename

  /* ⌘Z / ⌘⇧Z restore a file rename after the name field has committed.
     Capture phase so nothing in the preview swallows the shortcut. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return
      if (isTypingTarget(e.target)) return
      if (!renameIsLatestRef.current) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.shiftKey) void redoFileRenameRef.current()
      else void undoFileRenameRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  /* — sidebar keyboard navigation — */

  const groupByRef = useRef(groupBy)
  groupByRef.current = groupBy
  const isSearchingRef = useRef(search.isSearching)
  isSearchingRef.current = search.isSearching
  const expandedGroupsRef = useRef(expandedGroups)
  expandedGroupsRef.current = expandedGroups

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
      if (isTypingTarget(e.target)) return
      if (document.querySelector('.soft-dropdown button[aria-expanded="true"]')) return
      if (contextMenuRef.current) return

      const key = e.key
      if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'ArrowLeft' && key !== 'ArrowRight') {
        return
      }

      const items = sidebarNavItemsRef.current
      if (items.length === 0) return

      const sel = selectionRef.current
      const anchor = anchorRef.current
      const focusedGroup = navFocusGroupRef.current
      const captureIds = selectableIdsRef.current
      const currentCapture =
        (anchor && captureIds.includes(anchor) ? anchor : null) ||
        Array.from(sel).find((id) => captureIds.includes(id)) ||
        null

      let index = -1
      if (focusedGroup) {
        index = items.findIndex((it) => it.kind === 'group' && it.name === focusedGroup)
      } else if (currentCapture) {
        index = items.findIndex((it) => it.kind === 'capture' && it.id === currentCapture)
      }

      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (groupByRef.current !== 'project' || isSearchingRef.current) return
        let groupName: string | null = focusedGroup
        if (!groupName && currentCapture) {
          const entry = entriesRef.current.find((item) => item.id === currentCapture)
          if (!entry) return
          groupName = projectOf(entry) ?? null
        }
        if (!groupName) return
        const isExpanded = expandedGroupsRef.current.has(groupName)
        if (key === 'ArrowLeft' && isExpanded) {
          e.preventDefault()
          setExpandedGroups((prev) => {
            if (!prev.has(groupName!)) return prev
            const next = new Set(prev)
            next.delete(groupName!)
            return next
          })
          // Collapse while inside → move focus to the project header.
          if (!focusedGroup) focusGroupHeader(groupName)
        } else if (key === 'ArrowRight' && !isExpanded) {
          e.preventDefault()
          setExpandedGroups((prev) => {
            if (prev.has(groupName!)) return prev
            return new Set(prev).add(groupName!)
          })
        }
        return
      }

      e.preventDefault()
      const dir = key === 'ArrowDown' ? 1 : -1
      let nextIndex = index < 0 ? (dir > 0 ? 0 : items.length - 1) : index + dir

      // Shift-range stays capture-only; skip project headers.
      if (e.shiftKey) {
        while (nextIndex >= 0 && nextIndex < items.length && items[nextIndex]?.kind === 'group') {
          nextIndex += dir
        }
      }

      if (nextIndex < 0 || nextIndex >= items.length) return
      const next = items[nextIndex]
      if (!next) return
      if (next.kind === 'group') {
        if (focusedGroup === next.name) return
        focusGroupHeader(next.name)
        return
      }
      if (next.id === currentCapture && !focusedGroup) return

      if (e.shiftKey) {
        selectRange(next.id)
      } else {
        clearReviewSession()
        commitSelection(new Set([next.id]), next.id)
      }
      scrollSidebarItemIntoView(next.id)
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [clearReviewSession, commitSelection, focusGroupHeader, selectRange])

  /* ───────── render ───────── */

  const clampedSidebar = clampSidebarWidth(sidebarWidth)
  const hasEntries = entries.length > 0
  const focusedProjectGroup = navFocusGroup
    ? projectGroups.find((g) => g.name === navFocusGroup) ?? { name: navFocusGroup, entries: [] }
    : null

  const renderRow = (entry: CaptureRecord, nested: boolean, detail?: string) => (
    <SidebarRow
      key={entry.id}
      entry={entry}
      row={rows[entry.id] ?? emptyRow()}
      selected={!isOnToTidy && selection.has(entry.id)}
      nested={nested}
      detail={detail}
      isRenaming={renameTarget?.id === entry.id && renameTarget.site === 'sidebar'}
      renameDraft={renameDraft}
      onRenameDraft={setRenameDraft}
      onCommitRename={() => void commitRename()}
      onCancelRename={() => setRenameTarget(null)}
      onClick={(e) => handleRowClick(e, entry)}
      onContextMenu={(e) => {
        if (isTypingTarget(e.target)) return
        e.preventDefault()
        if (rowsRef.current[entry.id]?.trashed) return
        setContextMenu({
          kind: 'capture',
          x: e.clientX,
          y: e.clientY,
          id: entry.id,
          site: 'sidebar'
        })
      }}
      onRevert={() => void revertSuggestion(entry.id)}
      onUndoTrash={() => void undoTrash(entry.id)}
      onShowTrashedInFinder={() => showInFinder(entry.id)}
      draggable={!rows[entry.id]?.trashed}
      onDragStart={(e) => {
        const ids = !isOnToTidy && selection.has(entry.id) ? Array.from(selection) : [entry.id]
        draggingIdsRef.current = ids
        draggingProjectRef.current = null
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids))
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={clearDragState}
    />
  )

  const contextEntry =
    contextMenu?.kind === 'capture' ? entries.find((e) => e.id === contextMenu.id) : null
  const contextProject = contextMenu?.kind === 'project' ? contextMenu.name : null
  /** Merging under a new name moves both projects. */
  const mergeNote = mergeConfirm
    ? alsoMovesNote(
        contentsOf(mergeConfirm.from),
        mergeConfirm.as && !sameCI(mergeConfirm.as, mergeConfirm.to)
          ? contentsOf(mergeConfirm.to)
          : undefined
      )
    : null

  return (
    <div
      className="app-surface library-shell"
      onDragOver={(e) => {
        if (!isOnToTidy || !isExternalImageDrag(e.dataTransfer)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        if (!isImportDropActive) setIsImportDropActive(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsImportDropActive(false)
        }
      }}
      onDrop={(e) => {
        if (!isOnToTidy || !isExternalImageDrag(e.dataTransfer)) return
        e.preventDefault()
        setIsImportDropActive(false)
        if (e.dataTransfer.files?.length) {
          void handleImportDroppedImages(e.dataTransfer.files)
        }
      }}
    >
      <div className="library-drag titlebar-drag" />

      <aside className="library-sidebar" style={{ width: clampedSidebar }}>
        <div className="library-sidebar__chrome">
          {hasEntries || search.query ? (
            <LibrarySearchField
              inputRef={searchInputRef}
              query={search.query}
              onChange={search.setQuery}
              onOpenFirst={openFirstSearchResult}
            />
          ) : (
            <span style={{ flex: 1 }} />
          )}
          <div className="library-sidebar__chrome-actions titlebar-no-drag">
            {hasEntries ? (
              <SoftDropdown
                iconOnly
                active={mediaFilters.length > 0}
                value={<MixerHorizontalIcon />}
                title="Group and filter captures"
                align="trailing"
              >
                {({ close }) => (
                  <>
                    <SoftDropdownHeader title="Group by" />
                    <SoftDropdownRow
                      title="None"
                      icon={<ListBulletIcon />}
                      isSelected={groupBy === 'none'}
                      dismissesMenu={false}
                      onSelect={() => setGroupBy('none')}
                      onRequestClose={close}
                    />
                    <SoftDropdownRow
                      title="Project"
                      icon={<FolderIcon />}
                      isSelected={groupBy === 'project'}
                      dismissesMenu={false}
                      onSelect={() => setGroupBy('project')}
                      onRequestClose={close}
                    />
                    <SoftDropdownDivider />
                    <SoftDropdownHeader title="Show" />
                    <SoftDropdownRow
                      title="Image"
                      icon={<ImageIcon />}
                      isSelected={mediaFilters.includes('image')}
                      dismissesMenu={false}
                      onSelect={() => toggleMediaFilter('image')}
                      onRequestClose={close}
                    />
                    <SoftDropdownRow
                      title="Video"
                      icon={<VideoIcon />}
                      isSelected={mediaFilters.includes('video')}
                      dismissesMenu={false}
                      onSelect={() => toggleMediaFilter('video')}
                      onRequestClose={close}
                    />
                  </>
                )}
              </SoftDropdown>
            ) : null}
            <button
              type="button"
              className="btn-icon"
              title="Settings"
              aria-label="Settings"
              onClick={() => {
                window.location.hash = '#/settings'
              }}
            >
              <GearIcon />
            </button>
          </div>
        </div>

        {search.isSearching ? (
          <div className="library-sidebar__list">
            {search.result && searchResults ? (
              <div className="library-sidebar__section titlebar-no-drag">
                {folderResults.length > 0 ? (
                  <div className="library-search__folders">
                    <div className="library-sidebar__section-label">Projects</div>
                    {folderResults.map((group) => (
                      <LibrarySearchFolder
                        key={group.name}
                        name={group.name}
                        count={group.entries.length}
                        isSelected={navFocusGroup === group.name}
                        onOpen={() => focusGroupHeader(group.name)}
                      />
                    ))}
                  </div>
                ) : null}
                {searchResults.length > 0 ? (
                  <div className="library-sidebar__section-label">Captures</div>
                ) : null}
                <LazyBlocks items={searchResults} rowHeight={42} pinnedId={anchorRef.current}>
                  {({ entry, snippet }) => renderRow(entry, false, snippet ?? projectOf(entry))}
                </LazyBlocks>
                <LibrarySearchNote
                  query={search.query}
                  result={search.result}
                  shownCount={folderResults.length + searchResults.length}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Hidden, not removed, so it is still scrolled to the same place after a search. */}
        <div className="library-sidebar__list" hidden={search.isSearching}>
          <div className="library-sidebar__section titlebar-no-drag">
            <div className="library-sidebar__section-label">Chat</div>
            <div className="library-chat-list">
              <button
                type="button"
                className={`library-chat-row is-action${chatOpen && activeChatId === null ? ' is-active' : ''}`}
                onClick={openNewChat}
              >
                <span className="library-chat-row__icon" aria-hidden>
                  <Pencil2Icon size={14} />
                </span>
                <span className="library-chat-row__title">New Chat</span>
              </button>
              {(showAllChats ? chatThreads : chatThreads.slice(0, 3)).map((thread) => {
                const isLoading = loadingChatIds.has(thread.id)
                const isUnread = !isLoading && unreadChatIds.has(thread.id)
                const label = (thread.title || '').trim().replace(/[.]+$/, '') || 'New chat'
                return (
                  <button
                    key={thread.id}
                    type="button"
                    className={`library-chat-row${chatOpen && activeChatId === thread.id ? ' is-active' : ''}`}
                    title={label}
                    onClick={() => openChatThread(thread.id)}
                  >
                    <span className="library-chat-row__icon">
                      {isLoading ? (
                        <RabbitHopLoader width={16} height={14} isAnimating label="Generating reply" />
                      ) : (
                        <span
                          className={`library-dot${isUnread ? '' : ' is-muted'}`}
                          aria-label={isUnread ? 'Unread reply' : undefined}
                          aria-hidden={isUnread ? undefined : true}
                        />
                      )}
                    </span>
                    <span className="library-chat-row__title">{label}</span>
                  </button>
                )
              })}
              {chatThreads.length > 3 ? (
                <button
                  type="button"
                  className="library-chat-row is-action"
                  onClick={() => setShowAllChats((v) => !v)}
                >
                  <span className="library-chat-row__icon" aria-hidden />
                  <span className="library-chat-row__title">
                    {showAllChats ? 'Show less' : 'Show all'}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="library-sidebar__divider" role="separator" />

          {/* The row handles drops because a disabled button gets no drag events. */}
          <div
            className="library-sidebar__nav titlebar-no-drag"
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
              e.preventDefault()
              const valid = canDropOnGroup(NONE_GROUP)
              e.dataTransfer.dropEffect = valid ? 'move' : 'none'
              setDropTarget(valid ? TO_TIDY_DROP : null)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDropTarget((t) => (t === TO_TIDY_DROP ? null : t))
              }
            }}
            onDrop={(e) => {
              const raw = e.dataTransfer.getData(DRAG_TYPE)
              if (!raw) return
              e.preventDefault()
              try {
                void moveCapturesToTidy(JSON.parse(raw) as string[])
              } catch {
                clearDragState()
              }
            }}
          >
            <button
              type="button"
              className={[
                'library-nav-btn',
                showBulkReview && reviewFromQueueRef.current ? 'is-active' : '',
                dropTarget === TO_TIDY_DROP ? 'is-drop-target' : ''
              ]
                .filter(Boolean)
                .join(' ')}
              disabled={!showsFooter}
              aria-pressed={showBulkReview && reviewFromQueueRef.current}
              onClick={() => {
                if (showToTidyEntry) void openToTidy()
                else openActivityInBulk()
              }}
              title={
                showsFooter
                  ? showToTidyEntry
                    ? waitingCount > 0
                      ? `Unorganized — ${waitingCount}`
                      : loadingCount > 0 || toTidy.isWorking
                        ? 'Unorganized — preparing suggestions…'
                        : `Unorganized — ${toTidy.candidateCount || unfiledCount}`
                    : 'Review Tidy activity in bulk'
                  : 'Nothing unorganized'
              }
            >
              <span className="library-nav-btn__icon" aria-hidden>
                {loadingCount > 0 || toTidy.isWorking ? (
                  <RabbitHopLoader size="compact" isAnimating label="Preparing suggestions" />
                ) : (
                  <RabbitIcon width={16} />
                )}
              </span>
              <span className="library-nav-btn__label">Unorganized</span>
              {waitingCount > 0 ? (
                <span className="library-nav-btn__badge is-accent">{waitingCount}</span>
              ) : toTidy.candidateCount > 0 ? (
                <span className="library-nav-btn__badge">{toTidy.candidateCount}</span>
              ) : null}
            </button>
          </div>

          {(groupBy === 'project' ? loaded : hasEntries) ? (
            <div className="library-sidebar__section">
              <div className="library-sidebar__section-head">
                <div className="library-sidebar__section-label">
                  {groupBy === 'project' ? 'Projects' : 'Captures'}
                </div>
                {groupBy === 'project' ? (
                  <button
                    type="button"
                    className="library-sidebar__section-action"
                    title="Create project"
                    aria-label="Create project"
                    onClick={() => setCreateProject({ id: null, draft: '' })}
                  >
                    <PlusIcon />
                  </button>
                ) : null}
              </div>
              {groupBy === 'project'
                ? projectGroups.map((group) => {
                    const groupContents = contentsOf(group.name)
                    const isExpanded = expandedGroups.has(group.name)
                    const isRenaming = projectRenameTarget === group.name
                    const canEditProject = group.name !== NONE_GROUP
                    return (
                      <div
                        key={group.name}
                        className={[
                          'library-group',
                          dropTarget === group.name ? 'is-drop-target' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onDragOver={(e) => {
                          const types = e.dataTransfer.types
                          const isProject = types.includes(PROJECT_DRAG_TYPE)
                          const isCapture = types.includes(DRAG_TYPE)
                          if (!isProject && !isCapture) return
                          e.preventDefault()
                          const valid = isProject
                            ? canDropProjectOnGroup(group.name)
                            : canDropOnGroup(group.name)
                          if (valid) {
                            e.dataTransfer.dropEffect = 'move'
                            setDropTarget(group.name)
                          } else {
                            e.dataTransfer.dropEffect = 'none'
                            setDropTarget(null)
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setDropTarget((t) => (t === group.name ? null : t))
                          }
                        }}
                        onDrop={(e) => {
                          const projectName = e.dataTransfer.getData(PROJECT_DRAG_TYPE)
                          if (projectName) {
                            if (!canDropProjectOnGroup(group.name)) {
                              clearDragState()
                              return
                            }
                            e.preventDefault()
                            clearDragState()
                            setMergeConfirm({ from: projectName, to: group.name })
                            return
                          }
                          const raw = e.dataTransfer.getData(DRAG_TYPE)
                          if (!raw) return
                          if (!canDropOnGroup(group.name)) {
                            clearDragState()
                            return
                          }
                          e.preventDefault()
                          try {
                            void moveCaptures(JSON.parse(raw) as string[], group.name)
                          } catch {
                            clearDragState()
                          }
                        }}
                      >
                        {isRenaming ? (
                          <div className="library-group__header is-renaming">
                            <span className="library-group__disclosure" aria-hidden>
                              <span className="library-sidebar__icon">
                                {isExpanded ? (
                                  <ChevronDownIcon padding="none" />
                                ) : (
                                  <ChevronRightIcon padding="none" />
                                )}
                              </span>
                            </span>
                            <input
                              className="library-group__input"
                              autoFocus
                              value={projectRenameDraft}
                              spellCheck={false}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setProjectRenameDraft(e.target.value)}
                              onBlur={() => {
                                if (projectRenameSkipCommit.current) {
                                  projectRenameSkipCommit.current = false
                                  return
                                }
                                void commitProjectRename()
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  ;(e.target as HTMLInputElement).blur()
                                } else if (e.key === 'Escape') {
                                  projectRenameSkipCommit.current = true
                                  cancelProjectRename()
                                }
                              }}
                            />
                          </div>
                        ) : (
                          <div
                            className={[
                              'library-group__header',
                              navFocusGroup === group.name ? 'is-selected' : ''
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          >
                            <button
                              type="button"
                              className="library-group__disclosure"
                              aria-label={isExpanded ? `Collapse ${group.name}` : `Expand ${group.name}`}
                              aria-expanded={isExpanded}
                              onClick={(e) => {
                                e.stopPropagation()
                                toggleGroupExpanded(group.name)
                              }}
                            >
                              <span className="library-sidebar__icon" aria-hidden>
                                {isExpanded ? (
                                  <ChevronDownIcon padding="none" />
                                ) : (
                                  <ChevronRightIcon padding="none" />
                                )}
                              </span>
                            </button>
                            <button
                              type="button"
                              className={[
                                'library-group__name-btn',
                                canEditProject ? 'is-draggable' : ''
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              data-group-name={group.name}
                              draggable={canEditProject}
                              onDragStart={(e) => {
                                if (!canEditProject) return
                                draggingProjectRef.current = group.name
                                draggingIdsRef.current = null
                                e.dataTransfer.setData(PROJECT_DRAG_TYPE, group.name)
                                e.dataTransfer.effectAllowed = 'move'
                              }}
                              onDragEnd={clearDragState}
                              onClick={() => {
                                focusGroupHeader(group.name)
                                setExpandedGroups((prev) => {
                                  if (prev.has(group.name)) return prev
                                  return new Set(prev).add(group.name)
                                })
                              }}
                              onFocus={() => {
                                if (navFocusGroupRef.current === group.name) return
                                navFocusGroupRef.current = group.name
                                setNavFocusGroup(group.name)
                                commitSelection(new Set(), null)
                                clearReviewSession()
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowLeft' && isExpanded) {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  setExpandedGroups((prev) => {
                                    if (!prev.has(group.name)) return prev
                                    const next = new Set(prev)
                                    next.delete(group.name)
                                    return next
                                  })
                                } else if (e.key === 'ArrowRight' && !isExpanded) {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  setExpandedGroups((prev) => {
                                    if (prev.has(group.name)) return prev
                                    return new Set(prev).add(group.name)
                                  })
                                }
                              }}
                              onContextMenu={(e) => {
                                if (!canEditProject) return
                                e.preventDefault()
                                e.stopPropagation()
                                setContextMenu({
                                  kind: 'project',
                                  x: e.clientX,
                                  y: e.clientY,
                                  name: group.name
                                })
                              }}
                            >
                              <span className="library-group__name">{group.name}</span>
                            </button>
                          </div>
                        )}
                        {dropTarget === group.name ? (
                          <div className="library-group__drop-line" aria-hidden />
                        ) : null}
                        <SidebarReveal open={isExpanded}>
                          {group.entries.length === 0 ? (
                            <div
                              className="library-group__empty"
                            >
                              {filterEmptyLabel ??
                                (groupContents && insideLabel(groupContents)
                                  ? 'No captures here'
                                  : 'Empty')}
                            </div>
                          ) : (
                            <LazyBlocks items={group.entries} rowHeight={28} pinnedId={anchorRef.current}>
                              {(entry) => renderRow(entry, true)}
                            </LazyBlocks>
                          )}
                        </SidebarReveal>
                      </div>
                    )
                  })
                : (
                <LazyBlocks items={filteredEntries} rowHeight={28} pinnedId={anchorRef.current}>
                  {(entry) => renderRow(entry, false)}
                </LazyBlocks>
              )}
            </div>
          ) : null}
        </div>
      </aside>

      <div
        className={`library-resize ${resizing || resizeHover ? 'is-active' : ''}`}
        onPointerDown={onResizeDown}
        onPointerEnter={() => setResizeHover(true)}
        onPointerLeave={() => setResizeHover(false)}
        title="Drag to resize"
      >
        <div className="library-resize__rule" />
      </div>

      <main className="library-detail">
        {chatOpen ? (
          <LibraryChatPanel
            entries={entries}
            projects={projectOptions}
            lastMerged={chatMergeNotice}
            request={chatRequest}
            loadingChatIds={loadingChatIds}
            onLoadingChange={handleChatLoadingChange}
            onReplyReady={handleChatReplyReady}
            onThreadsChange={(threads, currentId) => {
              setChatThreads(threads)
              setActiveChatId(currentId)
              if (chatOpenRef.current && currentId) clearChatUnread(currentId)
            }}
            onRequestMerge={(from, into, as) => setMergeConfirm({ from, to: into, as })}
            onRenameFile={async (id, name) => {
              const res = await commitRename(name, { id })
              return res ? { id: res.id, name: nameOf(res) } : null
            }}
            onMoveFile={async (id, project) => {
              const res = await moveEntryToProject(id, project)
              return res ? { id: res.id, name: nameOf(res) } : null
            }}
            onTrashFile={trashFromChat}
          />
        ) : showBulkReview ? (
          <MultiSelectPane
            entries={reviewEntries}
            rows={rows}
            projectOptions={projectOptions}
            onBack={() => {
              if (reviewFromQueueRef.current) {
                clearReviewSession()
                commitSelection(new Set(), null)
                return
              }
              clearReviewSession()
              const anchor = anchorRef.current
              const keep =
                (anchor && selectionRef.current.has(anchor) ? anchor : null) ||
                Array.from(selectionRef.current)[0] ||
                null
              commitSelection(keep ? new Set([keep]) : new Set(), keep)
            }}
            onTidy={(e) => requestSuggestions([e.id])}
            onAcceptAll={(ids) => acceptAllSuggestions(ids)}
            onDismissAll={(ids) => dismissAllSuggestions(ids)}
            isToTidy={reviewFromQueueRef.current}
            isImportDropActive={isOnToTidy && isImportDropActive}
            scrollTopTick={toTidyScrollTopTick}
            onAccept={(e) => void acceptWithMotion(e.id)}
            onDismiss={(e) => dismissSuggestion(e.id)}
            onRevert={(e) => void revertSuggestion(e.id)}
            onSelectName={setSuggestedName}
            onSelectProject={setSuggestedProject}
            onClearProject={clearSuggestedProject}
            onCreateProject={beginCreateProject}
            onMoveToProject={(id, name) => void moveEntryToProject(id, name)}
            onTrash={(e) => void moveToTrash(e.id)}
            onUndoTrash={(e) => undoTrash(e.id)}
            onShowTrashedInFinder={(e) => showInFinder(e.id)}
            onOpen={(e) => {
              const fromToTidy = reviewFromQueueRef.current
              clearReviewSession()
              setPreviewFromToTidyId(fromToTidy ? e.id : null)
              commitSelection(new Set([e.id]), e.id)
            }}
          />
        ) : selectedEntry && rows[selectedEntry.id]?.trashed ? (
          <div className="library-empty">
            <RabbitIcon width={56} />
            <h2>Moved to Trash</h2>
            <p>Undo from the sidebar, or select another capture to dismiss.</p>
          </div>
        ) : selectedEntry ? (
          <PreviewPane
            key={selectedEntry.id}
            entry={selectedEntry}
            row={rows[selectedEntry.id] ?? emptyRow()}
            projectOptions={projectOptions}
            isRenaming={renameTarget?.id === selectedEntry.id && renameTarget.site === 'preview'}
            renameDraft={renameDraft}
            onRenameDraft={setRenameDraft}
            onBeginRename={() => beginRename(selectedEntry, 'preview')}
            onCommitRename={(name) => void commitRename(name)}
            onCancelRename={() => setRenameTarget(null)}
            onCreateProject={() => beginCreateProject(selectedEntry.id)}
            onMoveToProject={(name) => void moveEntryToProject(selectedEntry.id, name)}
            onTidy={() => tidyOpenCapture(selectedEntry.id)}
            onAcceptName={(name) => void commitRename(name, { id: selectedEntry.id })}
            onHideSuggestion={() => hideSuggestionBar(selectedEntry.id)}
            onMoveToTrash={() => void moveToTrash(selectedEntry.id, { revealDestination: true })}
            fromToTidy={isPreviewFromToTidy}
            onBackToProject={() => {
              const project = projectOf(selectedEntry)
              if (isPreviewFromToTidy || !project) {
                setPreviewFromToTidyId(null)
                if (!openToTidy()) {
                  clearReviewSession()
                  commitSelection(new Set(), null)
                }
                return
              }
              if (groupByRef.current !== 'project') {
                setGroupByState('project')
                persist({ libraryGroupBy: 'project' })
              }
              setExpandedGroups((prev) => {
                if (prev.has(project)) return prev
                return new Set(prev).add(project)
              })
              focusGroupHeader(project)
            }}
            onEdited={() => {
              invalidateCachedDataUrls(selectedEntry.path, selectedEntry.thumbnailPath)
              bumpMediaEpoch()
            }}
            onContextMenu={(e) => {
              if (isTypingTarget(e.target)) return
              e.preventDefault()
              if (rows[selectedEntry.id]?.trashed) return
              setContextMenu({
                kind: 'capture',
                x: e.clientX,
                y: e.clientY,
                id: selectedEntry.id,
                site: 'preview'
              })
            }}
          />
        ) : focusedProjectGroup ? (
          <ProjectPane
            name={focusedProjectGroup.name}
            entries={focusedProjectGroup.entries.filter((e) => !rows[e.id]?.trashed)}
            contents={contentsOf(focusedProjectGroup.name)}
            mediaFilters={mediaFilters}
            onOpen={(entry) => {
              clearReviewSession()
              commitSelection(new Set([entry.id]), entry.id)
            }}
          />
        ) : (
          <div className="library-empty">
            <RabbitIcon width={56} />
            <h2>Select a Capture</h2>
            <p>Choose a screenshot or recording from the sidebar.</p>
          </div>
        )}
      </main>

      {contextMenu?.kind === 'capture' && contextEntry && contextMenu.site === 'preview' ? (
        <SoftDropdownPanel
          className="is-context"
          style={{
            position: 'fixed',
            top: Math.min(contextMenu.y, window.innerHeight - 100),
            left: Math.min(contextMenu.x, window.innerWidth - 180),
            zIndex: 90
          }}
        >
          <div ref={contextMenuRef} onMouseDown={(e) => e.stopPropagation()}>
            <SoftDropdownRow
              title={contextEntry.kind === 'screenshot' ? 'Copy as PNG' : 'Copy'}
              onSelect={() => void window.grabbit.historyCopy(contextEntry.id)}
              onRequestClose={() => setContextMenu(null)}
            />
          </div>
        </SoftDropdownPanel>
      ) : null}

      {contextMenu?.kind === 'capture' && contextEntry && contextMenu.site === 'sidebar' ? (
        <SoftDropdownPanel
          className="is-context"
          style={{
            position: 'fixed',
            top: Math.min(contextMenu.y, window.innerHeight - 230),
            left: Math.min(contextMenu.x, window.innerWidth - 200),
            zIndex: 90
          }}
        >
          <div ref={contextMenuRef} onMouseDown={(e) => e.stopPropagation()}>
            <SoftDropdownHeader title={captureFileTypeLabel(contextEntry)} />
            <SoftDropdownDivider />
            <SoftDropdownRow
              title="Tidy"
              onSelect={() => {
                if (!showBulkReview && selectedEntry?.id === contextEntry.id) {
                  tidyOpenCapture(contextEntry.id)
                } else {
                  requestSuggestions([contextEntry.id])
                }
              }}
              onRequestClose={() => setContextMenu(null)}
            />
            <SoftDropdownRow
              title="Rename"
              onSelect={() => beginRename(contextEntry, 'sidebar')}
              onRequestClose={() => setContextMenu(null)}
            />
            <SoftDropdownRow
              title="Show in Finder"
              onSelect={() => showInFinder(contextEntry.id)}
              onRequestClose={() => setContextMenu(null)}
            />
            <SoftDropdownRow
              title="Move to Trash"
              onSelect={() => void moveToTrash(contextEntry.id, { revealDestination: true })}
              onRequestClose={() => setContextMenu(null)}
            />
          </div>
        </SoftDropdownPanel>
      ) : null}

      {contextMenu && contextProject ? (
        <SoftDropdownPanel
          className="is-context"
          style={{
            position: 'fixed',
            top: Math.min(contextMenu.y, window.innerHeight - 120),
            left: Math.min(contextMenu.x, window.innerWidth - 180),
            zIndex: 90
          }}
        >
          <div ref={contextMenuRef} onMouseDown={(e) => e.stopPropagation()}>
            <SoftDropdownRow
              title="Rename"
              onSelect={() => beginProjectRename(contextProject)}
              onRequestClose={() => setContextMenu(null)}
            />
            <SoftDropdownRow
              title="Move to Trash"
              onSelect={() => void requestTrashProject(contextProject)}
              onRequestClose={() => setContextMenu(null)}
            />
          </div>
        </SoftDropdownPanel>
      ) : null}

      {createProject ? (
        <div className="modal-backdrop" onMouseDown={() => setCreateProject(null)}>
          <div className="modal-card" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              title="Close"
              aria-label="Close"
              onClick={() => setCreateProject(null)}
            >
              <Cross2Icon />
            </button>
            <h3>New Project</h3>
            <input
              className="field"
              autoFocus
              placeholder="Project name"
              value={createProject.draft}
              onChange={(e) => setCreateProject({ ...createProject, draft: e.target.value, error: undefined })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmCreateProject()
                if (e.key === 'Escape') setCreateProject(null)
              }}
            />
            {createProject.error ? (
              <p className="modal-error" role="alert">
                {createProject.error}
              </p>
            ) : null}
            <div className="modal-actions" style={{ marginTop: 'var(--space-md)' }}>
              <button type="button" className="btn" onClick={() => setCreateProject(null)}>
                Cancel
              </button>
              <button type="button" className="btn" onClick={confirmCreateProject}>
                Create
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {trashProject ? (
        <TrashProjectDialog
          name={trashProject.name}
          note={trashProject.note}
          onCancel={() => setTrashProject(null)}
          onConfirm={() => {
            setTrashProject(null)
            void deleteProjectFolder(trashProject.name)
          }}
        />
      ) : null}

      {mergeConfirm ? (
        <div
          className="modal-backdrop"
          onMouseDown={() => setMergeConfirm(null)}
          role="presentation"
        >
          <div
            className="modal-card"
            role="alertdialog"
            aria-labelledby="merge-project-title"
            aria-describedby="merge-project-desc"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <h3 id="merge-project-title">Merge projects?</h3>
            <p id="merge-project-desc">
              {mergeConfirm.as && !sameCI(mergeConfirm.as, mergeConfirm.to) ? (
                <>
                  Merge “{mergeConfirm.from}” and “{mergeConfirm.to}” into “{mergeConfirm.as}
                  ”? Captures move into the new project, and “{mergeConfirm.from}” is removed.
                </>
              ) : (
                <>
                  Merge “{mergeConfirm.from}” into “{mergeConfirm.to}”? Captures move into “
                  {mergeConfirm.to}”, and “{mergeConfirm.from}” is removed.
                </>
              )}
              {mergeNote ? ` ${mergeNote}` : null}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setMergeConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn solid"
                autoFocus
                onClick={() => void confirmMergeProjects()}
              >
                Merge
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* ───────────────────────── sidebar row ───────────────────────── */

function SidebarRow({
  entry,
  row,
  selected,
  nested,
  detail,
  isRenaming,
  renameDraft,
  onRenameDraft,
  onCommitRename,
  onCancelRename,
  onClick,
  onContextMenu,
  onRevert,
  onUndoTrash,
  onShowTrashedInFinder,
  draggable,
  onDragStart,
  onDragEnd
}: {
  entry: CaptureRecord
  row: RowState
  selected: boolean
  nested: boolean
  /** Second line, under the name. */
  detail?: string
  isRenaming: boolean
  renameDraft: string
  onRenameDraft: (v: string) => void
  onCommitRename: () => void
  onCancelRename: () => void
  onClick: (e: ReactMouseEvent) => void
  onContextMenu: (e: ReactMouseEvent) => void
  onRevert: () => void
  onUndoTrash: () => void
  onShowTrashedInFinder: () => void
  draggable: boolean
  onDragStart: (e: ReactDragEvent) => void
  onDragEnd: () => void
}) {
  const skipCommit = useRef(false)

  if (row.trashed) {
    return (
      <div
        className={['library-item', 'is-trashed', selected ? 'is-selected' : '', nested ? 'is-nested' : '']
          .filter(Boolean)
          .join(' ')}
        data-capture-id={entry.id}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        <span className="library-item__trash-label">Moved to trash</span>
        <span className="library-item__trash-actions">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onUndoTrash()
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            Undo
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onShowTrashedInFinder()
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            Show in Finder
          </button>
        </span>
      </div>
    )
  }

  let trailing: ReactNode
  if (row.isLoading) {
    trailing = (
      <span className="library-item__slot" title="Tidying…">
        <RabbitHopLoader size="compact" isAnimating />
      </span>
    )
  } else if (row.suggestion) {
    trailing = (
      <span
        className="library-item__slot"
        title="Suggestion ready — accept or dismiss in the preview"
        aria-label="Suggestion awaiting confirmation"
      >
        <span className="library-dot" />
      </span>
    )
  } else if (row.acceptedSnapshot) {
    trailing = (
      <span className="library-item__undo">
        <span title="Just tidied — click undo to revert, or select another capture to dismiss">
          Undo?
        </span>
        <button
          type="button"
          title="Undo rename and move"
          onClick={(e) => {
            e.stopPropagation()
            onRevert()
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <ResetIcon />
        </button>
      </span>
    )
  } else if (row.didCompleteWithoutSuggestion) {
    trailing = (
      <span
        className="library-item__meta"
        title="Tidy couldn’t find a name or project for this capture"
      >
        No suggestions
      </span>
    )
  } else {
    trailing = <span className="library-item__meta">{compactRelativeLabel(entry.createdAt)}</span>
  }

  return (
    <div
      className={[
        'library-item',
        selected ? 'is-selected' : '',
        nested ? 'is-nested' : '',
        detail ? 'has-detail' : '',
        isRenaming ? 'is-renaming' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      data-capture-id={entry.id}
      onClick={isRenaming ? undefined : onClick}
      onContextMenu={onContextMenu}
      draggable={draggable && !isRenaming}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <div className="library-item__name" aria-label={row.isLoading ? `${nameOf(entry)}, tidying` : nameOf(entry)}>
        {isRenaming ? (
          <input
            className="library-item__input"
            autoFocus
            value={renameDraft}
            spellCheck={false}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onRenameDraft(e.target.value)}
            onBlur={() => {
              if (skipCommit.current) {
                skipCommit.current = false
                return
              }
              onCommitRename()
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.target as HTMLInputElement).blur()
              } else if (e.key === 'Escape') {
                skipCommit.current = true
                onCancelRename()
              }
            }}
          />
        ) : row.isLoading ? (
          <ShimmerText
            active
            baseColor="var(--color-sidebar-text-muted)"
            highlightColor="var(--color-sidebar-text)"
          >
            {nameOf(entry)}
          </ShimmerText>
        ) : (
          nameOf(entry)
        )}
      </div>
      {trailing}
      {detail ? (
        <div className="library-item__detail" title={detail}>
          {detail}
        </div>
      ) : null}
    </div>
  )
}

/* ───────────────────────── project page grid ───────────────────────── */

function ProjectPane({
  name,
  entries,
  contents,
  mediaFilters,
  onOpen
}: {
  name: string
  entries: CaptureRecord[]
  contents: ProjectContents | undefined
  mediaFilters: LibraryMediaKind[]
  onOpen: (entry: CaptureRecord) => void
}) {
  const filterEmpty = mediaFilterEmptyLabel(mediaFilters)
  const inside = contents && insideLabel(contents)
  const countLabel =
    entries.length === 0
      ? (filterEmpty ?? 'No captures')
      : entries.length === 1
        ? '1 capture'
        : `${entries.length} captures`

  return (
    <div className="library-project">
      <div className="library-project__header">
        <div className="library-project__heading">
          <h1 className="library-project__title">{name}</h1>
          <p className="library-project__count">{countLabel}</p>
        </div>
        <ProjectMenu contents={contents} />
      </div>
      {entries.length === 0 ? (
        <div className="library-project__empty">
          <p>
            {filterEmpty ??
              (inside ? 'No captures here' : 'This project is empty.')}
          </p>
          {inside ? <p>{inside}</p> : null}
        </div>
      ) : (
        <div className="library-project__grid">
          {entries.map((entry) => (
            <ProjectGridCell key={entry.id} entry={entry} onOpen={() => onOpen(entry)} />
          ))}
        </div>
      )}
    </div>
  )
}

function ProjectGridCell({ entry, onOpen }: { entry: CaptureRecord; onOpen: () => void }) {
  const isVideo = isRecording(entry)
  const cellRef = useRef<HTMLButtonElement>(null)
  // A big project would otherwise load every cover at once.
  const isNear = useIsNear(cellRef)
  const { url: coverUrl, unavailable: coverUnavailable } = useFileDataUrl(
    isNear ? coverSourcePath(entry) : null,
    entry.createdAt,
    { allowDownload: false, asCover: isVideo }
  )
  const imgRef = useRef<HTMLImageElement>(null)
  const [portraitPhoto, setPortraitPhoto] = useState(false)
  const cloudTitle =
    coverUnavailable === 'cloudOnly' || coverUnavailable === 'downloading'
      ? 'Stored in iCloud'
      : undefined

  useLayoutEffect(() => {
    const img = imgRef.current
    if (isVideo || !img || !coverUrl) {
      setPortraitPhoto(false)
      return
    }
    const sync = () => {
      setPortraitPhoto(img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth)
    }
    if (img.complete) sync()
    else setPortraitPhoto(false)
  }, [coverUrl, isVideo])

  const photoClass = portraitPhoto ? 'is-contained' : undefined
  const syncPortraitPhoto = (img: HTMLImageElement) => {
    setPortraitPhoto(img.naturalWidth > 0 && img.naturalHeight > img.naturalWidth)
  }

  let thumb: ReactNode
  if (!isVideo) {
    thumb = coverUrl ? (
      <img
        ref={imgRef}
        src={coverUrl}
        alt=""
        draggable={false}
        className={photoClass}
        onLoad={(e) => syncPortraitPhoto(e.currentTarget)}
      />
    ) : (
      <span className="library-project__thumb-fallback" aria-hidden title={cloudTitle}>
        <ImageIcon />
      </span>
    )
  } else if (isImageDataUrl(coverUrl)) {
    thumb = <img src={coverUrl} alt="" draggable={false} />
  } else {
    thumb = (
      <span className="library-project__thumb-fallback" aria-hidden title={cloudTitle}>
        <VideoIcon />
      </span>
    )
  }

  return (
    <button
      ref={cellRef}
      type="button"
      className="library-project__cell"
      onClick={onOpen}
      title={nameOf(entry)}
    >
      <span className={`library-project__thumb${portraitPhoto ? ' is-contained' : ''}`}>{thumb}</span>
      <span className="library-project__cell-name">{nameOf(entry)}</span>
    </button>
  )
}

/* ───────────────────────── single-capture preview ───────────────────────── */

function PreviewPane({
  entry,
  row,
  projectOptions,
  isRenaming,
  renameDraft,
  onRenameDraft,
  onBeginRename,
  onCommitRename,
  onCancelRename,
  onCreateProject,
  onMoveToProject,
  onTidy,
  onAcceptName,
  onHideSuggestion,
  onMoveToTrash,
  fromToTidy = false,
  onBackToProject,
  onEdited,
  onContextMenu
}: {
  entry: CaptureRecord
  row: RowState
  projectOptions: string[]
  isRenaming: boolean
  renameDraft: string
  onRenameDraft: (v: string) => void
  onBeginRename: () => void
  onCommitRename: (name?: string) => void
  onCancelRename: () => void
  onCreateProject: () => void
  onMoveToProject: (name: string) => void
  onTidy: () => void
  onAcceptName: (name: string) => void
  onHideSuggestion: () => void
  onMoveToTrash: () => void
  fromToTidy?: boolean
  onBackToProject: () => void
  /** The file was cropped or trimmed. */
  onEdited: () => void
  onContextMenu: (e: ReactMouseEvent) => void
}) {
  const skipCommit = useRef(false)
  const nameCellRef = useRef<HTMLDivElement>(null)
  const [discardAlertDismissed, setDiscardAlertDismissed] = useState(false)
  const committedProject = projectOf(entry)
  const displayedName = nameOf(entry)
  const displayedProject = committedProject ?? NONE_GROUP
  const suggestedProjects = suggestedProjectNames(row)
  const openName = openSuggestedName(entry, row)
  // Tidied by hand: the bar shows on its own. Otherwise only while renaming.
  const revealsBar = row.revealsSuggestion && !row.isLoading
  const barName =
    openName && (isRenaming ? !sameCI(openName, renameDraft.trim()) : revealsBar)
      ? openName
      : null

  const isVideo = isRecording(entry)
  const image = useFileDataUrl(isVideo ? null : entry.path, entry.createdAt, {
    allowDownload: true,
    fullResolution: true
  })
  const mediaToolRef = useRef<MediaToolHandle>(null)
  const video = usePlayableVideo(isVideo ? entry : null)
  const { url: mediaUrl, unavailable: mediaUnavailable } = isVideo ? video : image
  const { url: posterUrl } = useFileDataUrl(
    isVideo ? coverSourcePath(entry) : null,
    entry.createdAt,
    { allowDownload: false, asCover: true }
  )
  const previewDownloading =
    mediaUnavailable === 'cloudOnly' || mediaUnavailable === 'downloading'
  const previewLoading = (
    <span
      className="library-preview__loading"
      role="status"
      aria-label={previewDownloading ? 'Downloading from iCloud' : 'Loading'}
    >
      {previewDownloading ? (
        'Downloading from iCloud…'
      ) : (
        <RabbitHopLoader size="preview" tone="secondary" isAnimating label="Loading" />
      )}
    </span>
  )

  const nameCell = (
    <div
      ref={nameCellRef}
      className={[
        'library-name-cell',
        'titlebar-no-drag',
        isRenaming ? 'is-renaming' : 'is-editable',
        barName ? 'has-suggest' : '',
        row.isLoading && !isRenaming ? 'is-secondary' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      title={!isRenaming ? 'Rename' : undefined}
      onClick={() => {
        if (!isRenaming) onBeginRename()
      }}
    >
      {isRenaming ? (
          <input
            className="library-name-cell__input"
            autoFocus
            value={renameDraft}
            spellCheck={false}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onRenameDraft(e.target.value)}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null
              if (next && nameCellRef.current?.contains(next)) return
              if (skipCommit.current) {
                skipCommit.current = false
                return
              }
              onCommitRename()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.target as HTMLInputElement).blur()
              } else if (e.key === 'Escape') {
                skipCommit.current = true
                onCancelRename()
              }
            }}
          />
      ) : row.isLoading ? (
        <ShimmerText active>{displayedName}</ShimmerText>
      ) : (
        <span className="library-name-cell__text">{displayedName}</span>
      )}
      {barName ? (
        <div
          className="library-name-cell__suggest"
          role="group"
          aria-label="Tidy suggestion"
          title=""
          onClick={(e) => e.stopPropagation()}
        >
          <span className="library-name-cell__suggest-label">Suggested</span>
          <button
            type="button"
            className="library-name-cell__suggest-chip"
            title={`Rename to ${barName}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!isRenaming) {
                onAcceptName(barName)
                return
              }
              skipCommit.current = true
              onRenameDraft(barName)
              onCommitRename(barName)
            }}
          >
            {barName}
          </button>
          {revealsBar ? (
            <button
              type="button"
              className="library-name-cell__suggest-dismiss"
              aria-label="Hide suggestion"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onHideSuggestion}
            >
              <Cross2Icon />
              <span className="library-name-cell__suggest-tip" aria-hidden>
                Hide suggestion
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )

  return (
    <div className="library-preview">
      <div className="library-preview__header">
        <div className="library-preview__row">
          <button
            type="button"
            className="btn-icon library-preview__back titlebar-no-drag"
            onClick={onBackToProject}
            title={fromToTidy || !committedProject ? 'Back to Unorganized' : 'Back to project'}
            aria-label={fromToTidy || !committedProject ? 'Back to Unorganized' : 'Back to project'}
          >
            <ArrowLeftIcon />
          </button>
          <div className="titlebar-no-drag">
            <TagKindDropdown
              selected={displayedProject}
              options={projectOptions}
              suggestedProjects={suggestedProjects}
              onRemove={!committedProject ? undefined : () => onMoveToProject('')}
              onSelect={(name) => {
                if (committedProject && sameCI(name, committedProject)) return
                onMoveToProject(name)
              }}
              onCreateNew={onCreateProject}
            />
          </div>
          <span className="library-slash">/</span>
          {nameCell}
          <div className="library-preview__actions titlebar-no-drag">
            <SoftDropdown
              iconOnly
              className="library-preview__more"
              value={<DotsHorizontalIcon />}
              title="More actions"
              align="trailing"
            >
              {({ close }) => (
                <>
                  <SoftDropdownRow
                    title="Tidy manually"
                    onSelect={onTidy}
                    onRequestClose={close}
                  />
                  {mediaUrl && (!isVideo || canTrimVideo(entry.path)) ? (
                    <SoftDropdownRow
                      title={isVideo ? 'Trim' : 'Crop'}
                      onSelect={() => mediaToolRef.current?.begin()}
                      onRequestClose={close}
                    />
                  ) : null}
                  <SoftDropdownRow
                    title="Move to Trash"
                    onSelect={onMoveToTrash}
                    onRequestClose={close}
                  />
                </>
              )}
            </SoftDropdown>
          </div>
        </div>
      </div>

      {row.suggestion?.recommendDiscard && !discardAlertDismissed ? (
        <div className="library-preview__alert titlebar-no-drag" role="status">
          <span className="library-preview__alert-icon" aria-hidden>
            <ExclamationTriangleIcon size={14} />
          </span>
          <p className="library-preview__alert-text">
            <strong>Move to Trash?</strong>{' '}
            {row.suggestion.recommendDiscard.reason}
          </p>
          <div className="library-preview__alert-actions">
            <button
              type="button"
              className="btn compact library-preview__alert-trash"
              onClick={onMoveToTrash}
            >
              Move to Trash
            </button>
            <button
              type="button"
              className="library-preview__alert-dismiss"
              onClick={() => setDiscardAlertDismissed(true)}
              aria-label="Dismiss review note"
              title="Dismiss"
            >
              <Cross2Icon size={13} />
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={`library-preview__body${mediaUrl ? ' has-tools' : ''}`}
        onContextMenu={onContextMenu}
      >
        {isVideo ? (
          mediaUrl ? (
            <VideoTrimmer
              ref={mediaToolRef}
              captureId={entry.id}
              videoUrl={mediaUrl}
              posterUrl={posterUrl}
              onSaved={onEdited}
            />
          ) : posterUrl ? (
            <img src={posterUrl} alt="" className="is-loading" />
          ) : (
            previewLoading
          )
        ) : mediaUrl ? (
          <ImageCropper
            ref={mediaToolRef}
            captureId={entry.id}
            imageUrl={mediaUrl}
            onSaved={onEdited}
          />
        ) : (
          previewLoading
        )}
      </div>
    </div>
  )
}

/* ───────────────────────── multi-select (bulk) pane ───────────────────────── */

interface MultiSelectProps {
  entries: CaptureRecord[]
  rows: Record<string, RowState>
  projectOptions: string[]
  onBack: () => void
  /** Manual Tidy button — toggles cancel while loading. */
  onTidy: (e: CaptureRecord) => void
  onAcceptAll: (ids: string[]) => void
  onDismissAll: (ids: string[]) => void
  /** True while this pane is the To Tidy queue review, which can group by project. */
  isToTidy?: boolean
  /** True while an external image is being dragged over the window on To Tidy. */
  isImportDropActive?: boolean
  /** Incremented after importing files so the review list scrolls to the top. */
  scrollTopTick?: number
  onAccept: (e: CaptureRecord) => void
  onDismiss: (e: CaptureRecord) => void
  onRevert: (e: CaptureRecord) => void
  onSelectName: (name: string, id: string) => void
  onSelectProject: (project: string, id: string) => void
  onClearProject: (id: string) => void
  onCreateProject: (id: string) => void
  onMoveToProject: (id: string, name: string) => void
  onTrash: (e: CaptureRecord) => void
  onUndoTrash: (e: CaptureRecord) => Promise<string | null> | string | null | void
  onShowTrashedInFinder: (e: CaptureRecord) => void
  onOpen: (e: CaptureRecord) => void
}

function MultiSelectPane(props: MultiSelectProps) {
  const { entries, rows, isToTidy = false, scrollTopTick = 0 } = props
  const rowOf = (e: CaptureRecord) => rows[e.id] ?? emptyRow()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [grouped, setGrouped] = useState(() => (isToTidy ? readToTidyGrouped() : false))

  useEffect(() => {
    if (!isToTidy) setGrouped(false)
    else setGrouped(readToTidyGrouped())
  }, [isToTidy])

  useEffect(() => {
    if (scrollTopTick > 0) scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [scrollTopTick])

  const setGroupedView = (next: boolean) => {
    setGrouped(next)
    if (isToTidy) persistToTidyGrouped(next)
  }

  const isAnyLoading = entries.some((e) => rowOf(e).isLoading)
  const pendingCount = entries.filter((e) => rowOf(e).suggestion).length
  const acceptAllCount = entries.filter((e) => {
    const s = rowOf(e).suggestion
    return s !== null && s.confidence >= ACCEPT_ALL_MIN_CONFIDENCE
  }).length

  const imageCount = entries.filter((e) => !isRecording(e)).length
  const videoCount = entries.filter(isRecording).length
  const countParts: string[] = []
  if (imageCount > 0) countParts.push(imageCount === 1 ? '1 image' : `${imageCount} images`)
  if (videoCount > 0) countParts.push(videoCount === 1 ? '1 video' : `${videoCount} videos`)
  const countLabel = countParts.length ? countParts.join(', ') : '0 images'
  const reviewIds = entries.map((e) => e.id)

  const bottomPad = pendingCount > 0 ? 56 : 0

  return (
    <div className={`library-bulk${isToTidy ? ' is-to-tidy' : ''}`}>
      {!isToTidy ? (
        <div className="library-bulk__header">
          <button
            type="button"
            className="btn-icon titlebar-no-drag"
            onClick={props.onBack}
            title="Back"
            aria-label="Back"
          >
            <ArrowLeftIcon />
          </button>
          <span className="library-bulk__count">{countLabel}</span>
        </div>
      ) : null}

      <div className="library-bulk__scroll" ref={scrollRef}>
        {isToTidy ? (
          <>
            <div className="library-bulk__drag titlebar-drag" aria-hidden />
            <div className="library-bulk__hero">
              <h1 className="library-bulk__title">
                Tidy your images and videos into projects with Grabbit
              </h1>
            </div>
            <div className="library-bulk__header is-to-tidy">
              <p className="library-bulk__count">{countLabel}</p>
              <div className="library-bulk__view titlebar-no-drag" role="group" aria-label="Unorganized view">
                <button
                  type="button"
                  className={!grouped ? 'is-active' : ''}
                  aria-pressed={!grouped}
                  onClick={() => setGroupedView(false)}
                >
                  Single
                </button>
                <button
                  type="button"
                  className={grouped ? 'is-active' : ''}
                  aria-pressed={grouped}
                  onClick={() => setGroupedView(true)}
                >
                  By project
                </button>
              </div>
            </div>
          </>
        ) : null}
        <SingleReview {...props} bottomPad={bottomPad} grouped={isToTidy && grouped} />
      </div>

      {isToTidy && props.isImportDropActive ? (
        <div className="library-bulk__drop-overlay" aria-hidden>
          <div className="library-bulk__drop-card">
            <ImageIcon size={20} />
            <span className="library-bulk__drop-title">Drop to import copy</span>
            <span className="library-bulk__drop-hint">Adds a copy to Unorganized</span>
          </div>
        </div>
      ) : null}

      {pendingCount > 0 ? (
        <div className="library-bulk__bar">
          <button
            type="button"
            className="btn"
            disabled={isAnyLoading}
            onClick={() => props.onDismissAll(reviewIds)}
            title="Dismiss all pending suggestions"
          >
            Dismiss All
          </button>
          <button
            type="button"
            className="btn solid"
            disabled={isAnyLoading || acceptAllCount === 0}
            onClick={() => props.onAcceptAll(reviewIds)}
            title={
              acceptAllCount < pendingCount
                ? `Accepts suggestions with confidence ≥ 0.7 (${pendingCount - acceptAllCount} lower-confidence left for manual review)`
                : 'Accept suggestions with confidence ≥ 0.7'
            }
          >
            {acceptAllCount > 0 ? `Accept All (${acceptAllCount})` : 'Accept All'}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function BulkThumb({
  entry,
  className,
  expanded = false
}: {
  entry: CaptureRecord
  className: string
  /** When true, recordings autoplay + loop in the enlarged thumb. */
  expanded?: boolean
}) {
  const isVideo = isRecording(entry)
  const { url: coverUrl, unavailable: coverUnavailable } = useFileDataUrl(
    coverSourcePath(entry),
    entry.createdAt,
    { allowDownload: false, asCover: isVideo }
  )
  // Expanded preview may download; collapsed covers stay stills.
  const { url: videoUrl } = useFileDataUrl(
    isVideo && expanded ? entry.path : null,
    entry.createdAt,
    { cache: false, allowDownload: expanded }
  )
  const videoRef = useRef<HTMLVideoElement>(null)
  const cloudTitle =
    coverUnavailable === 'cloudOnly' || coverUnavailable === 'downloading'
      ? 'Stored in iCloud'
      : undefined

  useEffect(() => {
    const v = videoRef.current
    if (!v || !isVideo) return
    v.muted = true
    v.playsInline = true
    if (expanded) {
      v.loop = true
      void v.play().catch(() => undefined)
    } else {
      v.loop = false
      v.pause()
      try {
        if (v.currentTime !== 0) v.currentTime = 0
      } catch {
        /* ignore seek errors before metadata */
      }
    }
  }, [expanded, isVideo, videoUrl])

  if (!isVideo) {
    return (
      <div className={className}>
        {coverUrl ? (
          <img src={coverUrl} alt="" draggable={false} />
        ) : (
          <span className="library-bulk-thumb__placeholder" title={cloudTitle}>
            <ImageIcon />
          </span>
        )}
      </div>
    )
  }

  // Prefer the persisted cover image — full video data-URLs are unreliable for
  // .mov and flood IPC when many To Tidy rows load at once.
  if (isImageDataUrl(coverUrl) && !(expanded && videoUrl)) {
    return (
      <div className={className}>
        <img src={coverUrl} alt="" draggable={false} />
      </div>
    )
  }

  // Expanded — looping muted preview; keep cover as poster while it starts.
  if (expanded && videoUrl) {
    return (
      <div className={className}>
        {isImageDataUrl(coverUrl) ? <img src={coverUrl} alt="" draggable={false} /> : null}
        <video
          ref={videoRef}
          src={videoUrl}
          poster={isImageDataUrl(coverUrl) ? coverUrl : undefined}
          muted
          loop
          playsInline
          autoPlay
          draggable={false}
        />
      </div>
    )
  }

  return (
    <div className={className}>
      <span className="library-bulk-thumb__placeholder" title={cloudTitle}>
        <VideoIcon />
      </span>
    </div>
  )
}

function Slash() {
  return (
    <span className="library-slash" aria-hidden>
      /
    </span>
  )
}

/** Borderless trash control — opens a confirm modal before moving. */
function TrashConfirmButton({
  disabled,
  captureName,
  onConfirm
}: {
  disabled?: boolean
  captureName: string
  onConfirm: () => void
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button
        type="button"
        className="library-bulk-single-trash"
        disabled={disabled}
        title="Move to Trash"
        aria-label="Move to Trash"
        onClick={(e) => {
          e.stopPropagation()
          if (disabled) return
          setOpen(true)
        }}
      >
        <TrashIcon />
      </button>
      {open
        ? createPortal(
            <div
              className="modal-backdrop"
              onMouseDown={() => setOpen(false)}
              role="presentation"
            >
              <div
                className="modal-card"
                role="alertdialog"
                aria-labelledby="tidy-trash-title"
                aria-describedby="tidy-trash-desc"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <h3 id="tidy-trash-title">Move to Trash?</h3>
                <p id="tidy-trash-desc">
                  “{captureName}” will be moved to the Trash. You can undo from this list.
                </p>
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={() => setOpen(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn solid"
                    autoFocus
                    onClick={() => {
                      setOpen(false)
                      onConfirm()
                    }}
                  >
                    Move to Trash
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  )
}

function isFocusableRow(row: RowState | undefined): boolean {
  // Missing row state is a normal expandable item — only trash / tidied tombstones are not.
  return !row?.trashed && !row?.acceptedSnapshot
}

function pickFocusId(
  entries: CaptureRecord[],
  rows: Record<string, RowState>,
  preferred: string | null
): string | null {
  if (entries.length === 0) return null
  if (preferred && entries.some((e) => e.id === preferred) && isFocusableRow(rows[preferred])) {
    return preferred
  }
  const withSuggestion = entries.find(
    (e) => isFocusableRow(rows[e.id]) && rows[e.id]?.suggestion
  )
  if (withSuggestion) return withSuggestion.id
  const loading = entries.find((e) => isFocusableRow(rows[e.id]) && rows[e.id]?.isLoading)
  if (loading) return loading.id
  return entries.find((e) => isFocusableRow(rows[e.id]))?.id ?? null
}

function nextFocusId(
  entries: CaptureRecord[],
  rows: Record<string, RowState>,
  fromId: string
): string | null {
  const idx = entries.findIndex((e) => e.id === fromId)
  if (idx < 0) return pickFocusId(entries, rows, null)
  // Always the next focusable neighbor (wraps) — never skip ahead to a ready suggestion.
  const ordered = [...entries.slice(idx + 1), ...entries.slice(0, idx)]
  return ordered.find((e) => isFocusableRow(rows[e.id]))?.id ?? null
}

/** Grammarly-style review: items stay put; click expands/collapses in place. */
function SingleReview(props: MultiSelectProps & { bottomPad: number; grouped?: boolean }) {
  const { entries, rows, bottomPad, grouped = false } = props
  const groups = useMemo(() => groupReviewEntries(entries, rows), [entries, rows])
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const visibleEntries = useMemo(() => {
    if (!grouped) return entries
    return groups.flatMap((group) =>
      collapsedGroups.has(group.name) ? [] : group.entries
    )
  }, [grouped, entries, groups, collapsedGroups])
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    pickFocusId(visibleEntries, rows, null)
  )
  /** Prefer this id after Undo trash — wins over auto-advance when rows reload. */
  const pendingExpandRef = useRef<string | null>(null)
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const visibleRef = useRef(visibleEntries)
  visibleRef.current = visibleEntries

  useEffect(() => {
    setExpandedId((prev) => {
      const pending = pendingExpandRef.current
      if (pending) {
        // Undo / restore in flight — never steal focus to a different row.
        if (entries.some((e) => e.id === pending) && isFocusableRow(rows[pending])) {
          pendingExpandRef.current = null
          return pending
        }
        return pending
      }
      if (prev && visibleEntries.some((e) => e.id === prev) && isFocusableRow(rows[prev])) {
        return prev
      }
      if (prev && entries.some((e) => e.id === prev) && isFocusableRow(rows[prev])) {
        // Grouped view: keep the expanded row even if its project group is collapsed.
        if (grouped) return prev
      }
      // Auto-pick when the expanded item left, was trashed, or list reshuffled.
      if (prev) return pickFocusId(visibleEntries, rows, null)
      return null
    })
  }, [entries, rows, visibleEntries, grouped])

  const expandEntry = (entry: CaptureRecord) => {
    pendingExpandRef.current = null
    if (grouped) {
      const groupName = reviewGroupName(entry, rows[entry.id] ?? emptyRow())
      setCollapsedGroups((prev) => {
        let changed = false
        const next = new Set(prev)
        prev.forEach((name) => {
          if (name === groupName || sameCI(name, groupName)) {
            next.delete(name)
            changed = true
          }
        })
        return changed ? next : prev
      })
    }
    setExpandedId(entry.id)
  }

  const advanceThen = (id: string, action: (e: CaptureRecord) => void, entry: CaptureRecord) => {
    const next = nextFocusId(visibleRef.current, rows, id)
    pendingExpandRef.current = null
    if (next && next !== id) {
      const nextEntry = entries.find((e) => e.id === next)
      if (nextEntry) expandEntry(nextEntry)
      else setExpandedId(next)
    } else {
      setExpandedId(null)
    }
    action(entry)
  }

  const renderItem = (entry: CaptureRecord) => {
    const row = rows[entry.id] ?? emptyRow()
    const expanded = entry.id === expandedId && !row.trashed && !row.acceptedSnapshot
    return (
      <BulkSingleItem
        key={entry.id}
        {...props}
        entry={entry}
        row={row}
        expanded={expanded}
        card={grouped}
        onToggle={() => {
          if (row.trashed || row.acceptedSnapshot) return
          if (expanded) {
            pendingExpandRef.current = null
            setExpandedId(null)
            return
          }
          expandEntry(entry)
        }}
        onAccept={(e) => advanceThen(e.id, props.onAccept, e)}
        onDismiss={(e) => advanceThen(e.id, props.onDismiss, e)}
        onTrash={(e) => advanceThen(e.id, props.onTrash, e)}
        onUndoTrash={(e) => {
          // Lock expand target only after restore succeeds — a failed undo used
          // to setExpandedId on the tombstone, then auto-pick another row (screen jump).
          pendingExpandRef.current = e.id
          void Promise.resolve(props.onUndoTrash(e)).then((restoredId) => {
            if (!restoredId) {
              pendingExpandRef.current = null
              return
            }
            pendingExpandRef.current = restoredId
            const restored = entriesRef.current.find((x) => x.id === restoredId)
            if (restored) expandEntry(restored)
            else setExpandedId(restoredId)
          })
        }}
      />
    )
  }

  return (
    <div
      className={`library-bulk-single ${grouped ? 'is-grouped' : ''}`}
      style={{ paddingBottom: bottomPad + 8 }}
      role="list"
      aria-label="Unorganized"
    >
      {grouped
        ? groups.map((group) => {
            const collapsed = collapsedGroups.has(group.name)
            const ids = group.entries.map((e) => e.id)
            const pending = group.entries.filter((e) => rows[e.id]?.suggestion).length
            const acceptCount = group.entries.filter((e) => {
              const s = rows[e.id]?.suggestion
              return Boolean(s && s.confidence >= ACCEPT_ALL_MIN_CONFIDENCE)
            }).length
            const label = displayReviewGroupName(group.name)
            return (
              <section
                key={group.name}
                className="library-bulk-group"
                role="group"
                aria-label={label}
              >
                <div className="library-bulk-group__header">
                  <button
                    type="button"
                    className="library-bulk-group__disclosure"
                    aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
                    aria-expanded={!collapsed}
                    onClick={() => {
                      setCollapsedGroups((prev) => {
                        const next = new Set(prev)
                        if (next.has(group.name)) next.delete(group.name)
                        else next.add(group.name)
                        return next
                      })
                    }}
                  >
                    {collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
                  </button>
                  <button
                    type="button"
                    className="library-bulk-group__title"
                    onClick={() => {
                      setCollapsedGroups((prev) => {
                        const next = new Set(prev)
                        if (next.has(group.name)) next.delete(group.name)
                        else next.add(group.name)
                        return next
                      })
                    }}
                  >
                    <span className="library-bulk-group__name">{label}</span>
                    <span className="library-bulk-group__count">
                      {group.entries.length === 1 ? '1 file' : `${group.entries.length} files`}
                    </span>
                  </button>
                  {pending > 0 ? (
                    <div className="library-bulk-group__actions">
                      <button
                        type="button"
                        className="btn"
                        title={`Dismiss suggestions for ${label}`}
                        onClick={() => props.onDismissAll(ids)}
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        className="btn solid"
                        disabled={acceptCount === 0}
                        title={`Accept suggestions for ${label}`}
                        onClick={() => props.onAcceptAll(ids)}
                      >
                        {acceptCount > 0 ? `Accept (${acceptCount})` : 'Accept'}
                      </button>
                    </div>
                  ) : null}
                </div>
                {collapsed ? null : (
                  <div className="library-bulk-group__grid" role="list">
                    {group.entries.map(renderItem)}
                  </div>
                )}
              </section>
            )
          })
        : entries.map(renderItem)}
    </div>
  )
}

function BulkSingleItem({
  entry,
  row,
  expanded,
  card = false,
  onToggle,
  projectOptions,
  onTidy,
  onAccept,
  onRevert,
  onSelectName,
  onSelectProject,
  onClearProject,
  onCreateProject,
  onTrash,
  onUndoTrash,
  onShowTrashedInFinder,
  onOpen
}: MultiSelectProps & {
  entry: CaptureRecord
  row: RowState
  expanded: boolean
  /** Grouped To Tidy uses thumbnail cards instead of review rows. */
  card?: boolean
  onToggle: () => void
}) {
  const handoff = row.isAccepting
  const hasSuggestion = row.suggestion !== null && !handoff
  /** Idle / loading / empty — offer per-item Tidy (loading click cancels). */
  const showTidy = !handoff && !hasSuggestion && !row.acceptedSnapshot
  const committedProject = projectOf(entry)
  const pathText = `${committedProject ?? NONE_GROUP} / ${nameOf(entry)}`
  const displayName = row.acceptHandoffName ?? nameOf(entry)
  const displayProject = row.acceptHandoffProject ?? committedProject ?? NONE_GROUP
  const suggestProject = effectiveProject(row) ?? committedProject ?? NONE_GROUP
  const suggestName = effectiveName(row) ?? nameOf(entry)
  const suggestText = `${suggestProject} / ${suggestName}`
  const tidySuggestedName = row.suggestion?.suggestedName
    ? stripLeadingListMarker(row.suggestion.suggestedName) || null
    : null
  const committedDraftName =
    row.nameChosen && row.selectedName?.trim()
      ? stripLeadingListMarker(row.selectedName) || nameOf(entry)
      : nameOf(entry)

  if (row.trashed) {
    const trashedName = nameOf(row.trashed.record)
    if (card) {
      return (
        <div className="library-bulk-tidy-card is-trashed" role="listitem">
          <div className="library-bulk-tidy-card__thumb">
            <BulkThumb entry={row.trashed.record} className="library-bulk-thumb is-fill" />
          </div>
          <div className="library-bulk-tidy-card__body">
            <span className="library-bulk-tidy-card__title">{trashedName}</span>
            <span className="library-bulk-tidy-card__meta">Moved to trash</span>
            <span className="library-bulk-single-trash-actions">
              <button
                type="button"
                onClick={() => onUndoTrash(entry)}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => onShowTrashedInFinder(entry)}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                Show in Finder
              </button>
            </span>
          </div>
        </div>
      )
    }
    return (
      <div className="library-bulk-single-item is-trashed" role="listitem">
        <div className="library-bulk-single-row">
          <span className="library-bulk-single-trash-label">
            <span className="library-bulk-single-trash-name">{trashedName}</span>
            {' · '}
            Moved to trash
          </span>
          <span className="library-bulk-single-trash-actions">
            <button
              type="button"
              onClick={() => onUndoTrash(entry)}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => onShowTrashedInFinder(entry)}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              Show in Finder
            </button>
          </span>
        </div>
      </div>
    )
  }

  // Accepted — stay collapsed as a tidied tombstone (no re-expand).
  if (row.acceptedSnapshot) {
    if (card) {
      return (
        <div className="library-bulk-tidy-card is-tidied" role="listitem">
          <div className="library-bulk-tidy-card__thumb">
            <BulkThumb entry={entry} className="library-bulk-thumb is-fill" />
          </div>
          <div className="library-bulk-tidy-card__body">
            <span className="library-bulk-tidy-card__title">{pathText}</span>
            <span className="library-bulk-tidy-card__meta">Tidied</span>
            <span className="library-bulk-single-tidied-actions">
              <button
                type="button"
                title="Undo tidy"
                onClick={() => onRevert(entry)}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                Undo
              </button>
              <button
                type="button"
                title="View capture"
                onClick={() => onOpen(entry)}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                View
              </button>
            </span>
          </div>
        </div>
      )
    }
    return (
      <div className="library-bulk-single-item is-tidied" role="listitem">
        <div className="library-bulk-single-row">
          <span className="library-bulk-single-tidied-label">
            <span className="library-bulk-single-tidied-path">{pathText}</span>
            {' · '}
            Tidied
          </span>
          <span className="library-bulk-single-tidied-actions">
            <button
              type="button"
              title="Undo tidy"
              onClick={() => onRevert(entry)}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              Undo
            </button>
            <button
              type="button"
              title="View capture"
              onClick={() => onOpen(entry)}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              View
            </button>
          </span>
        </div>
      </div>
    )
  }

  if (card && !expanded) {
    return (
      <div
        className="library-bulk-tidy-card"
        role="listitem"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button, input, a, [role="button"]')) return
          onToggle()
        }}
      >
        <div
          className="library-bulk-tidy-card__thumb"
          role="button"
          tabIndex={0}
          title="Expand suggestion"
          aria-label={`Expand ${nameOf(entry)}`}
          onClick={onToggle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onToggle()
            }
          }}
        >
          <BulkThumb entry={entry} className="library-bulk-thumb is-fill" />
          {row.isLoading ? (
            <span className="library-bulk-tidy-card__loading" title="Tidying…">
              <RabbitHopLoader size="compact" isAnimating />
            </span>
          ) : null}
          {row.suggestion && !row.isLoading ? (
            <span className="library-bulk-single-badge" aria-hidden />
          ) : null}
        </div>
        <div className="library-bulk-tidy-card__body">
          <button
            type="button"
            className="library-bulk-tidy-card__title"
            aria-expanded={false}
            onClick={onToggle}
          >
            {row.isLoading ? (
              <ShimmerText active>{hasSuggestion ? suggestText : pathText}</ShimmerText>
            ) : hasSuggestion ? (
              suggestText
            ) : (
              pathText
            )}
          </button>
          <span className="library-bulk-tidy-card__meta">
            {row.isLoading ? <ShimmerText active>{pathText}</ShimmerText> : pathText}
          </span>
        </div>
      </div>
    )
  }

  const onThumbClick = () => {
    if (expanded) onOpen(entry)
    else onToggle()
  }

  return (
    <div
      className={`library-bulk-single-item ${expanded ? 'is-expanded' : ''} ${card ? 'is-card' : ''}`}
      role="listitem"
      onClick={
        expanded
          ? undefined
          : (e) => {
              // Whole collapsed row expands; ignore nested control clicks.
              if ((e.target as HTMLElement).closest('button, input, a, [role="button"]')) return
              onToggle()
            }
      }
    >
      <div className="library-bulk-single-row">
        <div
          className="library-bulk-single-thumb"
          role="button"
          tabIndex={0}
          title={expanded ? 'Preview capture' : 'Expand suggestion'}
          aria-label={expanded ? `Preview ${nameOf(entry)}` : `Expand ${nameOf(entry)}`}
          onClick={onThumbClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onThumbClick()
            }
          }}
        >
          <BulkThumb
            entry={entry}
            expanded={expanded}
            className="library-bulk-thumb is-fill"
          />
        </div>

        <div className="library-bulk-single-main">
          <button
            type="button"
            className={`library-bulk-single-existing ${hasSuggestion || handoff ? 'is-tertiary' : ''}`}
            aria-expanded={expanded}
            onClick={() => {
              if (!expanded) onToggle()
            }}
          >
            {row.isLoading ? <ShimmerText active>{pathText}</ShimmerText> : pathText}
          </button>

          {row.isLoading ? (
            <div className="library-bulk-single-status" title="Tidying…">
              <RabbitHopLoader size="compact" isAnimating />
            </div>
          ) : hasSuggestion ? (
            <div className="library-bulk-single-suggest">
              <button
                type="button"
                className="library-bulk-single-suggest__text"
                aria-hidden={expanded}
                tabIndex={expanded ? -1 : 0}
                onClick={onToggle}
              >
                {suggestText}
              </button>
              <div
                className="library-bulk-single-suggest__editors"
                aria-hidden={!expanded}
                {...(!expanded ? { inert: true } : {})}
              >
                <TagKindDropdown
                  selected={
                    showsProjectPicker(row)
                      ? (effectiveProject(row) ?? NONE_GROUP)
                      : (committedProject ?? NONE_GROUP)
                  }
                  options={projectOptions}
                  suggestedProjects={suggestedProjectNames(row)}
                  onRemove={
                    (showsProjectPicker(row)
                      ? effectiveProject(row) !== null
                      : Boolean(committedProject))
                      ? () => onClearProject(entry.id)
                      : undefined
                  }
                  onSelect={(p) => onSelectProject(p, entry.id)}
                  onCreateNew={() => onCreateProject(entry.id)}
                />
                <Slash />
                <TidyNameField
                  value={committedDraftName}
                  suggestedName={tidySuggestedName}
                  fillsAvailableWidth
                  onCommit={(name) => onSelectName(name, entry.id)}
                  onAccept={(name) => {
                    // The suggested name chip keeps focus where it was, so a folder
                    // still being typed has to be committed before accepting.
                    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
                    onSelectName(name, entry.id)
                    onAccept(entry)
                  }}
                />
              </div>
            </div>
          ) : handoff ? (
            <div className="library-bulk-single-suggest__editors is-visible">
              <TagKindDropdown
                selected={displayProject}
                options={projectOptions}
                isReadOnly
                slidesSelectionChanges={row.slidesProjectOnAccept}
                onSelect={() => undefined}
                onCreateNew={() => undefined}
              />
              <Slash />
              {row.slidesNameOnAccept ? (
                <SlideUpReplace value={displayName}>
                  <span className="library-bulk-row__name">{displayName}</span>
                </SlideUpReplace>
              ) : (
                <span className="library-bulk-row__name">{displayName}</span>
              )}
            </div>
          ) : null}
        </div>

        <div className="library-bulk-single-actions">
          <div
            className="library-bulk-single-actions__expanded"
            aria-hidden={!expanded}
            {...(!expanded ? { inert: true } : {})}
          >
            {hasSuggestion ? null : showTidy ? (
              <AutoOrganizeButton
                isLoading={row.isLoading}
                onClick={() => onTidy(entry)}
              />
            ) : null}
            {!handoff ? (
              <TrashConfirmButton
                disabled={row.isAccepting}
                captureName={nameOf(entry)}
                onConfirm={() => onTrash(entry)}
              />
            ) : null}
          </div>
          {row.suggestion && !row.isLoading ? (
            <span className="library-bulk-single-badge" aria-hidden />
          ) : null}
        </div>
      </div>
    </div>
  )
}

