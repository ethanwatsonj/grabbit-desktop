/**
 * Persist library chat threads in Application Support (electron-store).
 */
import Store from 'electron-store'
import { randomUUID } from 'crypto'
import { currentWorkspace } from './workspaces'
import type {
  LibraryChatBootstrap,
  LibraryChatSuggestionStatus,
  LibraryChatThread,
  LibraryChatThreadMessage,
  LibraryChatThreadSummary,
  MergeProjectSuggestion,
  MoveFileSuggestion,
  RenameFileSuggestion,
  TrashFileSuggestion
} from '../../shared/types'
import { lastChatActivity } from '../../shared/libraryChatActivity'

type TitleSource = 'fallback' | 'appleFM'

type StoredLibraryChatThread = LibraryChatThread & {
  titleSource?: TitleSource
  titleDigest?: string
  /** The folder this chat is about. Chats only show while it is in use. */
  workspace?: string
}

type ChatStoreShape = {
  activeId: string | null
  threads: StoredLibraryChatThread[]
}

const MAX_CHAT_TITLE_CHARS = 52

const store = new Store<ChatStoreShape>({
  name: 'library-chats',
  defaults: {
    activeId: null,
    threads: []
  }
})

const SUGGESTION_STATUSES = new Set<LibraryChatSuggestionStatus>([
  'pending',
  'dismissed',
  'accepted'
])

function sameCI(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0
}

/** Normalize a sidebar chat label: single line, no quotes/bullets, no trailing period, compact. */
export function cleanChatTitle(raw: string): string {
  let text = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  let prev = ''
  while (text && text !== prev) {
    prev = text
    text = text
      .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
      .replace(/^(?:[-*•·]+|\d+[.)])\s+/, '')
      .replace(/[.…]+$/g, '')
      .trim()
  }
  if (!text) return ''
  if (text.length > MAX_CHAT_TITLE_CHARS) {
    const slice = text.slice(0, MAX_CHAT_TITLE_CHARS)
    const lastSpace = slice.lastIndexOf(' ')
    const cut = lastSpace >= 16 ? slice.slice(0, lastSpace) : slice
    text = cut.replace(/[.…,;:!?]+$/g, '').trim()
  }
  return text
}

/** Digest of the conversation content that should drive the sidebar title. */
export function chatTitleDigest(messages: LibraryChatThreadMessage[]): string {
  const parts: string[] = []
  for (const m of messages) {
    const sugCount = m.suggestions?.length ?? 0
    const acceptedCount = m.suggestions?.filter((s) => s.status === 'accepted').length ?? 0
    const renames = m.renames?.length
      ? `:r${m.renames.length}:${m.renames.filter((r) => r.status === 'accepted').length}`
      : ''
    const fileActions = [...(m.moves ?? []), ...(m.trashes ?? [])]
    const actions = fileActions.length
      ? `:a${fileActions.length}:${fileActions.filter((a) => a.status === 'accepted').length}`
      : ''
    parts.push(`${m.id}:${m.role}:${sugCount}:${acceptedCount}${renames}${actions}`)
  }
  return parts.join('|')
}

export function isThreadReadyForTitle(messages: LibraryChatThreadMessage[]): boolean {
  const last = messages[messages.length - 1]
  if (!last) return false
  return last.role === 'assistant' || last.role === 'system'
}

function titleFromMessages(messages: LibraryChatThreadMessage[]): string {
  const first = messages.find((m) => m.role === 'user')
  if (!first) return 'New chat'
  return cleanChatTitle(first.content) || 'New chat'
}

function previewFromMessages(messages: LibraryChatThreadMessage[]): string {
  const first = messages.find((m) => m.role === 'user' || m.role === 'assistant')
  if (!first) return ''
  return first.content.trim().replace(/\s+/g, ' ').slice(0, 80)
}

function normalizeStatus(raw: unknown): LibraryChatSuggestionStatus {
  return SUGGESTION_STATUSES.has(raw as LibraryChatSuggestionStatus)
    ? (raw as LibraryChatSuggestionStatus)
    : 'pending'
}

function normalizeRename(
  raw: unknown
): (RenameFileSuggestion & { status: LibraryChatSuggestionStatus }) | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const text = (key: string): string => (typeof row[key] === 'string' ? (row[key] as string) : '')
  const id = text('id')
  const captureId = text('captureId')
  const name = text('name')
  if (!id || !captureId || !name) return null
  return {
    id,
    captureId,
    currentName: text('currentName'),
    name,
    reason: text('reason'),
    status: normalizeStatus(row.status)
  }
}

function normalizeTrash(
  raw: unknown
): (TrashFileSuggestion & { status: LibraryChatSuggestionStatus }) | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const text = (key: string): string => (typeof row[key] === 'string' ? (row[key] as string) : '')
  const id = text('id')
  const captureId = text('captureId')
  if (!id || !captureId) return null
  return {
    id,
    captureId,
    fileName: text('fileName'),
    reason: text('reason'),
    status: normalizeStatus(row.status)
  }
}

function normalizeMove(
  raw: unknown
): (MoveFileSuggestion & { status: LibraryChatSuggestionStatus }) | null {
  const base = normalizeTrash(raw)
  if (!base) return null
  const row = raw as Record<string, unknown>
  if (typeof row.to !== 'string' || !row.to) return null
  return { ...base, from: typeof row.from === 'string' ? row.from : '', to: row.to }
}

function normalizeSuggestion(
  raw: unknown
): (MergeProjectSuggestion & { status: LibraryChatSuggestionStatus }) | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' ? row.id : ''
  const from = typeof row.from === 'string' ? row.from.trim() : ''
  const into = typeof row.into === 'string' ? row.into.trim() : ''
  const name =
    typeof row.name === 'string' && row.name.trim() ? row.name.trim() : into
  const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
  if (!id || !from || !into) return null
  const status = normalizeStatus(row.status)
  const previewFromIds = Array.isArray(row.previewFromIds)
    ? row.previewFromIds.filter((x): x is string => typeof x === 'string')
    : []
  const previewIntoIds = Array.isArray(row.previewIntoIds)
    ? row.previewIntoIds.filter((x): x is string => typeof x === 'string')
    : []
  return { id, from, into, name, reason, previewFromIds, previewIntoIds, status }
}

function normalizeMessage(raw: unknown): LibraryChatThreadMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' ? row.id : ''
  const role = row.role
  if (!id || (role !== 'user' && role !== 'assistant' && role !== 'system')) return null
  const content = typeof row.content === 'string' ? row.content : ''
  const createdAt =
    typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)
      ? row.createdAt
      : Date.now()
  const suggestions = Array.isArray(row.suggestions)
    ? row.suggestions
        .map(normalizeSuggestion)
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    : undefined
  const renames = Array.isArray(row.renames)
    ? row.renames.map(normalizeRename).filter((r): r is NonNullable<typeof r> => Boolean(r))
    : []
  const moves = Array.isArray(row.moves)
    ? row.moves.map(normalizeMove).filter((m): m is NonNullable<typeof m> => Boolean(m))
    : []
  const trashes = Array.isArray(row.trashes)
    ? row.trashes.map(normalizeTrash).filter((t): t is NonNullable<typeof t> => Boolean(t))
    : []
  return {
    id,
    role,
    content,
    createdAt,
    ...(suggestions && suggestions.length ? { suggestions } : {}),
    ...(renames.length ? { renames } : {}),
    ...(moves.length ? { moves } : {}),
    ...(trashes.length ? { trashes } : {})
  }
}

function normalizeThread(raw: unknown): StoredLibraryChatThread | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const id = typeof row.id === 'string' ? row.id : ''
  if (!id) return null
  const messages = Array.isArray(row.messages)
    ? row.messages
        .map(normalizeMessage)
        .filter((m): m is LibraryChatThreadMessage => Boolean(m))
    : []
  if (messages.length === 0) return null
  const createdAt =
    typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)
      ? row.createdAt
      : messages[0]?.createdAt ?? Date.now()
  // Derived, not read back: older saves stamped this whenever a chat was opened.
  const updatedAt = lastChatActivity(messages, createdAt)
  const rawTitle = typeof row.title === 'string' ? cleanChatTitle(row.title) : ''
  const title = rawTitle || titleFromMessages(messages)
  const titleSource: TitleSource | undefined =
    row.titleSource === 'appleFM' && rawTitle
      ? 'appleFM'
      : row.titleSource === 'fallback'
        ? 'fallback'
        : undefined
  const titleDigest =
    titleSource === 'appleFM' && typeof row.titleDigest === 'string' && row.titleDigest
      ? row.titleDigest
      : undefined
  return {
    id,
    title,
    createdAt,
    updatedAt,
    messages,
    ...(titleSource ? { titleSource } : {}),
    ...(titleDigest ? { titleDigest } : {}),
    ...(typeof row.workspace === 'string' ? { workspace: row.workspace } : {})
  }
}

function toPublicThread(thread: StoredLibraryChatThread): LibraryChatThread {
  return {
    id: thread.id,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    messages: thread.messages
  }
}

function readThreads(): StoredLibraryChatThread[] {
  const raw = store.get('threads')
  if (!Array.isArray(raw)) return []
  const out: StoredLibraryChatThread[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const thread = normalizeThread(item)
    if (!thread || seen.has(thread.id)) continue
    seen.add(thread.id)
    out.push(thread)
  }
  return out
}

function writeThreads(threads: StoredLibraryChatThread[]): void {
  store.set('threads', threads)
}

function toSummary(thread: StoredLibraryChatThread): LibraryChatThreadSummary {
  return {
    id: thread.id,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    preview: previewFromMessages(thread.messages)
  }
}

/** Chats saved before folders could be switched belong to the folder in use then. */
export function adoptUntaggedChats(workspace: string): void {
  const threads = readThreads()
  if (threads.every((t) => t.workspace)) return
  writeThreads(threads.map((t) => (t.workspace ? t : { ...t, workspace })))
}

function listSorted(threads: StoredLibraryChatThread[]): LibraryChatThreadSummary[] {
  const workspace = currentWorkspace()
  return threads
    .filter((t) => t.workspace === workspace)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(toSummary)
}

export function bootstrapLibraryChats(): LibraryChatBootstrap {
  const threads = readThreads()
  const activeIdRaw = store.get('activeId')
  const activeId = typeof activeIdRaw === 'string' ? activeIdRaw : null
  const workspace = currentWorkspace()
  const active = threads.find((t) => t.id === activeId && t.workspace === workspace) ?? null
  if (activeId && !active) store.set('activeId', null)
  return {
    activeId: active?.id ?? null,
    active: active ? toPublicThread(active) : null,
    threads: listSorted(threads)
  }
}

export function listLibraryChatThreads(): LibraryChatThreadSummary[] {
  return listSorted(readThreads())
}

export function getLibraryChatThread(id: string): LibraryChatThread | null {
  const trimmed = id?.trim()
  if (!trimmed) return null
  const found = readThreads().find((t) => t.id === trimmed)
  return found ? toPublicThread(found) : null
}

export function saveLibraryChatThread(
  input: LibraryChatThread
): { ok: true; thread: LibraryChatThread; threads: LibraryChatThreadSummary[] } | { ok: false } {
  const messages = Array.isArray(input.messages)
    ? input.messages
        .map(normalizeMessage)
        .filter((m): m is LibraryChatThreadMessage => Boolean(m))
    : []
  if (!input.id || messages.length === 0) return { ok: false }

  const now = Date.now()
  const existing = readThreads()
  const prev = existing.find((t) => t.id === input.id)
  // A reply can land after a switch: it stays with the folder it was asked in.
  const workspace = prev?.workspace ?? currentWorkspace()
  const keepAppleFM = Boolean(prev?.titleSource === 'appleFM' && cleanChatTitle(prev.title))
  const thread: StoredLibraryChatThread = {
    id: input.id,
    title: keepAppleFM && prev ? cleanChatTitle(prev.title) : titleFromMessages(messages),
    titleSource: keepAppleFM ? 'appleFM' : 'fallback',
    ...(keepAppleFM && prev?.titleDigest ? { titleDigest: prev.titleDigest } : {}),
    createdAt: prev?.createdAt ?? input.createdAt ?? now,
    updatedAt: lastChatActivity(messages, now),
    messages,
    workspace
  }

  const next = existing.filter((t) => t.id !== thread.id)
  next.push(thread)
  writeThreads(next)
  if (workspace === currentWorkspace()) store.set('activeId', thread.id)
  return { ok: true, thread: toPublicThread(thread), threads: listSorted(next) }
}

export function getLibraryChatTitleState(id: string): {
  messages: LibraryChatThreadMessage[]
  titleSource?: TitleSource
  titleDigest?: string
  currentDigest: string
} | null {
  const trimmed = id?.trim()
  if (!trimmed) return null
  const found = readThreads().find((t) => t.id === trimmed)
  if (!found) return null
  return {
    messages: found.messages,
    titleSource: found.titleSource,
    titleDigest: found.titleDigest,
    currentDigest: chatTitleDigest(found.messages)
  }
}

export function listLibraryChatIdsNeedingTitle(limit = 12): string[] {
  return [...readThreads()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((t) => {
      if (!isThreadReadyForTitle(t.messages)) return false
      if (t.titleSource !== 'appleFM') return true
      return t.titleDigest !== chatTitleDigest(t.messages)
    })
    .slice(0, limit)
    .map((t) => t.id)
}

export function updateLibraryChatTitle(
  id: string,
  rawTitle: string,
  digest: string
): { ok: true; threads: LibraryChatThreadSummary[] } | { ok: false } {
  const trimmed = id?.trim()
  const title = cleanChatTitle(rawTitle)
  if (!trimmed || !title) return { ok: false }
  const existing = readThreads()
  const idx = existing.findIndex((t) => t.id === trimmed)
  if (idx === -1) return { ok: false }
  const current = existing[idx]
  if (chatTitleDigest(current.messages) !== digest) return { ok: false }
  const next = [...existing]
  next[idx] = {
    ...current,
    title,
    titleSource: 'appleFM',
    titleDigest: digest
  }
  writeThreads(next)
  return { ok: true, threads: listSorted(next) }
}

export function openLibraryChatThread(
  id: string
): { ok: true; thread: LibraryChatThread; threads: LibraryChatThreadSummary[] } | { ok: false } {
  const thread = getLibraryChatThread(id)
  if (!thread) return { ok: false }
  store.set('activeId', thread.id)
  return { ok: true, thread, threads: listLibraryChatThreads() }
}

export function createLibraryChatThread(): {
  ok: true
  thread: LibraryChatThread
  threads: LibraryChatThreadSummary[]
} {
  // Empty draft — not written until the first message is saved.
  store.set('activeId', null)
  const now = Date.now()
  return {
    ok: true,
    thread: {
      id: randomUUID(),
      title: 'New chat',
      createdAt: now,
      updatedAt: now,
      messages: []
    },
    threads: listLibraryChatThreads()
  }
}

/** Drop a saved thread; clears active pointer when it was open. */
export function deleteLibraryChatThread(
  id: string
): { ok: true; threads: LibraryChatThreadSummary[]; activeId: string | null } | { ok: false } {
  const trimmed = id?.trim()
  if (!trimmed) return { ok: false }
  const existing = readThreads()
  if (!existing.some((t) => t.id === trimmed)) return { ok: false }
  const next = existing.filter((t) => t.id !== trimmed)
  writeThreads(next)
  const activeId = store.get('activeId')
  if (typeof activeId === 'string' && sameCI(activeId, trimmed)) {
    store.set('activeId', null)
  }
  return {
    ok: true,
    threads: listSorted(next),
    activeId: typeof store.get('activeId') === 'string' ? (store.get('activeId') as string) : null
  }
}
