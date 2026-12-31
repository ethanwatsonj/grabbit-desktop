import type { ShortcutMap } from './shortcuts'

export type CaptureKind = 'screenshot' | 'recording' | 'audio'

export type LibraryPrimaryView = 'all' | 'media' | 'audio'

export interface LibraryFolderEntry {
  name: string
  relativePath: string
  itemCount: number
}

export interface LibraryBrowseResult {
  root: string
  relativePath: string
  folders: LibraryFolderEntry[]
  files: CaptureRecord[]
}

export type CaptureMode = 'fullscreen' | 'region' | 'window'

export type OrganizeProvider = 'appleFM' | 'gemini' | 'openAICompat'

export interface AiStatus {
  geminiConnected: boolean
  /** Last 4 characters of the key; null when it is too short or not in memory yet. */
  geminiKeyHint: string | null
  openAICompatConnected: boolean
  openAICompatKeyHint: string | null
  appleFMAvailable: boolean
  provider: OrganizeProvider
  helper: { available: boolean; screenTrusted: boolean; accessibilityTrusted: boolean }
}

/** Providers that can write the organize-style Settings summary. */
export type OrganizingStyleProvider = 'appleFM' | 'gemini'

/** Defaults for OpenAI-compatible BYOK (OpenRouter / Groq / Ollama / …). */
export const OPENAI_COMPAT_DEFAULTS = {
  baseUrl: 'https://openrouter.ai/api/v1',
  model: 'qwen/qwen2.5-vl-72b-instruct'
} as const

export interface WindowSignature {
  bundleID?: string
  appName?: string
  windowTitle?: string
  url?: string
}

/** Local vs iCloud / APFS dataless availability for a capture file. */
export type CloudAvailabilityState = 'local' | 'cloudOnly' | 'downloading' | 'unknown'

export interface CloudAvailability {
  state: CloudAvailabilityState
  isUbiquitous: boolean
  fileSize: number
  fileAllocatedSize: number
}

export interface EnsureLocalResult {
  ok: boolean
  state: CloudAvailabilityState
  downloaded: boolean
}

export interface ReadFileDataUrlOptions {
  /** When false, cloud-only files return unavailable instead of downloading. Default true. */
  allowDownload?: boolean
  /** When true, skip the 512px cover downscale (annotation / full preview). */
  fullResolution?: boolean
  /** When true, videos return a still cover instead of the movie bytes. */
  asCover?: boolean
}

export type ReadFileDataUrlResult =
  | string
  | null
  | { unavailable: 'cloudOnly' | 'downloading' | 'missing' }

export interface CaptureRecord {
  id: string
  kind: CaptureKind
  path: string
  createdAt: string
  thumbnailPath?: string
  projectTag?: string
  customTags: string[]
  windowSignature?: WindowSignature
  displayName?: string
  /** In a folder inside its project. The project only counts these. */
  inSubfolder?: boolean
}

/** What a project folder holds besides the captures shown in it. */
export interface ProjectContents {
  /** Everything that is not an image or video, in subfolders too. */
  otherFiles: number
  /** One of them, to show in Finder. */
  otherFilePath?: string
  subfolderCaptures: number
  /** The first subfolder with captures, to show in Finder. */
  subfolderPath?: string
}

/** Captures and projects that were moved or renamed in Finder. */
export interface FinderChanges {
  captures: Array<{
    fromId: string
    toId: string
    path: string
    displayName: string
    projectTag?: string
  }>
  projects: Array<{ from: string; to: string }>
}

/** What can be seen in a capture, read on this Mac. */
export interface ImageContents {
  /** The text it shows, one line per line of text. */
  text: string
  /** Apple's names for what it pictures, such as "food" or "consumer_electronics". */
  labels: string[]
}

export interface LibrarySearchMatch {
  id: string
  /** What matched inside the capture. Missing when its name or project matched. */
  snippet?: string
}

export interface LibrarySearchResult {
  matches: LibrarySearchMatch[]
  /** Captures not looked into yet, so they can only be found by name for now. */
  unread: number
}

export interface HistoryManifest {
  version: 1
  items: CaptureRecord[]
}

export type LibraryGroupBy = 'none' | 'project'
export type LibraryMediaKind = 'image' | 'video'

export interface AppSettings {
  destinationFolder: string | null
  onboardingComplete: boolean
  libraryIntroSeen: boolean
  organizeProvider: OrganizeProvider
  /** OpenAI-compatible base URL (OpenRouter, Groq, Ollama, LM Studio, …). */
  openAICompatBaseUrl: string
  /** Vision-capable model id for the OpenAI-compatible endpoint. */
  openAICompatModel: string
  libraryWidth: number
  libraryHeight: number
  recordingBackground: 'none' | 'warm' | 'cool' | 'midnight' | 'custom'
  micEnabledDefault: boolean
  libraryGroupBy: LibraryGroupBy
  /** Empty = show all media kinds (image + video). */
  libraryMediaFilter: LibraryMediaKind[]
  librarySidebarWidth: number
  /**
   * Global hotkeys. `null` disables that action.
   * Defaults mirror macOS screenshot chords (⌘⇧3/4/5); remapping frees the system shortcut.
   */
  shortcuts: ShortcutMap
  /** AI-written summary of how this library is organized; Settings shows read-only. */
  organizingStyle: string | null
  organizingStyleUpdatedAt: string | null
  organizingStyleProvider: OrganizingStyleProvider | null
}

/** A connected folder. Grabbit saves to and organizes only the active one. */
export interface Workspace {
  path: string
  name: string
  /** Path with the home folder shortened to ~. */
  displayPath: string
  active: boolean
  /** False when the folder was moved, deleted, or is on a disconnected disk. */
  available: boolean
}

/** Alternate project destination from Tidy vision, with a short why. */
export interface ProjectRecommendation {
  project: string
  reason: string
}

export interface OrganizeSuggestion {
  captureId: string
  suggestedName?: string | null
  suggestedProject?: string | null
  /** AI alternate project fits (variable count; primary usually first). */
  projectRecommendations?: ProjectRecommendation[]
  confidence: number
  rationale?: string
  /** Set when vision flags the capture as accidental, blurry, blank, or poorly framed. */
  recommendDiscard?: { reason: string }
  provider: OrganizeProvider | 'heuristic'
}

/** Pre-queued To Tidy draft (mirrors iOS DailyQueueDraft phases). */
export type ToTidyPhase = 'pending' | 'loading' | 'ready' | 'empty'

export interface ToTidyDraft {
  captureId: string
  phase: ToTidyPhase
  suggestion: OrganizeSuggestion | null
  updatedAt: string
  /**
   * Set when the user explicitly clicked Tidy / Run now. Kept even after the
   * capture is organized so preview re-tidy can surface a ready suggestion.
   * Background queue drafts omit this and are dropped once organized.
   */
  userRequested?: boolean
}

export interface ToTidySnapshot {
  drafts: ToTidyDraft[]
  candidateCount: number
  readyCount: number
  isWorking: boolean
}

/** Result of applying / reverting an organize action. File ids are path hashes, so `captureId` is the id after the move/rename. */
export interface OrganizeApplyResult {
  captureId: string
  path: string
  name: string
  projectTag?: string
}

export interface CaptureLocationSnapshot {
  name: string
  directoryPath: string
  projectTag?: string
}

/** Result of moving a capture to Finder Trash (for undo / reveal). */
export type DeleteCaptureResult =
  | { ok: false }
  | {
      ok: true
      record: CaptureRecord
      /** Path inside Trash when known — required for undo / reveal. */
      trashPath?: string
      thumbnailTrashPath?: string
    }

export interface RestoreCaptureRequest {
  record: CaptureRecord
  /** Path inside Trash when known; main can re-resolve by basename if empty/stale. */
  trashPath?: string
  thumbnailTrashPath?: string
}

/** Image payload dragged into To Tidy to import a copy into the library root. */
export type ImportImageInput =
  | { path: string }
  | { name?: string; mimeType?: string; bytes: Uint8Array }

export interface CaptureResult {
  record: CaptureRecord
  openAnnotate: boolean
}

export type RendererRoute =
  | 'library'
  | 'settings'
  | 'onboarding'
  | 'annotate'
  | 'video-annotate'
  | 'capture-bar'
  | 'region'
  | 'window-pick'
  | 'toast'
  | 'kitchen-sink'

export interface AnnotatePayload {
  captureId: string
  path: string
  kind: CaptureKind
}

export interface ToastPayload {
  captureId: string
  thumbnailDataUrl?: string
  path: string
  kind: CaptureKind
  /** Kitchen-sink / message-only toast copy */
  message?: string
  actionTitle?: string
}

/** Turn sent to the library chat model (not the persisted thread shape). */
export interface LibraryChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export type CreateProjectResult =
  | { ok: true; name: string }
  | { ok: false; reason: 'invalid' | 'exists' | 'failed' }

/** Suggested merge of one project folder into another. */
export interface MergeProjectSuggestion {
  id: string
  from: string
  into: string
  /** Resulting project name: one of the two, or a short name that represents both. */
  name: string
  reason: string
  previewFromIds: string[]
  previewIntoIds: string[]
}

/** Suggested new name for one file, offered in library chat. */
export interface RenameFileSuggestion {
  id: string
  captureId: string
  currentName: string
  name: string
  reason: string
}

/** Suggested move of one file into another project, offered in library chat. */
export interface MoveFileSuggestion {
  id: string
  captureId: string
  fileName: string
  /** Current project, or empty when the file is not in one. */
  from: string
  to: string
  reason: string
}

/** Suggested trip to the Trash for one file, offered in library chat. */
export interface TrashFileSuggestion {
  id: string
  captureId: string
  fileName: string
  reason: string
}

export type LibraryChatSuggestionStatus = 'pending' | 'dismissed' | 'accepted'

/** Persisted message in a library chat thread. */
export interface LibraryChatThreadMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  suggestions?: Array<MergeProjectSuggestion & { status: LibraryChatSuggestionStatus }>
  renames?: Array<RenameFileSuggestion & { status: LibraryChatSuggestionStatus }>
  moves?: Array<MoveFileSuggestion & { status: LibraryChatSuggestionStatus }>
  trashes?: Array<TrashFileSuggestion & { status: LibraryChatSuggestionStatus }>
  createdAt: number
}

/** Full persisted library chat thread. */
export interface LibraryChatThread {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: LibraryChatThreadMessage[]
}

/** Sidebar / history list row for a saved chat. */
export interface LibraryChatThreadSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  preview: string
}

export type LibraryChatBootstrap = {
  activeId: string | null
  active: LibraryChatThread | null
  threads: LibraryChatThreadSummary[]
}

export type LibraryChatAskResult =
  | {
      ok: true
      reply: string
      suggestions: MergeProjectSuggestion[]
      renames?: RenameFileSuggestion[]
      moves?: MoveFileSuggestion[]
      trashes?: TrashFileSuggestion[]
      provider: OrganizingStyleProvider
    }
  | { ok: false; error: string }
