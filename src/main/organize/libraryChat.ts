/**
 * Library chat — suggests project merges, better file names, moves and files to trash.
 * Gemini or Apple FM text; preview capture ids attached after validation.
 */
import { BrowserWindow, nativeImage } from 'electron'
import { randomUUID } from 'crypto'
import { IPC } from '../../shared/ipc'
import type {
  CaptureRecord,
  LibraryChatAskResult,
  LibraryChatMessage,
  LibraryChatThreadMessage,
  LibraryChatThreadSummary,
  MergeProjectSuggestion,
  OrganizeProvider,
  OrganizingStyleProvider
} from '../../shared/types'
import { textProvidersToTry } from '../../shared/textProviders'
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
import { listCaptures } from '../storage/history'
import { ensureLocalFile } from '../storage/cloudFile'
import { ensureVideoCoverImage, isVideoFilePath } from '../storage/videoCover'
import { geminiGenerateJson, type GeminiImage } from './gemini'
import { MAX_FILE_ACTIONS, parseMoves, parseTrash } from './chatFileActions'
import {
  buildRenamePrompt,
  listFilesForChat,
  MAX_RENAMES,
  parseRenames,
  pickRenameTargets,
  type FileRefs
} from './chatRenames'

const PREVIEW_CAP = 4
const RENAME_IMAGE_PX = 1024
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
): { prompt: string; refs: FileRefs; prior: string } | { error: string } {
  const root = resolveDestination()
  const projects = listProjectFolders()
  const files = listCaptures()
  if (files.length === 0 && projects.length === 0) {
    return { error: 'Your library is empty, so there is nothing to look at yet.' }
  }
  const { text: library, refs } = listFilesForChat(files, projects)

  const prior =
    history.length === 0
      ? '(none)'
      : history
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n')

  const prompt = `You help a macOS user organize screenshot/recording project folders.

Task: answer what the user actually asked about their library. You can suggest four things:
- Better file names, when they ask to rename files or improve names.
- Moving files to another project folder, when they ask to move, sort or file things, or ask what is in the wrong place.
- Moving files to the Trash, when they ask to delete, remove or clear out files, or ask what they no longer need.
- Folder merges, when they ask about merging or tidying folders.
Otherwise just answer from the list below. Only suggest the kinds the user asked about. A general request to clean up the library can use several kinds. If you cannot do what they asked, say so plainly. The user accepts or dismisses each suggestion, so never say that anything was already moved, trashed, renamed or merged.

File name rules:
- Put the refs of the files they mean in renameFiles, such as ["f3", "f4"]. Do not write the new names: a second step looks at each image and suggests them.
- "My files in X" usually means the files in folder X.
- If they want names but it is unclear which files they mean, leave renameFiles empty and ask in reply.
- Otherwise renameFiles is an empty array.

Move rules:
- Put them in moveFiles. file is a ref from the list. to is an EXISTING folder below that the file is not already in. If they name a folder that does not exist, say so in reply and leave it out.
- When they say exactly which files go where, do that. Otherwise only suggest moves where the file name clearly fits the other folder better.

Trash rules:
- Put them in trashFiles. file is a ref from the list.
- When they say exactly which files to trash, suggest those. Otherwise be careful: only suggest files whose names clearly show a duplicate, a test or an accident. You only see names, so if nothing is clear, say that and return an empty array.
- Never put one file in both moveFiles and trashFiles.
- At most ${MAX_FILE_ACTIONS} moveFiles and ${MAX_FILE_ACTIONS} trashFiles. If more would fit, say so in reply. reason is one short sentence for each.

Merge rules:
- Only suggest merges between EXISTING project folders listed below (from / into). Do not invent those two names.
- Prefer obvious duplicates (case/spacing/typos), thin splinter folders that belong with a larger sibling, or clearly same product/workspace under two names.
- Do not suggest merging unrelated projects. If nothing is a good merge, say so and return an empty suggestions array.
- from / into = the two existing folders to combine.
- name = resulting project name after merge: prefer the clearer of the two, OR a short name that represents both. If inventing a combined name, keep it concise and do not reuse any other existing folder name.
- Keep reply to 1–3 short sentences. reason is one short sentence per suggestion.
- Return JSON only: { "reply": string, "renameFiles": [string], "moveFiles": [ { "file": string, "to": string, "reason": string } ], "trashFiles": [ { "file": string, "reason": string } ], "suggestions": [ { "from": string, "into": string, "name": string, "reason": string } ] }
- At most ${MAX_SUGGESTIONS} suggestions.

Destination root: ${root}
Project folders and files:
${library}

Prior messages:
${prior}

User: ${userMessage.trim()}`

  return { prompt, refs, prior }
}

async function imageForModel(file: CaptureRecord, label: string): Promise<GeminiImage | null> {
  if (file.kind === 'audio') return null
  try {
    await ensureLocalFile(file.path, { reason: 'organize' })
    const image = isVideoFilePath(file.path)
      ? await ensureVideoCoverImage(file.path)
      : await nativeImage.createThumbnailFromPath(file.path, {
          width: RENAME_IMAGE_PX,
          height: RENAME_IMAGE_PX
        })
    if (!image || image.isEmpty()) return null
    return { label, mimeType: 'image/jpeg', base64: image.toJPEG(80).toString('base64') }
  } catch (err) {
    console.warn('libraryChat could not read image', file.path, err)
    return null
  }
}

/** Second step of a rename request: look at the chosen files and name them. */
async function suggestRenames(
  picked: Array<[string, CaptureRecord]>,
  userMessage: string,
  prior: string
): Promise<LibraryChatAskResult> {
  const targets = picked.slice(0, MAX_RENAMES)
  const images = (
    await Promise.all(targets.map(([ref, file]) => imageForModel(file, `[${ref}]`)))
  ).filter((img): img is GeminiImage => Boolean(img))
  if (images.length === 0) {
    return { ok: false, error: 'Could not open those files to suggest names. They may still be in iCloud.' }
  }
  const seen = new Set(images.map((img) => img.label))
  const readable = targets.filter(([ref]) => seen.has(`[${ref}]`))
  const result = await geminiGenerateJson(buildRenamePrompt(readable, userMessage, prior), images)
  if (!result.ok) return { ok: false, error: `Could not suggest names — ${result.error}.` }

  const renames = parseRenames(result.json.renames, readable, listCaptures())
  const said = typeof result.json.reply === 'string' ? result.json.reply.trim() : ''
  const notes = [
    renames.length
      ? said || 'Here are some clearer names.'
      : 'I looked at those files and have no better names to suggest.'
  ]
  if (picked.length > targets.length) {
    notes.push(`I can do ${MAX_RENAMES} files at a time, so ${picked.length - targets.length} are left.`)
  }
  if (readable.length < targets.length) {
    notes.push(`I could not open ${targets.length - readable.length} of them.`)
  }
  return { ok: true, reply: notes.join(' '), suggestions: [], renames, provider: 'gemini' }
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

function parseChatJson(
  raw: Record<string, unknown> | null,
  hasFileSuggestions: boolean
): {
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
  if (!reply && rawSuggestions.length === 0 && !hasFileSuggestions) return null
  return {
    reply:
      reply ||
      (rawSuggestions.length ? 'Here are projects you could merge.' : 'Here is what I would change.'),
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
  const runs: Record<OrganizingStyleProvider, Attempt['run']> = {
    appleFM: () => fromAppleFM(built.prompt),
    gemini: () => fromGemini(built.prompt)
  }
  const attempts: Attempt[] = textProvidersToTry(preferred, {
    gemini: geminiReady,
    appleFM: appleReady
  }).map((provider) => ({ provider, run: runs[provider] }))

  if (preferred === 'appleFM' && attempts.length === 0) {
    return {
      ok: false,
      error:
        'Apple FM is not available right now, and nothing was sent to Gemini. Pick Gemini in the model menu to use it instead.'
    }
  }

  const errors: string[] = []
  for (const attempt of attempts) {
    try {
      const raw = await attempt.run()
      if (!raw.ok) {
        errors.push(`${attempt.provider}: ${raw.error}`)
        continue
      }
      const projects = listProjectFolders()
      const allTrashes = parseTrash(raw.json.trashFiles, built.refs)
      const trashedIds = new Set(allTrashes.map((t) => t.captureId))
      const trashes = allTrashes.slice(0, MAX_FILE_ACTIONS)
      const moves = parseMoves(raw.json.moveFiles, built.refs, projects, trashedIds).slice(
        0,
        MAX_FILE_ACTIONS
      )
      const picked = pickRenameTargets(raw.json.renameFiles, built.refs).filter(
        ([, file]) => !trashedIds.has(file.id)
      )
      const parsed = parseChatJson(
        raw.json,
        trashes.length > 0 || moves.length > 0 || picked.length > 0
      )
      if (!parsed) {
        errors.push(`${attempt.provider}: unparseable response`)
        continue
      }
      const suggestions = attachPreviews(parsed.rawSuggestions, projects)
      const answer = {
        ok: true as const,
        reply: parsed.reply,
        suggestions,
        moves,
        trashes,
        provider: attempt.provider
      }
      if (picked.length === 0) return answer

      const hasOthers = suggestions.length + moves.length + trashes.length > 0
      // Naming sends the images themselves, so never do it when Apple FM was chosen.
      const named: LibraryChatAskResult =
        preferred === 'appleFM' || !geminiReady
          ? {
              ok: false,
              error:
                'Name suggestions in chat need Gemini, because it looks at each image. Pick Gemini in the model menu and ask again.'
            }
          : await suggestRenames(picked, trimmed, built.prior)
      if (!hasOthers) return named
      // Keep the other suggestions even when naming failed.
      return named.ok
        ? { ...answer, reply: `${parsed.reply} ${named.reply}`, renames: named.renames }
        : { ...answer, reply: `${parsed.reply} ${named.error}` }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      errors.push(`${attempt.provider}: ${detail}`)
      console.warn(`libraryChat ${attempt.provider} failed`, err)
    }
  }

  if (preferred === 'appleFM' && geminiReady) {
    return {
      ok: false,
      error:
        'Apple FM could not answer that, and nothing was sent to Gemini. Try again, or pick Gemini in the model menu.'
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
    if (m.renames && m.renames.length > 0) {
      const done = m.renames.filter((r) => r.status === 'accepted').length
      lines.push(`Suggested new names for ${m.renames.length} files (${done} renamed so far)`)
    }
    if (m.moves && m.moves.length > 0) {
      const done = m.moves.filter((r) => r.status === 'accepted').length
      const targets = Array.from(new Set(m.moves.map((r) => r.to))).slice(0, 3).join(', ')
      lines.push(`Suggested moving ${m.moves.length} files to ${targets} (${done} moved so far)`)
    }
    if (m.trashes && m.trashes.length > 0) {
      const done = m.trashes.filter((r) => r.status === 'accepted').length
      lines.push(`Suggested trashing ${m.trashes.length} files (${done} trashed so far)`)
    }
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
    '- Better names for 3 Arc files',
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
