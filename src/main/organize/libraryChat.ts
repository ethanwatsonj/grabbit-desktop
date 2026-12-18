/**
 * Library chat — first use case: suggest project merges from folder corpus.
 * Gemini or Apple FM text; preview capture ids attached after validation.
 */
import { BrowserWindow } from 'electron'
import { randomUUID } from 'crypto'
import path from 'path'
import { IPC } from '../../shared/ipc'
import type {
  LibraryChatAskResult,
  LibraryChatMessage,
  LibraryChatThreadMessage,
  LibraryChatThreadSummary,
  MergeProjectSuggestion,
  OrganizeProvider,
  OrganizingStyleProvider
} from '../../shared/types'
import { getHelperStatus, helperAppleFMDescribe, helperAppleFMTitle } from '../helper/nativeHelper'
import {
  cleanChatTitle,
  getLibraryChatTitleState,
  isThreadReadyForTitle,
  listLibraryChatIdsNeedingTitle,
  updateLibraryChatTitle
} from '../storage/libraryChatStore'
import { getSettings } from '../storage/settings'
import { hasApiKey } from '../storage/secrets'
import { listFilesInDestination, listProjectFolders } from '../storage/libraryBrowser'
import { resolveDestination } from '../storage/destination'
import { geminiGenerateJson } from './gemini'

const PREVIEW_CAP = 4
const SAMPLE_NAMES_PER_PROJECT = 6
const MAX_SUGGESTIONS = 5

function sameCI(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0
}

function findProject(name: string, projects: string[]): string | null {
  const hit = projects.find((p) => sameCI(p, name))
  return hit ?? null
}

function buildCorpusPrompt(
  history: LibraryChatMessage[],
  userMessage: string
): { prompt: string } | { error: string } {
  const root = resolveDestination()
  const projects = listProjectFolders()
  const files = listFilesInDestination('all')

  if (projects.length < 2) {
    return {
      error: 'Need at least two project folders before merge suggestions make sense.'
    }
  }

  const byProject = new Map<string, typeof files>()
  for (const file of files) {
    const tag = file.projectTag?.trim()
    if (!tag) continue
    const key = findProject(tag, projects) ?? tag
    const list = byProject.get(key) ?? []
    list.push(file)
    byProject.set(key, list)
  }

  const folderBlocks = projects.map((name) => {
    const items = byProject.get(name) ?? []
    const samples = items
      .slice(0, SAMPLE_NAMES_PER_PROJECT)
      .map((f) => f.displayName || path.basename(f.path))
    return `- ${name} (${items.length} captures)${samples.length ? `: ${samples.join('; ')}` : ''}`
  })

  const prior =
    history.length === 0
      ? '(none)'
      : history
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n')

  const prompt = `You help a macOS user organize screenshot/recording project folders.

Task: answer the user's question about their library. When they ask about merges (or follow up to tweak merges), suggest consolidating near-duplicate or overlapping project folders.

Rules:
- Only suggest merges between EXISTING project folders listed below (from / into). Do not invent those two names.
- Prefer obvious duplicates (case/spacing/typos), thin splinter folders that belong with a larger sibling, or clearly same product/workspace under two names.
- Do not suggest merging unrelated projects. If nothing is a good merge, say so and return an empty suggestions array.
- from / into = the two existing folders to combine.
- name = resulting project name after merge: prefer the clearer of the two, OR a short name that represents both. If inventing a combined name, keep it concise and do not reuse any other existing folder name.
- Keep reply to 1–3 short sentences. reason is one short sentence per suggestion.
- Return JSON only: { "reply": string, "suggestions": [ { "from": string, "into": string, "name": string, "reason": string } ] }
- At most ${MAX_SUGGESTIONS} suggestions.

Destination root: ${root}
Project folders:
${folderBlocks.join('\n')}

Prior messages:
${prior}

User: ${userMessage.trim()}`

  return { prompt }
}

function resolveResultName(
  raw: string,
  from: string,
  into: string,
  projects: string[]
): string {
  const cleaned = raw.replace(/[\\/:]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!cleaned) return into
  if (sameCI(cleaned, from)) return from
  if (sameCI(cleaned, into)) return into
  const collision = projects.find(
    (p) => sameCI(p, cleaned) && !sameCI(p, from) && !sameCI(p, into)
  )
  if (collision) return into
  return cleaned
}

function parseChatJson(raw: Record<string, unknown> | null): {
  reply: string
  rawSuggestions: Array<{ from: string; into: string; name: string; reason: string }>
} | null {
  if (!raw) return null
  const reply = typeof raw.reply === 'string' ? raw.reply.trim() : ''
  const list = Array.isArray(raw.suggestions) ? raw.suggestions : []
  const rawSuggestions: Array<{ from: string; into: string; name: string; reason: string }> = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const from = typeof row.from === 'string' ? row.from.trim() : ''
    const into = typeof row.into === 'string' ? row.into.trim() : ''
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
    if (!from || !into) continue
    rawSuggestions.push({
      from,
      into,
      name: name || into,
      reason: reason || 'These look like the same project.'
    })
  }
  if (!reply && rawSuggestions.length === 0) return null
  return {
    reply: reply || (rawSuggestions.length ? 'Here are projects you could merge.' : 'Nothing obvious to merge.'),
    rawSuggestions
  }
}

function attachPreviews(
  rawSuggestions: Array<{ from: string; into: string; name: string; reason: string }>,
  projects: string[]
): MergeProjectSuggestion[] {
  const files = listFilesInDestination('all')
  const byProject = new Map<string, string[]>()
  for (const file of files) {
    const tag = file.projectTag?.trim()
    if (!tag) continue
    const key = findProject(tag, projects)
    if (!key) continue
    const ids = byProject.get(key) ?? []
    if (ids.length < PREVIEW_CAP) ids.push(file.id)
    byProject.set(key, ids)
  }

  const out: MergeProjectSuggestion[] = []
  const seen = new Set<string>()

  for (const s of rawSuggestions) {
    const from = findProject(s.from, projects)
    const into = findProject(s.into, projects)
    if (!from || !into) continue
    if (sameCI(from, into)) continue
    const key = `${from.toLowerCase()}→${into.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: randomUUID(),
      from,
      into,
      name: resolveResultName(s.name, from, into, projects),
      reason: s.reason,
      previewFromIds: byProject.get(from) ?? [],
      previewIntoIds: byProject.get(into) ?? []
    })
    if (out.length >= MAX_SUGGESTIONS) break
  }
  return out
}

type ProviderJson =
  | { ok: true; json: Record<string, unknown> }
  | { ok: false; error: string }

async function fromAppleFM(prompt: string): Promise<ProviderJson> {
  const helper = await getHelperStatus()
  if (!helper.appleFMAvailable) return { ok: false, error: 'Apple FM unavailable' }
  const text = await helperAppleFMDescribe(prompt)
  if (!text?.trim()) return { ok: false, error: 'Apple FM returned empty' }
  try {
    return { ok: true, json: JSON.parse(text.trim()) as Record<string, unknown> }
  } catch {
    const match = text.match(/\{[\s\S]*\}/)
    if (match) {
      try {
        return { ok: true, json: JSON.parse(match[0]) as Record<string, unknown> }
      } catch {
        /* fall through */
      }
    }
    return { ok: false, error: 'Apple FM returned unparseable JSON' }
  }
}

async function fromGemini(prompt: string): Promise<ProviderJson> {
  if (!hasApiKey('gemini')) return { ok: false, error: 'Gemini API key missing' }
  const result = await geminiGenerateJson(prompt)
  if (result.ok) return { ok: true, json: result.json }
  return { ok: false, error: result.error }
}

export async function askLibraryChat(
  message: string,
  history: LibraryChatMessage[] = [],
  preferredProvider?: OrganizingStyleProvider | null
): Promise<LibraryChatAskResult> {
  const trimmed = message?.trim() ?? ''
  if (!trimmed) return { ok: false, error: 'Message is empty.' }

  const built = buildCorpusPrompt(Array.isArray(history) ? history : [], trimmed)
  if ('error' in built) return { ok: false, error: built.error }

  const settings = getSettings()
  const preferred: OrganizingStyleProvider | OrganizeProvider =
    preferredProvider === 'appleFM' || preferredProvider === 'gemini'
      ? preferredProvider
      : settings.organizeProvider
  const helper = await getHelperStatus()
  const geminiReady = hasApiKey('gemini')
  const appleReady = helper.appleFMAvailable

  if (!geminiReady && !appleReady) {
    return {
      ok: false,
      error: 'Connect Gemini or enable Apple FM before using library chat.'
    }
  }

  type Attempt = {
    provider: OrganizingStyleProvider
    run: () => Promise<ProviderJson>
  }
  const attempts: Attempt[] = []

  if (preferred === 'appleFM' && appleReady) {
    attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
    if (geminiReady) attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
  } else if (preferred === 'gemini' && geminiReady) {
    attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
    if (appleReady) attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
  } else {
    if (geminiReady) attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
    if (appleReady) attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
  }

  const errors: string[] = []
  for (const attempt of attempts) {
    try {
      const raw = await attempt.run()
      if (!raw.ok) {
        errors.push(`${attempt.provider}: ${raw.error}`)
        continue
      }
      const parsed = parseChatJson(raw.json)
      if (!parsed) {
        errors.push(`${attempt.provider}: unparseable response`)
        continue
      }
      const projects = listProjectFolders()
      const suggestions = attachPreviews(parsed.rawSuggestions, projects)
      return {
        ok: true,
        reply: parsed.reply,
        suggestions,
        provider: attempt.provider
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      errors.push(`${attempt.provider}: ${detail}`)
      console.warn(`libraryChat ${attempt.provider} failed`, err)
    }
  }

  return {
    ok: false,
    error: errors.length
      ? `Could not answer — ${errors.join('; ')}.`
      : 'Could not answer library chat.'
  }
}

function buildChatTitlePrompt(messages: LibraryChatThreadMessage[]): string {
  const lines: string[] = []
  for (const m of messages.slice(-6)) {
    const role = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : 'System'
    const text = m.content.trim().replace(/\s+/g, ' ').slice(0, 260)
    if (text) lines.push(`${role}: ${text}`)
    if (m.suggestions && m.suggestions.length > 0) {
      const pending = m.suggestions.filter((s) => s.status === 'pending')
      const accepted = m.suggestions.filter((s) => s.status === 'accepted')
      if (pending.length > 0) {
        const unique = new Set<string>()
        for (const s of pending) {
          unique.add(s.from)
          unique.add(s.into)
        }
        const pairs = pending
          .slice(0, 5)
          .map((s) => `${s.from} and ${s.into}`)
          .join('; ')
        const extra = pending.length > 5 ? ` (+${pending.length - 5} more)` : ''
        lines.push(
          `Pending suggestions (NOT merged yet — ${unique.size} projects): ${pairs}${extra}`
        )
      }
      if (accepted.length > 0) {
        const done = accepted
          .slice(0, 4)
          .map((s) => `${s.from} into ${s.name || s.into}`)
          .join('; ')
        lines.push(`Completed merges (${accepted.length}): ${done}`)
      }
    }
  }
  return [
    'Write one very short sidebar label (3–6 words, max 42 characters) summarizing this chat.',
    'Focus on the concrete outcome or specific project folders, not just the user prompt.',
    'Examples:',
    '- Suggesting 6 projects to merge',
    '- Suggesting Art and Artwork to merge',
    '- Merged Grabbit Mobile into Grabbit',
    '- No projects to merge',
    'No trailing period, no quotes, no bullets.',
    '',
    lines.join('\n')
  ].join('\n')
}

/** Always uses on-device Apple FM to summarize a chat into a short sidebar label. */
export async function summarizeLibraryChatTitle(
  messages: LibraryChatThreadMessage[]
): Promise<string | null> {
  if (!isThreadReadyForTitle(messages)) return null
  const raw = await helperAppleFMTitle(buildChatTitlePrompt(messages))
  if (!raw) return null
  return cleanChatTitle(raw) || null
}

function broadcastChatThreads(threads: LibraryChatThreadSummary[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.libraryChatChanged, threads)
  }
}

const titleQueue: string[] = []
const titleQueuedSet = new Set<string>()
const attemptedTitleDigests = new Map<string, string>()
let drainingTitleQueue = false

async function drainTitleQueue(): Promise<void> {
  if (drainingTitleQueue) return
  drainingTitleQueue = true
  try {
    const helper = await getHelperStatus()
    if (!helper.appleFMAvailable) {
      titleQueue.length = 0
      titleQueuedSet.clear()
      return
    }
    while (titleQueue.length > 0) {
      const id = titleQueue.shift()!
      titleQueuedSet.delete(id)
      const state = getLibraryChatTitleState(id)
      if (!state) continue
      if (!isThreadReadyForTitle(state.messages)) continue
      if (state.titleSource === 'appleFM' && state.titleDigest === state.currentDigest) continue
      if (attemptedTitleDigests.get(id) === state.currentDigest) continue
      attemptedTitleDigests.set(id, state.currentDigest)
      try {
        const title = await summarizeLibraryChatTitle(state.messages)
        if (!title) continue
        const updated = updateLibraryChatTitle(id, title, state.currentDigest)
        if (updated.ok) broadcastChatThreads(updated.threads)
      } catch (err) {
        console.warn('libraryChat title generation failed', err)
      }
    }
  } finally {
    drainingTitleQueue = false
    if (titleQueue.length > 0) void drainTitleQueue()
  }
}

export function scheduleLibraryChatTitle(id: string): void {
  const trimmed = id?.trim()
  if (!trimmed) return
  const state = getLibraryChatTitleState(trimmed)
  if (!state || !isThreadReadyForTitle(state.messages)) return
  if (state.titleSource === 'appleFM' && state.titleDigest === state.currentDigest) return
  if (attemptedTitleDigests.get(trimmed) === state.currentDigest) return
  if (titleQueuedSet.has(trimmed)) return
  titleQueuedSet.add(trimmed)
  titleQueue.push(trimmed)
  void drainTitleQueue()
}

export function backfillLibraryChatTitles(): void {
  for (const id of listLibraryChatIdsNeedingTitle()) {
    scheduleLibraryChatTitle(id)
  }
}
