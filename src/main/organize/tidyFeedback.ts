/** Remembers what the user kept or changed after a Tidy suggestion. */
import fs from 'fs'
import type { CaptureRecord, OrganizeSuggestion } from '../../shared/types'
import { workspaceFile } from '../storage/workspaces'
import {
  hostOf,
  learnFrom,
  upsertFeedback,
  type LearnedContext,
  type TidyFeedbackEntry
} from './tidyLearning'

let cache: { file: string; entries: TidyFeedbackEntry[] } | null = null

const filePath = (): string => workspaceFile('tidyFeedback.json')

function load(): TidyFeedbackEntry[] {
  const file = filePath()
  if (cache?.file === file) return cache.entries
  let entries: TidyFeedbackEntry[] = []
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      version?: number
      entries?: TidyFeedbackEntry[]
    }
    if (parsed?.version === 1 && Array.isArray(parsed.entries)) {
      entries = parsed.entries.filter((e) => e && typeof e.captureId === 'string')
    }
  } catch {
    /* nothing learned yet */
  }
  cache = { file, entries }
  return entries
}

function store(entries: TidyFeedbackEntry[]): void {
  const file = filePath()
  cache = { file, entries }
  try {
    fs.writeFileSync(file, JSON.stringify({ version: 1, entries }, null, 2), 'utf8')
  } catch (err) {
    console.warn('tidyFeedback save failed', err)
  }
}

/**
 * Record the outcome of a suggestion. `original` is what Tidy proposed;
 * `record` is the capture after the user accepted or changed it.
 */
export function recordTidyOutcome(
  original: OrganizeSuggestion | null | undefined,
  record: Pick<CaptureRecord, 'projectTag' | 'displayName' | 'windowSignature'>,
  captureId: string,
  previousId = captureId
): void {
  const entries = load()
  const earlier = entries.find((e) => e.captureId === previousId || e.captureId === captureId)
  // Only learn from captures Tidy made a suggestion for.
  if (!original && !earlier) return
  const entry: TidyFeedbackEntry = {
    captureId,
    at: new Date().toISOString(),
    suggestedName: original?.suggestedName ?? earlier?.suggestedName,
    suggestedProject: original?.suggestedProject ?? earlier?.suggestedProject,
    finalName: record.displayName || undefined,
    finalProject: record.projectTag || undefined,
    appName: record.windowSignature?.appName ?? earlier?.appName,
    host: hostOf(record.windowSignature?.url) ?? original?.site ?? earlier?.host
  }
  store(upsertFeedback(entries.filter((e) => e.captureId !== previousId), entry))
}

/** Undoing an accept takes the lesson back too. */
export function forgetTidyOutcome(captureId: string): void {
  const entries = load()
  const next = entries.filter((e) => e.captureId !== captureId)
  if (next.length !== entries.length) store(next)
}

export function remapTidyFeedback(fromId: string, toId: string): void {
  const entries = load()
  if (!entries.some((e) => e.captureId === fromId)) return
  store(entries.map((e) => (e.captureId === fromId ? { ...e, captureId: toId } : e)))
}

/** Renaming or merging a folder carries its history over. */
export function renameTidyFeedbackProject(from: string, to: string): void {
  const entries = load()
  const hit = (p?: string): boolean => p?.toLowerCase() === from.toLowerCase()
  if (!entries.some((e) => hit(e.finalProject))) return
  store(entries.map((e) => (hit(e.finalProject) ? { ...e, finalProject: to } : e)))
}

export function learnedContextFor(
  capture: CaptureRecord,
  existingProjects: string[]
): LearnedContext {
  return learnFrom(
    load(),
    {
      captureId: capture.id,
      appName: capture.windowSignature?.appName,
      url: capture.windowSignature?.url
    },
    existingProjects
  )
}
