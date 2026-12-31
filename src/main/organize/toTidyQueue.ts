/**
 * Background “To Tidy” queue — suggests names/projects for unorganized
 * captures so the Library can open a pre-filled review list.
 *
 * Background: one at a time with a short gap, continuously while pending
 * candidates remain. Empty (no usable suggestion) is retried after a
 * cooldown so transient AI failures don’t strand the queue. A slower
 * interval re-syncs the library for newly added captures.
 * Run-now (Tidy click): user-scheduled ids start immediately with no
 * concurrency cap (alongside the single background slot).
 */
import { BrowserWindow } from 'electron'
import fs from 'fs'
import type {
  CaptureRecord,
  OrganizeSuggestion,
  ToTidyDraft,
  ToTidySnapshot
} from '../../shared/types'
import { needsTidying } from '../../shared/needsTidying'
import { IPC } from '../../shared/ipc'
import { listCaptures, getCapture } from '../storage/history'
import { isStillArriving } from '../storage/arrivals'
import { getSettings } from '../storage/settings'
import { hasApiKey } from '../storage/secrets'
import { getHelperStatus } from '../helper/nativeHelper'
import { currentWorkspace, workspaceFile } from '../storage/workspaces'
import { suggestOrganize } from './organizeService'
import { isGenericCaptureLabel } from './shared'
import { remapTidyFeedback } from './tidyFeedback'

export type { ToTidyDraft, ToTidySnapshot }

interface PersistedQueue {
  version: 1
  drafts: ToTidyDraft[]
  dismissedIds: string[]
}

/** Idle re-sync — pick up new captures when the drain is quiet. */
const INTERVAL_MS = 90_000
const STARTUP_DELAY_MS = 12_000
/** Pause between background suggestions so the worker stays lightweight. */
const BACKGROUND_GAP_MS = 2_500
/** How soon to look again at a file that macOS is still writing. */
const ARRIVAL_RECHECK_MS = 1_000
/** A capture this new goes before older ones, recordings included. */
const JUST_ARRIVED_MS = 10 * 60 * 1000
/**
 * With an AI set up, a guess made without it (offline, provider busy) is not good
 * enough to review: try again this many times before settling for the guess.
 */
const MAX_GUESS_RETRIES = 3
/** Background never runs more than one suggestion at a time. */
const BACKGROUND_CONCURRENCY = 1
/**
 * Re-attempt empty drafts after this age. Transient provider/network
 * failures otherwise leave candidates visible with isWorking=false forever.
 */
const EMPTY_RETRY_MS = 5 * 60 * 1000
/**
 * Preview re-tidy keeps a ready suggestion on an already-filed capture so a
 * library reload doesn’t wipe it mid-review. After this age, drop it — manual
 * name/project tidy (and Accept) remove immediately via removeFromToTidy.
 */
const USER_REQUESTED_READY_TTL_MS = 30 * 60 * 1000

/**
 * Off: new captures wait in To Tidy, and Tidy only runs when the user asks (Ethan, 2026-12-31).
 * On: suggestions are made in the background as captures arrive.
 */
let tidiesByItself = false

export function setTidiesByItself(on: boolean): void {
  tidiesByItself = on
}

let timer: ReturnType<typeof setInterval> | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null
let backgroundDrainTimer: ReturnType<typeof setTimeout> | null = null
let backgroundInflight = 0
let runNowInflight = 0
/** Capture ids the user asked to process now (waiting + about to start). */
let runNowQueue: string[] = []
/** Bumped to ignore stale in-flight results after cancel. */
const runGenerations = new Map<string, number>()
/** How often the AI gave nothing for a capture since launch. */
const guessRetries = new Map<string, number>()
let drafts: ToTidyDraft[] = []
let dismissedIds = new Set<string>()
/** The folder `drafts` and `dismissedIds` belong to. */
let loadedWorkspace = ''

/** Saves always go back to the folder the queue was loaded for. */
function queuePath(): string {
  return workspaceFile('toTidyQueue.json', loadedWorkspace || undefined)
}

/** Swap in the queue of the folder now in use, leaving the previous one as saved. */
function followWorkspace(): boolean {
  const next = currentWorkspace()
  if (next === loadedWorkspace) return false
  if (loadedWorkspace) {
    save()
    // Results still on their way belong to the folder we are leaving.
    for (const d of drafts) if (d.phase === 'loading') bumpGeneration(d.captureId)
  }
  runNowQueue = []
  drafts = []
  dismissedIds = new Set()
  loadedWorkspace = next
  load()
  return true
}

function usable(s: OrganizeSuggestion | null | undefined): boolean {
  return Boolean(s?.suggestedName?.trim() || s?.suggestedProject?.trim() || s?.recommendDiscard)
}

function bumpGeneration(captureId: string): number {
  const next = (runGenerations.get(captureId) ?? 0) + 1
  runGenerations.set(captureId, next)
  return next
}

function generationOf(captureId: string): number {
  return runGenerations.get(captureId) ?? 0
}

function load(): void {
  try {
    const raw = fs.readFileSync(queuePath(), 'utf8')
    const parsed = JSON.parse(raw) as PersistedQueue
    if (parsed?.version !== 1 || !Array.isArray(parsed.drafts)) return
    drafts = parsed.drafts
      .filter((d) => d && typeof d.captureId === 'string')
      .map((d) => {
        // Already filtered when it was made (finalizeSuggestion), except that older
        // versions let names like "macOS Capture" through: ask for those again.
        const generic = isGenericCaptureLabel(d.suggestion?.suggestedName ?? '')
        const suggestion = usable(d.suggestion) && !generic ? d.suggestion : null
        const phase = generic
          ? 'pending'
          : d.phase === 'ready' || d.phase === 'empty' || d.phase === 'pending' ? d.phase : 'pending'
        return {
          captureId: d.captureId,
          phase: phase === 'ready' && !suggestion ? ('empty' as const) : phase,
          suggestion,
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
          userRequested: Boolean(d.userRequested)
        }
      })
    dismissedIds = new Set(
      (parsed.dismissedIds || []).filter((id): id is string => typeof id === 'string')
    )
  } catch {
    drafts = []
    dismissedIds = new Set()
  }
}

function save(): void {
  const payload: PersistedQueue = {
    version: 1,
    drafts: drafts.map((d) => ({
      ...d,
      // Don't persist in-flight loading across relaunches.
      phase: d.phase === 'loading' ? 'pending' : d.phase
    })),
    dismissedIds: Array.from(dismissedIds)
  }
  try {
    fs.writeFileSync(queuePath(), JSON.stringify(payload, null, 2), 'utf8')
  } catch (err) {
    console.warn('toTidyQueue save failed', err)
  }
}

function broadcast(): void {
  const snapshot = getToTidySnapshot()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.toTidyChanged, snapshot)
  }
}

async function aiConfigured(): Promise<boolean> {
  const settings = getSettings()
  // Use hasApiKey (file presence) — never decrypt here. safeStorage can block
  // the main thread on a Keychain prompt and freeze the library on open.
  if (settings.organizeProvider === 'gemini' && hasApiKey('gemini')) return true
  if (settings.organizeProvider === 'openAICompat' && hasApiKey('openAICompat')) return true
  if (hasApiKey('gemini') || hasApiKey('openAICompat')) return true
  if (settings.organizeProvider === 'appleFM') {
    const helper = await getHelperStatus()
    return Boolean(helper.appleFMAvailable)
  }
  // Heuristic-only still useful when window signatures exist — allow tick.
  return true
}

/** True when a name should come from an AI, so anything less is a stopgap. */
async function aiExpected(): Promise<boolean> {
  if (getSettings().organizeProvider !== 'appleFM') {
    if (hasApiKey('gemini') || hasApiKey('openAICompat')) return true
  }
  return Boolean((await getHelperStatus()).appleFMAvailable)
}

/** A background guess made while the AI was out of reach. Counts the attempt. */
async function shouldRetryGuess(draft: ToTidyDraft, suggestion: OrganizeSuggestion): Promise<boolean> {
  if (draft.userRequested || suggestion.provider !== 'heuristic') return false
  const tries = guessRetries.get(draft.captureId) ?? 0
  if (tries >= MAX_GUESS_RETRIES || !(await aiExpected())) return false
  guessRetries.set(draft.captureId, tries + 1)
  return true
}

function syncFromLibrary(): boolean {
  const switched = followWorkspace()
  const allCaptures = listCaptures().filter(
    (c) => c.kind === 'screenshot' || c.kind === 'recording'
  )
  const captures = allCaptures.filter((c) => needsTidying(c))
  const liveIds = new Set(captures.map((c) => c.id))
  const existingIds = new Set(allCaptures.map((c) => c.id))
  const runNow = new Set(runNowQueue)
  let changed = switched

  // Drop dismissals for captures that no longer exist / no longer need tidy.
  for (const id of Array.from(dismissedIds)) {
    if (!liveIds.has(id)) {
      dismissedIds.delete(id)
      changed = true
    }
  }

  const before = drafts.length
  const now = Date.now()
  // Background pending only tracks needs-tidying captures. After accept, an
  // organized capture must leave the queue — otherwise hydrate re-applies the
  // ready suggestion. Keep only in-flight / recent preview-Tidy drafts.
  // Manual name+project tidy calls removeFromToTidy directly (ipc handlers).
  drafts = drafts.filter((d) => {
    if (dismissedIds.has(d.captureId)) return false
    if (!existingIds.has(d.captureId)) return false
    if (liveIds.has(d.captureId)) return true
    if (runNow.has(d.captureId) || d.phase === 'loading') return true
    if (d.userRequested && d.phase === 'ready' && usable(d.suggestion)) {
      const updated = Date.parse(d.updatedAt)
      if (Number.isFinite(updated) && now - updated < USER_REQUESTED_READY_TTL_MS) return true
    }
    return false
  })
  if (drafts.length !== before) changed = true

  const runBefore = runNowQueue.length
  runNowQueue = runNowQueue.filter((id) => existingIds.has(id) && !dismissedIds.has(id))
  if (runNowQueue.length !== runBefore) changed = true

  const queued = new Set(drafts.map((d) => d.captureId))
  for (const capture of captures) {
    if (dismissedIds.has(capture.id) || queued.has(capture.id)) continue
    drafts.push({
      captureId: capture.id,
      phase: 'pending',
      suggestion: null,
      updatedAt: new Date().toISOString(),
      userRequested: false
    })
    changed = true
  }

  // Sort latest activity first (descending file mtime / createdAt) across all
  // captures so user-requested drafts on older files don't pin to index 0.
  const captureTime = new Map(allCaptures.map((c) => [c.id, Date.parse(c.createdAt) || 0]))
  drafts.sort((a, b) => (captureTime.get(b.captureId) ?? 0) - (captureTime.get(a.captureId) ?? 0))

  return changed
}

/**
 * Flip stale empty → pending for captures that still need tidying.
 * Ready drafts stay put (suggestion waiting for review). Preview-only
 * empties on already-organized captures are left alone.
 */
function requeueStaleEmpties(): boolean {
  if (!tidiesByItself) return false
  const now = Date.now()
  let changed = false
  for (const d of drafts) {
    if (d.phase !== 'empty') continue
    if (dismissedIds.has(d.captureId)) continue
    const capture = getCapture(d.captureId)
    if (!capture || !needsTidying(capture)) continue
    const updated = Date.parse(d.updatedAt)
    if (Number.isFinite(updated) && now - updated < EMPTY_RETRY_MS) continue
    d.phase = 'pending'
    d.suggestion = null
    d.updatedAt = new Date().toISOString()
    changed = true
  }
  return changed
}

function ensureDraft(captureId: string): ToTidyDraft | null {
  const existing = drafts.find((d) => d.captureId === captureId)
  if (existing) return existing
  const live = getCapture(captureId)
  if (!live || (live.kind !== 'screenshot' && live.kind !== 'recording')) return null
  const draft: ToTidyDraft = {
    captureId,
    phase: 'pending',
    suggestion: null,
    updatedAt: new Date().toISOString(),
    userRequested: false
  }
  drafts.push(draft)
  return draft
}

/** True when background still has pending work (not run-now / loading). */
function hasBackgroundPending(): boolean {
  const runNow = new Set(runNowQueue)
  return drafts.some(
    (d) => d.phase === 'pending' && !runNow.has(d.captureId) && !dismissedIds.has(d.captureId)
  )
}

/** Next idle draft for the background worker (skips run-now queue). */
function pickNextBackground(): ToTidyDraft | null {
  const runNow = new Set(runNowQueue)
  const pending = drafts.filter(
    (d) => d.phase === 'pending' && !runNow.has(d.captureId) && !dismissedIds.has(d.captureId)
  )
  if (pending.length === 0) return null

  // Newest first, as sorted by syncFromLibrary. Older recordings wait for the screenshots.
  const later: ToTidyDraft[] = []
  for (const draft of pending) {
    const capture = getCapture(draft.captureId)
    if (capture && isStillArriving(capture.path)) continue
    const age = Date.now() - Date.parse(capture?.createdAt ?? '')
    if (capture?.kind === 'screenshot' || age < JUST_ARRIVED_MS) return draft
    later.push(draft)
  }
  return later[0] ?? null
}

/** Keep draining pending drafts until every candidate has been attempted. */
function scheduleBackgroundDrain(delay = BACKGROUND_GAP_MS): void {
  if (!tidiesByItself) return
  if (backgroundDrainTimer || backgroundInflight >= BACKGROUND_CONCURRENCY) return
  if (!hasBackgroundPending()) return
  backgroundDrainTimer = setTimeout(() => {
    backgroundDrainTimer = null
    void pumpBackground()
  }, delay)
}

async function processDraft(
  draft: ToTidyDraft,
  opts?: { allowKeychainUnlock?: boolean }
): Promise<void> {
  const gen = bumpGeneration(draft.captureId)
  draft.phase = 'loading'
  draft.suggestion = null
  draft.updatedAt = new Date().toISOString()
  broadcast()

  const allowKeychainUnlock = opts?.allowKeychainUnlock === true
  let suggestion: OrganizeSuggestion | null = null
  try {
    // Batch drain never materializes iCloud originals — thumbs / heuristics only.
    // Background never unlocks Keychain (safeStorage can ANR the main thread).
    suggestion = await suggestOrganize(draft.captureId, {
      allowDownload: false,
      allowKeychainUnlock
    })
  } catch (err) {
    console.warn('toTidy suggest failed', err)
    suggestion = null
  }
  if (suggestion && (await shouldRetryGuess(draft, suggestion))) suggestion = null

  if (generationOf(draft.captureId) !== gen) return

  const stillQueued = drafts.find((d) => d.captureId === draft.captureId)
  if (!stillQueued) return

  const live = getCapture(draft.captureId)
  // Always surface run-now / in-flight results — preview Tidy may re-organize
  // captures that already have a project + custom name. Only drop if gone/dismissed.
  if (!live || dismissedIds.has(draft.captureId)) {
    drafts = drafts.filter((d) => d.captureId !== draft.captureId)
    save()
    broadcast()
    return
  }

  if (suggestion && usable(suggestion)) {
    stillQueued.phase = 'ready'
    stillQueued.suggestion = { ...suggestion, captureId: draft.captureId }
  } else {
    stillQueued.phase = 'empty'
    stillQueued.suggestion = null
  }
  stillQueued.updatedAt = new Date().toISOString()
  save()
  broadcast()
}

async function pumpRunNow(): Promise<void> {
  if (!(await aiConfigured())) return

  // User-scheduled Tidy always starts immediately — no concurrency cap.
  // (Background stays single-flight via BACKGROUND_CONCURRENCY.)
  while (runNowQueue.length > 0) {
    const captureId = runNowQueue.shift() as string
    const draft = drafts.find((d) => d.captureId === captureId)
    if (!draft || draft.phase === 'loading') continue
    if (draft.phase === 'ready' && usable(draft.suggestion)) continue

    runNowInflight += 1
    // Never sync-decrypt on Tidy — safeStorage/Keychain can ANR the app.
    // Cloud AI runs when the key is already warm (loaded at launch, or set in Settings).
    void processDraft(draft, { allowKeychainUnlock: false })
      .catch((err) => console.warn('toTidy run-now failed', err))
      .finally(() => {
        runNowInflight = Math.max(0, runNowInflight - 1)
        void pumpRunNow()
      })
  }
}

async function pumpBackground(): Promise<void> {
  if (!tidiesByItself) return
  if (!(await aiConfigured())) return
  if (backgroundInflight >= BACKGROUND_CONCURRENCY) return

  const draft = pickNextBackground()
  if (!draft) {
    // Anything still pending is a file that is not fully written yet.
    scheduleBackgroundDrain(ARRIVAL_RECHECK_MS)
    broadcast()
    return
  }

  backgroundInflight += 1
  broadcast()
  try {
    await processDraft(draft, { allowKeychainUnlock: false })
  } catch (err) {
    console.warn('toTidy background failed', err)
  } finally {
    backgroundInflight = Math.max(0, backgroundInflight - 1)
    broadcast()
    // Continue immediately (after a short gap) while pending remain.
    scheduleBackgroundDrain()
  }
}

async function tick(): Promise<void> {
  const synced = syncFromLibrary()
  const requeued = requeueStaleEmpties()
  if (synced || requeued) {
    save()
    broadcast()
  }

  if (!(await aiConfigured())) return

  // Keep draining any user-scheduled work.
  void pumpRunNow()
  // Resume / start background drain for anything still pending.
  void pumpBackground()
}

export function getToTidySnapshot(): ToTidySnapshot {
  const candidateCount = drafts.filter((d) => !dismissedIds.has(d.captureId)).length
  const readyCount = drafts.filter((d) => d.phase === 'ready' && usable(d.suggestion)).length
  return {
    drafts: drafts.map((d) => ({ ...d, suggestion: d.suggestion ? { ...d.suggestion } : null })),
    candidateCount,
    readyCount,
    isWorking:
      backgroundInflight > 0 ||
      runNowInflight > 0 ||
      runNowQueue.length > 0 ||
      backgroundDrainTimer != null
  }
}

/** What Tidy proposed for a capture, if it is waiting for review. */
export function readySuggestionFor(captureId: string): OrganizeSuggestion | null {
  const draft = drafts.find((d) => d.captureId === captureId)
  return draft?.phase === 'ready' ? draft.suggestion : null
}

/**
 * Schedule captures to tidy immediately. User clicks start right away
 * (no concurrency cap) and do not wait for the slow background interval.
 */
export function runNowToTidy(captureIds: string[]): ToTidySnapshot {
  syncFromLibrary()
  let changed = false

  for (const captureId of captureIds) {
    if (!captureId) continue
    dismissedIds.delete(captureId)
    const draft = ensureDraft(captureId)
    if (!draft) continue

    if (!draft.userRequested) {
      draft.userRequested = true
      changed = true
    }

    if (draft.phase === 'loading') {
      // Already running — leave it; still counts as scheduled.
      continue
    }

    // Explicit retry: clear a prior empty/ready so run-now regenerates.
    if (draft.phase === 'ready' || draft.phase === 'empty') {
      draft.phase = 'pending'
      draft.suggestion = null
      draft.updatedAt = new Date().toISOString()
      changed = true
    }

    if (!runNowQueue.includes(captureId)) {
      runNowQueue.push(captureId)
      changed = true
    }
  }

  if (changed) {
    save()
    broadcast()
  }
  void pumpRunNow()
  return getToTidySnapshot()
}

/** Cancel user-scheduled / in-flight run-now work for the given ids. */
export function cancelToTidyRuns(captureIds: string[]): ToTidySnapshot {
  const want = new Set(captureIds.filter(Boolean))
  if (want.size === 0) return getToTidySnapshot()

  runNowQueue = runNowQueue.filter((id) => !want.has(id))

  for (const captureId of Array.from(want)) {
    bumpGeneration(captureId)
    const draft = drafts.find((d) => d.captureId === captureId)
    if (draft && draft.phase === 'loading') {
      draft.phase = 'pending'
      draft.suggestion = null
      draft.updatedAt = new Date().toISOString()
    }
  }

  save()
  const snap = getToTidySnapshot()
  broadcast()
  return snap
}

export function dismissToTidy(captureId: string): ToTidySnapshot {
  dismissedIds.add(captureId)
  bumpGeneration(captureId)
  runNowQueue = runNowQueue.filter((id) => id !== captureId)
  drafts = drafts.filter((d) => d.captureId !== captureId)
  save()
  const snap = getToTidySnapshot()
  broadcast()
  // Keep filling the queue after a dismiss.
  void tick()
  return snap
}

/** A capture taken out of its project is asking to be tidied again. */
export function undismissToTidy(captureId: string): void {
  if (dismissedIds.delete(captureId)) save()
}

/** Drop a capture from the queue after accept / tidy / delete (not a dismiss). */
export function removeFromToTidy(captureId: string): void {
  if (!captureId) return
  bumpGeneration(captureId)
  const runBefore = runNowQueue.length
  runNowQueue = runNowQueue.filter((id) => id !== captureId)
  const before = drafts.length
  drafts = drafts.filter((d) => d.captureId !== captureId)
  const hadDismiss = dismissedIds.delete(captureId)
  if (drafts.length !== before || runNowQueue.length !== runBefore || hadDismiss) {
    save()
    broadcast()
  }
}

/** Remap queue ids when a capture path-hash id changes (rename/move). */
export function remapToTidyId(fromId: string, toId: string): void {
  if (fromId === toId) return
  remapTidyFeedback(fromId, toId)
  // At launch the queue may not have been read yet.
  let changed = followWorkspace()
  for (const d of drafts) {
    if (d.captureId === fromId) {
      d.captureId = toId
      if (d.suggestion) d.suggestion = { ...d.suggestion, captureId: toId }
      changed = true
    }
  }
  runNowQueue = runNowQueue.map((id) => (id === fromId ? toId : id))
  const gen = runGenerations.get(fromId)
  if (gen !== undefined) {
    runGenerations.delete(fromId)
    runGenerations.set(toId, gen)
  }
  if (dismissedIds.delete(fromId)) {
    dismissedIds.add(toId)
    changed = true
  }
  if (changed) {
    save()
    broadcast()
  }
}

export function startToTidyQueue(): void {
  syncFromLibrary()
  save()

  if (backgroundDrainTimer) {
    clearTimeout(backgroundDrainTimer)
    backgroundDrainTimer = null
  }
  if (startupTimer) clearTimeout(startupTimer)
  startupTimer = setTimeout(() => {
    void tick()
  }, STARTUP_DELAY_MS)

  if (timer) clearInterval(timer)
  timer = setInterval(() => {
    void tick()
  }, INTERVAL_MS)
}

/** Nudge the worker after new captures or settings changes. */
export function nudgeToTidyQueue(): void {
  void tick()
}
