/**
 * Move and trash suggestions in library chat. Pure helpers, so they can be tested
 * without Electron: check what the model sent back against the real library.
 */
import { randomUUID } from 'crypto'
import type { CaptureRecord, MoveFileSuggestion, TrashFileSuggestion } from '../../shared/types'
import { fileName, type FileRefs } from './chatRenames'

/** Each one is a card to review, so keep a reply readable. */
export const MAX_FILE_ACTIONS = 8

function sameCI(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0
}

function readRow(
  item: unknown,
  refs: FileRefs
): { file: CaptureRecord; row: Record<string, unknown>; reason: string } | null {
  if (!item || typeof item !== 'object') return null
  const row = item as Record<string, unknown>
  const ref = typeof row.file === 'string' ? row.file.trim().replace(/^\[|\]$/g, '') : ''
  const file = refs.get(ref)
  if (!file) return null
  return { file, row, reason: typeof row.reason === 'string' ? row.reason.trim() : '' }
}

/** Real files only, once each. */
export function parseTrash(raw: unknown, refs: FileRefs): TrashFileSuggestion[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: TrashFileSuggestion[] = []
  for (const item of raw) {
    const hit = readRow(item, refs)
    if (!hit || seen.has(hit.file.id)) continue
    seen.add(hit.file.id)
    out.push({
      id: randomUUID(),
      captureId: hit.file.id,
      fileName: fileName(hit.file),
      reason: hit.reason
    })
  }
  return out
}

/** Moves into a project that exists and that the file is not already in. */
export function parseMoves(
  raw: unknown,
  refs: FileRefs,
  projects: string[],
  skipIds: ReadonlySet<string> = new Set()
): MoveFileSuggestion[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>(skipIds)
  const out: MoveFileSuggestion[] = []
  for (const item of raw) {
    const hit = readRow(item, refs)
    if (!hit || seen.has(hit.file.id) || typeof hit.row.to !== 'string') continue
    const wanted = hit.row.to.trim()
    const to = projects.find((p) => sameCI(p, wanted))
    const from = hit.file.projectTag ?? ''
    if (!to || sameCI(from, to)) continue
    seen.add(hit.file.id)
    out.push({
      id: randomUUID(),
      captureId: hit.file.id,
      fileName: fileName(hit.file),
      from,
      to,
      reason: hit.reason
    })
  }
  return out
}
