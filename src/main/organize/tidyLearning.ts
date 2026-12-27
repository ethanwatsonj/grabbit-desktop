/**
 * What Tidy learns from the names and folders the user keeps or changes.
 * Pure logic — storage lives in tidyFeedback.ts.
 */
export interface TidyFeedbackEntry {
  /** Current capture id (path hash). Kept in step with renames and moves. */
  captureId: string
  at: string
  suggestedName?: string
  suggestedProject?: string
  finalName?: string
  finalProject?: string
  appName?: string
  /** Host only — never the full URL. */
  host?: string
}

export interface LearnedContext {
  /** Past decisions worth showing the model, most relevant first. */
  examples: string[]
  /** Existing folders that similar past captures were filed in. */
  projects: string[]
  /** Lowercased suggested folder → folder the user consistently picks instead. */
  corrections: Record<string, string>
}

export const MAX_FEEDBACK_ENTRIES = 300
const MAX_EXAMPLES = 8
/** One change can be a one-off; two the same way is a preference. */
const MIN_CONSISTENT = 2
/** Apps that host many projects, so sharing one says nothing about the folder. */
const HOST_APP =
  /^(cursor|code|visual studio code|xcode|terminal|iterm2?|safari|chrome|google chrome|firefox|arc|brave browser|finder|electron|preview|notes|messages|mail|slack|discord|zoom(\.us)?|microsoft edge)$/i

const same = (a?: string | null, b?: string | null): boolean =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase())

export function hostOf(url?: string | null): string | undefined {
  if (!url) return undefined
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined
  } catch {
    return undefined
  }
}

export function upsertFeedback(
  entries: TidyFeedbackEntry[],
  entry: TidyFeedbackEntry
): TidyFeedbackEntry[] {
  return [entry, ...entries.filter((e) => e.captureId !== entry.captureId)].slice(
    0,
    MAX_FEEDBACK_ENTRIES
  )
}

function correctionsFrom(
  entries: TidyFeedbackEntry[],
  canonical: (p?: string) => string | undefined
): Record<string, string> {
  const bySuggested = new Map<string, string[]>()
  for (const e of entries) {
    const final = canonical(e.finalProject)
    if (!e.suggestedProject || !final) continue
    const key = e.suggestedProject.trim().toLowerCase()
    bySuggested.set(key, [...(bySuggested.get(key) ?? []), final])
  }
  const out: Record<string, string> = {}
  for (const [suggested, finals] of Array.from(bySuggested)) {
    // Accepted as-is even once, or changed to different folders → not a rule.
    if (finals.length < MIN_CONSISTENT || finals.some((f) => f !== finals[0])) continue
    if (!same(finals[0], suggested)) out[suggested] = finals[0]
  }
  return out
}

/** `entries` is newest first. Folders that no longer exist are ignored. */
export function learnFrom(
  entries: TidyFeedbackEntry[],
  capture: { captureId?: string; appName?: string; url?: string },
  existingProjects: string[]
): LearnedContext {
  const canonical = (p?: string): string | undefined => existingProjects.find((x) => same(x, p))
  const host = hostOf(capture.url)
  const app = capture.appName && !HOST_APP.test(capture.appName) ? capture.appName : undefined
  const past = entries.filter((e) => e.captureId !== capture.captureId)

  const projects: string[] = []
  const appCounts = new Map<string, number>()
  for (const e of past) {
    const final = canonical(e.finalProject)
    if (!final) continue
    if (host && e.host === host && !projects.includes(final)) projects.push(final)
    if (app && same(e.appName, app)) appCounts.set(final, (appCounts.get(final) ?? 0) + 1)
  }
  for (const [project, count] of Array.from(appCounts)) {
    if (count >= MIN_CONSISTENT && !projects.includes(project)) projects.push(project)
  }

  const score = (e: TidyFeedbackEntry): number =>
    (host && e.host === host ? 4 : 0) +
    (app && same(e.appName, app) ? 2 : 0) +
    ((e.suggestedProject && !same(e.suggestedProject, e.finalProject)) ||
    (e.suggestedName && !same(e.suggestedName, e.finalName))
      ? 1
      : 0)

  const examples = past
    .map((e) => ({ e, project: canonical(e.finalProject), s: score(e) }))
    .filter((x) => x.project || x.e.finalName)
    .sort((a, b) => b.s - a.s) // stable, so ties stay newest first
    .slice(0, MAX_EXAMPLES)
    .map(({ e, project }) => {
      const parts: string[] = []
      if (project) {
        parts.push(
          e.suggestedProject && !same(e.suggestedProject, project)
            ? `folder "${project}" (changed from "${e.suggestedProject}")`
            : `folder "${project}"`
        )
      }
      if (e.finalName) {
        parts.push(
          e.suggestedName && !same(e.suggestedName, e.finalName)
            ? `name "${e.finalName}" (changed from "${e.suggestedName}")`
            : `name "${e.finalName}"`
        )
      }
      const from = e.host ?? e.appName
      return `${parts.join(', ')}${from ? ` [${from}]` : ''}`
    })

  return { examples, projects, corrections: correctionsFrom(past, canonical) }
}

/** Prompt lines shared by the cloud and on-device models. */
export function preferenceLines(
  learned?: LearnedContext | null,
  organizingStyle?: string | null
): string[] {
  const lines: string[] = []
  const style = organizingStyle?.replace(/\s+/g, ' ').trim().slice(0, 600)
  if (style) lines.push(`How this user organizes captures: ${style}`)
  if (learned?.examples.length) {
    lines.push(
      'Names and folders this user chose for earlier captures (follow the same habits; reuse a folder only when this capture fits it):\n' +
        learned.examples.map((x) => `- ${x}`).join('\n')
    )
  }
  return lines
}
