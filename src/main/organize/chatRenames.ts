/**
 * Rename suggestions in library chat. Pure helpers, so they can be tested without
 * Electron: list files for the model, then check the names it sends back.
 */
import { randomUUID } from 'crypto'
import path from 'path'
import type { CaptureRecord, RenameFileSuggestion } from '../../shared/types'
import { sanitized } from './shared'

/** Images go to the model, so keep one request small. */
export const MAX_RENAMES = 8
const MAX_LISTED_FILES = 400

export type FileRefs = Map<string, CaptureRecord>

export function fileName(file: CaptureRecord): string {
  return file.displayName || path.parse(file.path).name
}

/** Every file with a short ref ("f12"), grouped by folder. */
export function listFilesForChat(
  files: CaptureRecord[],
  projects: string[]
): { text: string; refs: FileRefs } {
  const refs: FileRefs = new Map()
  const byFolder = new Map<string, string[]>(projects.map((p) => [p.toLowerCase(), []]))
  const loose: string[] = []
  files.slice(0, MAX_LISTED_FILES).forEach((file, i) => {
    const ref = `f${i + 1}`
    refs.set(ref, file)
    const line = `  [${ref}] ${fileName(file)}`
    const list = file.projectTag ? byFolder.get(file.projectTag.toLowerCase()) : undefined
    ;(list ?? loose).push(line)
  })
  const count = (name: string): number =>
    files.filter((f) => f.projectTag?.toLowerCase() === name.toLowerCase()).length
  const blocks = projects.map((p) =>
    [`- ${p} (${count(p)} captures)`, ...(byFolder.get(p.toLowerCase()) ?? [])].join('\n')
  )
  if (loose.length) blocks.push(['- (not in a folder)', ...loose].join('\n'))
  if (files.length > MAX_LISTED_FILES) {
    blocks.push(`(${files.length - MAX_LISTED_FILES} older files not listed)`)
  }
  return { text: blocks.join('\n'), refs }
}

/** Files the model picked, in its order, ignoring refs that don't exist. */
export function pickRenameTargets(raw: unknown, refs: FileRefs): Array<[string, CaptureRecord]> {
  if (!Array.isArray(raw)) return []
  const out = new Map<string, CaptureRecord>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const ref = item.trim().replace(/^\[|\]$/g, '')
    const file = refs.get(ref)
    if (file) out.set(ref, file)
  }
  return Array.from(out)
}

export function buildRenamePrompt(
  targets: Array<[string, CaptureRecord]>,
  userMessage: string,
  prior: string
): string {
  const lines = targets.map(([ref, f]) => {
    const sig = f.windowSignature
    const hints = [
      f.projectTag ? `folder: ${f.projectTag}` : '',
      sig?.windowTitle ? `window: ${sig.windowTitle}` : '',
      sig?.url ? `url: ${sig.url}` : ''
    ].filter(Boolean)
    return `[${ref}] ${fileName(f)}${hints.length ? ` (${hints.join('; ')})` : ''}`
  })
  return `Suggest a better file name for each capture below. Each image is preceded by its ref.

Rules:
- Follow what the user asked for, including any style or length they want.
- Describe what the image shows, specifically enough to tell these files apart. Usually 3–7 words.
- Do not include a file extension, a date, or words like "screenshot" unless the user asks.
- If a current name is already the best one, leave that file out of "renames".
- reply is one or two short sentences to the user. Do not repeat the names in it, and do not say files were renamed: the user accepts each one.
- reason is one short sentence on what the new name improves.
- Return JSON only: { "reply": string, "renames": [ { "file": string, "name": string, "reason": string } ] }

Files:
${lines.join('\n')}

Prior messages:
${prior}

User: ${userMessage}`
}

/** Drop names that are empty, unchanged, or already used in the same folder. */
export function parseRenames(
  raw: unknown,
  targets: Array<[string, CaptureRecord]>,
  allFiles: CaptureRecord[]
): RenameFileSuggestion[] {
  if (!Array.isArray(raw)) return []
  const byRef = new Map(targets)
  const keyOf = (file: CaptureRecord, name: string): string =>
    `${path.dirname(file.path)}/${name}`.toLowerCase()
  const taken = new Set(allFiles.map((f) => keyOf(f, path.parse(f.path).name)))
  const out: RenameFileSuggestion[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const ref = typeof row.file === 'string' ? row.file.trim().replace(/^\[|\]$/g, '') : ''
    const file = byRef.get(ref)
    if (!file || typeof row.name !== 'string') continue
    const ext = path.extname(file.path)
    let name = row.name.trim()
    if (ext && name.toLowerCase().endsWith(ext.toLowerCase())) name = name.slice(0, -ext.length)
    const clean = sanitized(name.replace(/[?*|<>]+/g, ' ').replace(/\s+/g, ' ').trim())
    if (!clean || clean === fileName(file) || taken.has(keyOf(file, clean))) continue
    taken.add(keyOf(file, clean))
    byRef.delete(ref)
    out.push({
      id: randomUUID(),
      captureId: file.id,
      currentName: fileName(file),
      name: clean,
      reason: typeof row.reason === 'string' ? row.reason.trim() : ''
    })
  }
  return out
}
