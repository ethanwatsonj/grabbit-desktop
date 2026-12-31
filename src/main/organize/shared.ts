/**
 * Shared Tidy prompt + suggestion parsing for BYOK vision providers.
 */
import { stripLeadingListMarker } from '../../shared/projectLabel'
import type {
  OrganizeSuggestion,
  ProjectRecommendation,
  WindowSignature
} from '../../shared/types'
import { isScreenChrome } from './screenText'
import { preferenceLines, type LearnedContext } from './tidyLearning'

export interface VisionOrganizeResult {
  name?: string | null
  project?: string | null
  confidence: number
  rationale?: string
  recommendDiscard?: { reason: string }
  /** As returned by the model — finalizeSuggestion does all filtering. */
  projectRecommendations?: Array<{ project?: string | null; reason?: string | null }>
}

const MAX_PROJECT_RECOMMENDATIONS = 5
/** Folder-style project labels — never sentences or model chatter. */
const MAX_PROJECT_NAME_CHARS = 40
const MAX_PROJECT_NAME_WORDS = 4

const PLACEHOLDER_VALUES = new Set([
  'filename',
  'file name',
  'name',
  'title',
  'suggestedname',
  'suggested name',
  'project',
  'suggestedproject',
  'suggested project',
  'folder',
  'product',
  'none',
  'null',
  'nil',
  'n/a',
  'na',
  'unknown',
  'untitled',
  'empty',
  'string',
  'undefined',
  'screenshot',
  'screen recording',
  'grabbit',
  'back',
  'home',
  'menu',
  'close',
  'cancel',
  'done',
  'next',
  'previous',
  'search',
  'share',
  'edit',
  'more',
  'settings',
  'account',
  'profile',
  'sign in',
  'log in',
  'login',
  'signin',
  'skip',
  'continue',
  'ok',
  'okay',
  'yes',
  'no',
  'introduction',
  'overview',
  'contents',
  'sidebar',
  'navigation',
  'design',
  'parts',
  'requirements',
  'versions',
  'simulation',
  'materials',
  'extension',
  'extensions',
  'auto organize',
  'auto organize capture',
  'capture signals',
  'product workspace',
  'tidy',
  // Generic create-folder placeholders — never show these as the suggestion.
  'new project',
  'new folder',
  'new folder name',
  'create project',
  'create new project',
  'untitled project',
  'untitled folder',
  'my project',
  'my folder',
  'project name',
  'folder name'
])

const REJECTED_LABELS = new Set([
  'untitled',
  'screenshot',
  'screen recording',
  'window',
  'document',
  'agents',
  'chat',
  'new chat',
  'chat session',
  'new chat session',
  'auto organize',
  'auto organize capture',
  'capture signals',
  'product workspace',
  'tidy',
  'new project',
  'new folder',
  'create project',
  'create new project',
  'untitled project',
  'my project'
])

/**
 * Feature / instruction phrases models parrot instead of describing the image
 * (e.g. "Auto Organize - Product Workspace").
 */
const PROMPT_ECHO =
  /\b(auto[\s_-]*organize|product[\s_-]*workspace|capture[\s_-]*signals|suggested[\s_-]*(name|project)|project[\s_-]*recommendations)\b/i

export function looksLikePromptEcho(raw: string): boolean {
  return PROMPT_ECHO.test(raw.trim())
}

/** Words that only say "this is a capture", not what is in it. */
const GENERIC_CAPTURE_WORDS = new Set(
  (
    'capture captures captured screenshot screenshots screen screens shot shots recording recordings ' +
    'image images picture video clip snapshot snip grab file scene content ' +
    'mac macos macintosh os osx apple desktop display window app grabbit ' +
    'a an the of on from in with and my new untitled generic default at am pm'
  ).split(' ')
)

/**
 * Names like "macOS Capture" or "Mac Screen Recording 2": the model had nothing
 * to go on and repeated its instructions. Two or more words, all of them generic.
 */
export function isGenericCaptureLabel(raw: string): boolean {
  const words = raw.toLowerCase().match(/\p{L}+/gu) ?? []
  return words.length >= 2 && words.every((w) => GENERIC_CAPTURE_WORDS.has(w))
}

const SPECIAL_PROJECTS = new Set(['artwork', 'people'])

/** Museum/catalog accession-style tokens, e.g. DP233702 / ap08.237.3 — not usable as project or name. */
export function isCatalogId(raw: string): boolean {
  const token = raw.trim()
  if (!token || /\s/.test(token)) return false
  if (token.length < 5 || token.length > 24) return false
  // Must mix letters and digits (rejects pure words and pure numbers)
  if (!/[A-Za-z]/.test(token) || !/\d/.test(token)) return false
  // Mostly alphanumeric with optional separators
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token)) return false
  // Digit-heavy enough to look like an inventory code
  const digits = (token.match(/\d/g) ?? []).length
  return digits >= 3
}

/** OCR that looks like museum labels / accession numbers rather than product UI. */
export function ocrLooksLikeArtCatalog(ocr: string): boolean {
  const text = ocr.trim()
  if (!text) return false
  if (/\b(oil on canvas|watercolor|museum|accession|collection no\.?|catalogue)\b/i.test(text)) {
    return true
  }
  const tokens = text.split(/[\s,;|()[\]{}]+/).filter(Boolean)
  let catalogHits = 0
  for (const t of tokens) {
    if (isCatalogId(t)) catalogHits += 1
  }
  return catalogHits >= 1
}

/**
 * True when project is Artwork/People, or the name appears in capture text signals
 * (OCR / window / URL / app). Blocks random existing-folder picks.
 */
export function isProjectGrounded(
  project: string,
  signals: { ocr?: string; windowTitle?: string; url?: string; appName?: string }
): boolean {
  const p = project.trim()
  if (!p) return false
  if (SPECIAL_PROJECTS.has(p.toLowerCase())) return true
  const hay = [signals.ocr, signals.windowTitle, signals.url, signals.appName]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  if (!hay) return false
  const needle = p.toLowerCase()
  if (hay.includes(needle)) return true
  // Allow compact forms (e.g. "Travel Plans" vs "travelplans")
  const compact = needle.replace(/[\s._-]+/g, '')
  if (compact.length >= 4 && hay.replace(/[\s._-]+/g, '').includes(compact)) return true
  return false
}

export function sanitized(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = stripLeadingListMarker(raw)
  if (!trimmed) return null
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return null
  if (REJECTED_LABELS.has(trimmed.toLowerCase())) return null
  if (looksLikePromptEcho(trimmed)) return null
  if (isCatalogId(trimmed)) return null
  // Structured-output bleed (e.g. "NorthwindprojectRecommendations\"-[{")
  if (/[{}\[\]"`]/.test(trimmed)) return null
  if (/projectrecommendations|suggestedproject|suggestedname/i.test(trimmed)) return null
  const cleaned = trimmed
    .split(/[:/\\]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('-')
  if (!cleaned) return null
  if (PLACEHOLDER_VALUES.has(cleaned.toLowerCase())) return null
  if (REJECTED_LABELS.has(cleaned.toLowerCase())) return null
  if (looksLikePromptEcho(cleaned)) return null
  if (isCatalogId(cleaned)) return null
  if (/[{}\[\]"`]/.test(cleaned)) return null
  if (/projectrecommendations|suggestedproject|suggestedname/i.test(cleaned)) return null
  return cleaned.slice(0, 120)
}

/**
 * True for short folder-style labels. Rejects sentences, descriptions,
 * and leaked model reasoning ("Wait, let's keep it simple…").
 */
export function isFolderStyleProjectName(raw: string): boolean {
  const text = raw.trim()
  if (!text) return false
  if (text.length > MAX_PROJECT_NAME_CHARS) return false
  // Folder labels start with a letter or digit, and do not keep model marks.
  if (!/^[A-Za-z0-9\u00C0-\u024F\u0370-\u1FFF\u2E80-\u9FFF\uAC00-\uD7AF]/.test(text)) return false
  if (/[°ºª˚•·‣▪◦●○*]/.test(text)) return false
  if (/[.!?;,]/.test(text)) return false
  if (/[—–]/.test(text)) return false
  // Conversational / reasoning bleed into the project field.
  if (
    /\b(wait|let'?s|keep it simple|i think|maybe|actually|hmm|okay|alright|instead|better|rename|call it|something like)\b/i.test(
      text
    )
  ) {
    return false
  }
  // Sentence-y descriptions, not folder names.
  if (
    /\b(in .+ context|preview in|showing|featuring|with the|for the|based on|this (is|capture|image|window))\b/i.test(
      text
    )
  ) {
    return false
  }
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > MAX_PROJECT_NAME_WORDS) return false
  return true
}

/**
 * Sanitize a project / folder name — stricter than filename scrubbing.
 * Exact matches to an existing library folder keep that canonical name
 * even when longer than the invent-new limit.
 */
export function sanitizedProject(
  raw: string | null | undefined,
  existingProjects?: string[]
): string | null {
  const cleaned = sanitized(raw)
  if (!cleaned) return null
  if (SPECIAL_PROJECTS.has(cleaned.toLowerCase())) return cleaned
  const existing = (existingProjects ?? []).find(
    (p) => p.trim().toLowerCase() === cleaned.toLowerCase()
  )
  if (existing) return existing.trim()
  if (isGenericCaptureLabel(cleaned)) return null
  if (!isFolderStyleProjectName(cleaned)) return null
  return cleaned
}

export function isStrongFilename(raw: string): boolean {
  const words = raw.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return false
  if (REJECTED_LABELS.has(raw.trim().toLowerCase())) return false
  if (PLACEHOLDER_VALUES.has(raw.trim().toLowerCase())) return false
  if (looksLikePromptEcho(raw)) return false
  if (isGenericCaptureLabel(raw)) return false
  return true
}

export type OrganizeSignalContext = {
  ocr?: string
  windowTitle?: string
  url?: string
  appName?: string
  /** Current filename — catalog-style names (ap08.237.3) count as art-catalog signal. */
  displayName?: string
  existingProjects?: string[]
  /** Folders the user filed similar captures in — as good as seeing the name. */
  learnedProjects?: string[]
}

/** Folder words that say nothing about the subject. */
const VAGUE_FOLDER_WORDS = new Set(
  (
    'plan project work stuff thing idea note file folder image photo picture screenshot capture ' +
    'design reference inspiration site website page misc other general personal with from'
  ).split(' ')
)

/**
 * True when `text` has a word about the folder's subject: "Kitchen cabinet comparison"
 * for "Kitchen Remodel". The on-device model picks some listed folder for nearly every
 * capture, so its pick alone is not evidence.
 */
function sharesTopic(text: string | null | undefined, project: string): boolean {
  const wordsOf = (t: string): string[] => t.toLowerCase().match(/\p{L}{4,}/gu) ?? []
  const topics = wordsOf(project)
    .map((w) => w.replace(/s$/, ''))
    .filter((w) => !VAGUE_FOLDER_WORDS.has(w))
  return wordsOf(text ?? '').some((w) => topics.some((topic) => w.startsWith(topic)))
}

function projectHasEvidence(
  project: string,
  name: string | null,
  signals: OrganizeSignalContext
): boolean {
  return (
    isProjectGrounded(project, signals) ||
    nameMentionsProject(name, project) ||
    sharesTopic(name, project) ||
    (signals.learnedProjects ?? []).some((p) => p.toLowerCase() === project.toLowerCase())
  )
}

function artCatalogSignals(signals?: OrganizeSignalContext): boolean {
  if (!signals) return false
  if (ocrLooksLikeArtCatalog(signals.ocr ?? '')) return true
  if (signals.displayName && isCatalogId(signals.displayName)) return true
  return false
}

function nameMentionsProject(name: string | null, project: string): boolean {
  if (!name) return false
  const n = name.toLowerCase()
  const p = project.toLowerCase()
  if (n.includes(p)) return true
  const compactP = p.replace(/[\s._-]+/g, '')
  const compactN = n.replace(/[\s._-]+/g, '')
  return compactP.length >= 4 && compactN.includes(compactP)
}

/** Sanitize AI/heuristic name+project; null when neither is usable. */
export function scrubOrganizeFields(input: {
  name?: string | null
  project?: string | null
  signals?: OrganizeSignalContext
  /** When true, ungrounded projects are always cleared (Apple FM / heuristic). */
  requireGroundedProject?: boolean
}): { name: string | null; project: string | null } | null {
  const signals = input.signals
  let project = sanitizedProject(input.project, signals?.existingProjects)
  const name = sanitized(input.name)
  const strongRename = name ? isStrongFilename(name) : false
  const artCatalog = artCatalogSignals(signals)

  if (project && signals) {
    const grounded = projectHasEvidence(project, name, signals)
    const isSpecial = SPECIAL_PROJECTS.has(project.toLowerCase())
    const inLibrary = (signals.existingProjects ?? []).some(
      (p) => p.trim().toLowerCase() === project!.toLowerCase()
    )

    if (!grounded && !isSpecial) {
      if (artCatalog) {
        // Painting / museum accession signal — never keep an unrelated folder.
        project = 'Artwork'
      } else if (input.requireGroundedProject || inLibrary) {
        project = null
      }
    }
  }

  // Catalog filename/OCR with a scene name but no project → Artwork
  if (!project && strongRename && artCatalog) {
    project = 'Artwork'
  }
  // Catalog signal alone (no usable rename yet) still deserves Artwork bucket
  if (!project && !strongRename && artCatalog) {
    project = 'Artwork'
  }

  if (!project && !strongRename) return null
  return {
    name: strongRename ? name : null,
    project
  }
}

function isExistingProject(project: string, signals?: OrganizeSignalContext): boolean {
  const needle = project.trim().toLowerCase()
  if (!needle) return false
  return (signals?.existingProjects ?? []).some((p) => p.trim().toLowerCase() === needle)
}

/**
 * Trim / dedupe / cap alternate project fits.
 * Existing library folders may stay as thematic alternatives even when not
 * OCR-grounded. Brand-new (not-in-library) names are kept as create options;
 * ungrounded *existing* folders are still dropped (the model defaulting to a listed name).
 */
export function scrubProjectRecommendations(opts: {
  recommendations?: Array<{ project?: string | null; reason?: string | null }> | null
  primaryProject?: string | null
  suggestedName?: string | null
  signals?: OrganizeSignalContext
  max?: number
}): ProjectRecommendation[] {
  const max = opts.max ?? MAX_PROJECT_RECOMMENDATIONS
  const existing = opts.signals?.existingProjects
  const primary = sanitizedProject(opts.primaryProject, existing)
  const name = sanitized(opts.suggestedName)
  const raw = Array.isArray(opts.recommendations) ? opts.recommendations : []
  // Don’t invent a list when the model omitted recommendations (Apple FM / heuristic).
  if (raw.length === 0) return []

  const out: ProjectRecommendation[] = []
  const seen = new Set<string>()

  const push = (project: string, reason: string) => {
    const key = project.toLowerCase()
    if (seen.has(key)) return
    const why = reason.replace(/\s+/g, ' ').trim().slice(0, 160)
    if (!why) return
    seen.add(key)
    out.push({ project, reason: why })
  }

  if (primary) {
    const primaryRec = raw.find(
      (r) => sanitizedProject(r?.project, existing)?.toLowerCase() === primary.toLowerCase()
    )
    push(
      primary,
      (typeof primaryRec?.reason === 'string' && primaryRec.reason.trim()) ||
        "Best match for what's visible"
    )
  }

  for (const item of raw) {
    if (out.length >= max) break
    const project = sanitizedProject(item?.project, existing)
    if (!project) continue
    if (primary && project.toLowerCase() === primary.toLowerCase()) continue

    const reason = typeof item?.reason === 'string' ? item.reason : ''
    const signals = opts.signals
    if (signals) {
      const grounded = projectHasEvidence(project, name, signals)
      const isSpecial = SPECIAL_PROJECTS.has(project.toLowerCase())
      const inLibrary = isExistingProject(project, signals)
      // Keep new (not-in-library) names as create options; drop ungrounded
      // existing-folder attractors only.
      if (!grounded && !isSpecial && inLibrary) {
        continue
      }
      if (artCatalogSignals(signals) && !isSpecial && !grounded) {
        // Don’t let courseware attractors sneak in as alts on art captures.
        if (inLibrary) continue
      }
    }

    push(project, reason)
  }

  return out.slice(0, max)
}

const CHROME_TITLE = /agents|chat session|new chat|untitled/i
/** Host apps that are rarely the project identity themselves. */
const GENERIC_APP =
  /^(cursor|code|visual studio code|vs code|xcode|terminal|iterm2?|safari|chrome|google chrome|firefox|arc|brave|finder|electron|grabbit|preview|notes|textedit|messages|mail|slack|discord|zoom|microsoft edge|edge)$/i

function titleCaseWords(raw: string): string {
  return raw
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
    .trim()
}

/** Drop greeting / chrome prefixes so OCR like "Welcome To Northwind" → "Northwind". */
function stripInventFiller(raw: string): string {
  return raw
    .replace(
      /^(welcome(\s+to(\s+(my|our|the))?)?|hello(\s+(from|to))?|introducing|home\s+to(\s+(all\s+of\s+)?(my|our|the))?|this\s+is|check\s+out)\s+/i,
      ''
    )
    .replace(/^(my|our|the)\s+/i, '')
    .trim()
}

/**
 * Invent a concise new project name from capture signals when the model
 * returned nothing usable (or scrubbing cleared attractors).
 * Prefer visible image/OCR/window content — never a generic "New Project".
 */
export function inventProjectFromSignals(
  signals: OrganizeSignalContext,
  opts?: { suggestedName?: string | null }
): string | null {
  if (artCatalogSignals(signals)) return 'Artwork'

  const candidates: string[] = []

  // OCR first — strongest signal for "what's in the image" when inventing.
  const ocr = signals.ocr?.trim()
  if (ocr) {
    const firstLine = ocr.split(/\n/).map((l) => l.trim()).find((l) => l && !isScreenChrome(l))
    if (firstLine && !isCatalogId(firstLine)) {
      const stripped = stripInventFiller(firstLine)
      const source = stripped || firstLine
      if (source.length <= 48) {
        candidates.push(source)
      } else {
        const words = source.split(/\s+/).filter(Boolean).slice(0, 3)
        if (words.length >= 1) candidates.push(words.join(' '))
      }
      // Also try a tighter brand-like take from the end of a greeting line.
      if (stripped && stripped !== firstLine) {
        const tail = stripped.split(/\s+/).filter(Boolean).slice(-2).join(' ')
        if (tail) candidates.push(tail)
      }
    }
  }

  const title = signals.windowTitle?.trim()
  if (title && !CHROME_TITLE.test(title)) {
    candidates.push(stripInventFiller(title) || title)
  }

  if (signals.url) {
    try {
      const host = new URL(signals.url).hostname.replace(/^www\./, '')
      const brand = host.split('.')[0]
      if (brand) candidates.push(brand)
    } catch {
      /* ignore */
    }
  }

  const suggested = opts?.suggestedName?.trim()
  if (suggested && !isCatalogId(suggested) && !CHROME_TITLE.test(suggested)) {
    // Filename often encodes the subject — take a short project-sized slice.
    const words = suggested.split(/\s+/).filter(Boolean)
    if (words.length >= 1) {
      candidates.push(words.slice(0, Math.min(3, words.length)).join(' '))
    }
  }

  const display = signals.displayName?.trim()
  if (display && !isCatalogId(display) && !CHROME_TITLE.test(display)) {
    // Strip common screenshot date suffixes: "Name 2026-07-31 09-..."
    const withoutDate = display
      .replace(/\s+\d{4}[-_.]\d{2}[-_.]\d{2}.*$/i, '')
      .replace(/\s+\d{8}[-_]\d{6}.*$/i, '')
      .replace(/\s+at\s+\d{1,2}[.:]\d{2}.*$/i, '')
      .trim()
    if (withoutDate) candidates.push(withoutDate)
  }

  const app = signals.appName?.trim()
  if (app && !GENERIC_APP.test(app)) candidates.push(app)
  // Generic host app only as a weak last candidate before giving up.
  if (app) candidates.push(app)

  for (const raw of candidates) {
    const titled = titleCaseWords(raw.replace(/[\\/?:*|"<>]/g, ' '))
    let words = titled.split(/\s+/).filter(Boolean)
    if (words.length === 0) continue
    if (words.length > MAX_PROJECT_NAME_WORDS) {
      words = words.slice(0, 3)
    }
    let cleaned = sanitizedProject(words.join(' '))
    if (!cleaned) continue
    words = cleaned.split(/\s+/).filter(Boolean)
    if (isExistingProject(cleaned, signals)) {
      // Existing folder without grounding — skip; try a slightly more specific new name
      if (words.length >= 2) {
        const asNew = sanitizedProject(words.slice(0, Math.min(3, words.length)).join(' '))
        if (asNew && !isExistingProject(asNew, signals)) return asNew
      }
      continue
    }
    return cleaned
  }

  return null
}

/**
 * Ensure recommendations include the primary and, when primary is an existing
 * folder, at least one new-project create option invented from signals.
 */
export function ensureProjectRecommendations(opts: {
  recommendations?: ProjectRecommendation[] | null
  primaryProject?: string | null
  suggestedName?: string | null
  signals?: OrganizeSignalContext
  max?: number
}): ProjectRecommendation[] {
  const max = opts.max ?? MAX_PROJECT_RECOMMENDATIONS
  const library = opts.signals?.existingProjects
  const primary = sanitizedProject(opts.primaryProject, library)
  const out: ProjectRecommendation[] = []
  const seen = new Set<string>()

  const push = (project: string, reason: string) => {
    const key = project.toLowerCase()
    if (seen.has(key)) return
    const why = reason.replace(/\s+/g, ' ').trim().slice(0, 160)
    if (!why) return
    seen.add(key)
    out.push({ project, reason: why })
  }

  if (primary) {
    const existing = (opts.recommendations ?? []).find(
      (r) => sanitizedProject(r.project, library)?.toLowerCase() === primary.toLowerCase()
    )
    push(primary, existing?.reason || "Best match for what's visible")
  }

  for (const rec of opts.recommendations ?? []) {
    if (out.length >= max) break
    const project = sanitizedProject(rec.project, library)
    if (!project) continue
    push(project, rec.reason)
  }

  const primaryInLibrary = primary ? isExistingProject(primary, opts.signals) : false
  const hasNewOption = out.some(
    (r) => !SPECIAL_PROJECTS.has(r.project.toLowerCase()) && !isExistingProject(r.project, opts.signals)
  )
  if (opts.signals && out.length < max && (!hasNewOption || (primaryInLibrary && out.length < 2))) {
    const invented = inventProjectFromSignals(opts.signals, {
      suggestedName: opts.suggestedName
    })
    if (invented && (!primary || invented.toLowerCase() !== primary.toLowerCase())) {
      push(invented, 'New project based on what’s in this capture')
    }
  }

  return out.slice(0, max)
}

/**
 * The only place a raw model answer is filtered. Every provider goes through
 * here once, with everything known about the capture; the result is stored and
 * shown as is.
 */
export function finalizeSuggestion(opts: {
  captureId: string
  raw: VisionOrganizeResult
  provider: OrganizeSuggestion['provider']
  signals: OrganizeSignalContext
  requireGroundedProject?: boolean
  learned?: LearnedContext | null
}): OrganizeSuggestion | null {
  const { raw } = opts
  const signals: OrganizeSignalContext = {
    ...opts.signals,
    learnedProjects: [
      ...(opts.learned?.projects ?? []),
      ...Object.values(opts.learned?.corrections ?? {})
    ]
  }
  const proposed = sanitized(raw.project)
  const corrected = proposed ? opts.learned?.corrections[proposed.toLowerCase()] : undefined

  const scrubbed = scrubOrganizeFields({
    name: raw.name,
    project: corrected ?? raw.project,
    signals,
    requireGroundedProject: opts.requireGroundedProject
  })
  const name = scrubbed?.name ?? null
  let project = scrubbed?.project ?? null
  let rationale = raw.rationale

  const kept = scrubProjectRecommendations({
    recommendations: raw.projectRecommendations,
    primaryProject: project,
    suggestedName: name,
    signals
  })
  // Promote the first kept recommendation when the primary was cleared.
  if (!project && kept.length > 0) project = kept[0].project

  // Last resort: a real folder name from the capture, so the UI never lands on
  // "set Project manually".
  if (!project) {
    project = inventProjectFromSignals(signals, { suggestedName: name })
    if (project && !rationale) rationale = 'Invented project from capture signals'
  }
  if (!project && !name && !raw.recommendDiscard) return null

  // The page only touches on the folder the model picked: offer it, but not first.
  const picked = sanitizedProject(corrected ?? raw.project, signals.existingProjects)
  if (picked && isExistingProject(picked, signals) && sharesTopic(signals.ocr, picked)) {
    kept.push({ project: picked, reason: 'Existing folder on a similar subject' })
  }

  const projectRecommendations =
    project || name
      ? ensureProjectRecommendations({
          recommendations: kept,
          primaryProject: project,
          suggestedName: name,
          signals
        })
      : []

  return {
    captureId: opts.captureId,
    suggestedName: name,
    suggestedProject: project,
    projectRecommendations: projectRecommendations.length ? projectRecommendations : undefined,
    confidence: raw.confidence,
    rationale,
    recommendDiscard: raw.recommendDiscard,
    provider: opts.provider
  }
}

/** JSON payload the native helper turns into the on-device prompt. */
export function buildAppleFMPayload(opts: {
  ocr: string
  windowInfo?: WindowSignature | null
  existingProjects: string[]
  /** Still image only; the helper downsizes it. */
  imagePath?: string | null
  learned?: LearnedContext | null
  organizingStyle?: string | null
}): string {
  return JSON.stringify({
    ocr: opts.ocr.slice(0, 3000),
    windowTitle: opts.windowInfo?.windowTitle,
    appName: opts.windowInfo?.appName,
    bundleID: opts.windowInfo?.bundleID,
    url: opts.windowInfo?.url,
    existingProjects: opts.existingProjects.slice(0, 40),
    preferences: preferenceLines(opts.learned, opts.organizingStyle),
    imagePath: opts.imagePath || undefined
  })
}

export function buildOrganizePrompt(opts: {
  windowInfo?: WindowSignature | null
  ocrText: string
  existingProjects: string[]
  learned?: LearnedContext | null
  organizingStyle?: string | null
}): string {
  const lines: string[] = [
    `You name images and choose a folder for each one, based on what they show.
Look at the attached image first. OCR below is only a secondary hint.
Return JSON only with suggestedName, suggestedProject, confidence, projectRecommendations, and optionally recommendDiscard / discardReason.

suggestedProject (required for usable captures):
- This is a FOLDER name, not a description. Keep it short: 1–4 words, Title Case, max ~40 characters. Examples: "Northwind", "Travel Plans", "Maritime Art".
- Use plain words only. No bullets, degree signs, quotes, emoji, or other leading symbols. Write "Personal", never "° Personal" or "• Personal".
- NEVER write a sentence, clause, or explanation as suggestedProject. No periods, commas, "Wait…", "let's keep it simple", or thinking aloud.
- NEVER use placeholders like "New Project", "New Folder", "Untitled", or "My Project". Always invent a real name from what is visible.
- Name the product, client, brand, site title, codebase, or workspace identity visible IN THE IMAGE (e.g. a page saying "Welcome To Northwind" → "Northwind").
- If the image shows a clear product brand (large logo, CLI welcome, product name + version), that brand IS the project — even when Captured app / Window title is Cursor, VS Code, Xcode, Terminal, or another host IDE.
- Prefer the ACTIVE / selected browser or app tab when that tab names the pictured product. Ignore inactive sibling tabs.
- Match an existing project folder ONLY when that same product/workspace is visibly the subject of the image. If no existing folder fits, propose a NEW concise name from the image — never leave suggestedProject empty for a usable capture. Never default to an unrelated existing folder.
- People project — ONLY when the image clearly shows real people: faces, portraits, video-call / meeting participants, or on-screen name overlays. Do NOT use People for product UIs, app directories, marketplaces, dashboards, code, company logos, or fine art.
- Artwork project — ONLY when the image is clearly a painting, drawing, sculpture, illustration, or other fine-art piece (including photos of art). suggestedProject MUST be "Artwork" (or an existing art-related folder that clearly means the same). Do NOT use Artwork for product UIs, IDE/browser chrome, or ordinary photos of real-world scenes that are not art.
- CRITICAL: If the pixels show a painting/drawing/sculpture, NEVER assign a software, course, or product folder from the existing list — use "Artwork".
- Never use sidebar/nav chrome or host IDE chrome (Agents, Chat Session, New Chat) as the project when the pixels show a different product.
- Never use OCR inventory/accession/catalog IDs (e.g. DP233702, ap08.237.3) as suggestedProject or suggestedName.

projectRecommendations (aim for 2–3):
- Include suggestedProject as the first item. Every "project" value must obey the same short folder-name rules (1–4 words, no sentences).
- Add another genuine alternate when one fits (existing thematic folder or second grounded product/brand).
- When no existing folder fits, the primary MUST be a newly invented name from the image (not "New Project").
- Include a NEW project name (not already in the library) when inventing, or as an extra create option when the primary is an existing folder.
- Each item: { "project": string, "reason": string } where project is the short folder label and reason is one short plain sentence (why this folder). Put explanation ONLY in reason, never in project.
- Do NOT invent weak alternatives. Never recommend unrelated existing folders.

suggestedName (filename, no extension):
- Describe what is VISIBLE in the image (UI panel, subject, or scene), not host IDE chrome when that chrome is not the subject.
- Short descriptive name from the pixels (about 3–7 words, Title Case). For product UIs, name the visible brand/screen (e.g. "Northwind Welcome Screen").
- Artwork captures: describe the depicted scene or subject (e.g. "Storm Shipwreck Survivors On Rocks"), not artist catalog codes, accession numbers, museum labels, or page chrome.
- NEVER echo product, feature, or instruction phrases such as "Auto Organize", "Product Workspace", "Capture Signals", "Suggested Name", or "Suggested Project".
- MUST differ from suggestedProject when both are filled. Never copy only one OCR line.
- Leave suggestedName empty only when the capture is truly unusable; suggestedProject should still be filled whenever possible.

recommendDiscard & discardReason (optional):
- Set recommendDiscard to true ONLY when the image clearly looks accidental, unusable, or severely miscropped — e.g. a blank/solid screen, heavily blurred/unreadable capture, or a tiny partial/cut-off sliver (like a couple of half-cropped dock icons or a stray window edge).
- Do NOT flag intentional screenshots of UI components, icons, menus, code snippets, or artwork just because they are small or cropped tightly around a clean subject.
- When recommendDiscard is true, provide discardReason: one short plain sentence explaining why (e.g. "This looks like an accidental partial crop of the Dock."). Otherwise omit both fields or set recommendDiscard to false.

Example for a painting of a stormy shipwreck:
suggestedProject = "Artwork"
suggestedName = "Storm Shipwreck Survivors On Rocks"
projectRecommendations = [
  { "project": "Artwork", "reason": "The image is a painting of a shipwreck scene." },
  { "project": "Maritime Art", "reason": "New folder for paintings of ships and sea scenes." }
]`
  ]

  const sig = opts.windowInfo
  if (sig?.windowTitle) lines.push(`Window title: ${sig.windowTitle}`)
  if (sig?.appName) lines.push(`Captured app: ${sig.appName}`)
  if (sig?.bundleID) lines.push(`Bundle ID: ${sig.bundleID}`)
  if (sig?.url) lines.push(`URL: ${sig.url}`)

  if (opts.existingProjects.length) {
    lines.push(
      'Existing project folders (optional — match ONLY if the same product/workspace as the image; never pick People or Artwork just because they are listed): ' +
        opts.existingProjects.slice(0, 40).join(', ')
    )
  }

  lines.push(...preferenceLines(opts.learned, opts.organizingStyle))

  if (opts.ocrText.trim()) {
    lines.push('OCR (secondary — trust the image over this):\n' + opts.ocrText.slice(0, 3000))
  } else {
    lines.push('OCR text: (none detected)')
  }

  return lines.join('\n')
}

export function parseOrganizeJson(text: string): VisionOrganizeResult | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  let json: Record<string, unknown> | null = null
  try {
    json = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (match) {
      try {
        json = JSON.parse(match[0]) as Record<string, unknown>
      } catch {
        return null
      }
    }
  }
  if (!json) return null

  const recommendDiscard =
    json.recommendDiscard === true
      ? {
          reason:
            typeof json.discardReason === 'string' && json.discardReason.trim()
              ? json.discardReason.trim().slice(0, 180)
              : 'This capture looks accidental or poorly framed.'
        }
      : undefined

  const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
  const project = str(json.suggestedProject) ?? str(json.project)
  const name = str(json.suggestedName) ?? str(json.name)
  if (!project && !name && !recommendDiscard) return null

  let confidence = 0.7
  if (typeof json.confidence === 'number') confidence = json.confidence
  else if (typeof json.confidence === 'string') {
    const n = Number(json.confidence)
    if (Number.isFinite(n)) confidence = n
  }

  return {
    name,
    project,
    confidence: Math.min(Math.max(confidence, 0), 1),
    rationale: str(json.rationale) ?? undefined,
    recommendDiscard,
    projectRecommendations: Array.isArray(json.projectRecommendations)
      ? json.projectRecommendations.filter((r) => r && typeof r === 'object')
      : undefined
  }
}
