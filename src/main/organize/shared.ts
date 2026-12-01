/**
 * Shared Tidy prompt + suggestion parsing for BYOK vision providers.
 */
import type { WindowSignature } from '../../shared/types'

export interface VisionOrganizeResult {
  name?: string | null
  project?: string | null
  confidence: number
  rationale?: string
}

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
  'tidy'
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
  'tidy'
])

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
 * (OCR / window / URL / app). Blocks random existing-folder picks like "SIMnet".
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
  // Allow compact forms (e.g. "Handwerk Center" vs "handwerkcenter")
  const compact = needle.replace(/[\s._-]+/g, '')
  if (compact.length >= 4 && hay.replace(/[\s._-]+/g, '').includes(compact)) return true
  return false
}

export function sanitized(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (PLACEHOLDER_VALUES.has(trimmed.toLowerCase())) return null
  if (REJECTED_LABELS.has(trimmed.toLowerCase())) return null
  if (isCatalogId(trimmed)) return null
  const cleaned = trimmed
    .split(/[:/\\]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('-')
  if (!cleaned) return null
  if (PLACEHOLDER_VALUES.has(cleaned.toLowerCase())) return null
  if (REJECTED_LABELS.has(cleaned.toLowerCase())) return null
  if (isCatalogId(cleaned)) return null
  return cleaned.slice(0, 120)
}

export function isStrongFilename(raw: string): boolean {
  const words = raw.trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return false
  if (REJECTED_LABELS.has(raw.trim().toLowerCase())) return false
  if (PLACEHOLDER_VALUES.has(raw.trim().toLowerCase())) return false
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
  let project = sanitized(input.project)
  const name = sanitized(input.name)
  const strongRename = name ? isStrongFilename(name) : false
  const signals = input.signals
  const artCatalog = artCatalogSignals(signals)

  if (project && signals) {
    const grounded =
      isProjectGrounded(project, signals) || nameMentionsProject(name, project)
    const isSpecial = SPECIAL_PROJECTS.has(project.toLowerCase())
    const inLibrary = (signals.existingProjects ?? []).some(
      (p) => p.trim().toLowerCase() === project!.toLowerCase()
    )

    if (!grounded && !isSpecial) {
      if (artCatalog) {
        // Painting / museum accession signal — never keep SIMnet-style attractors.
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

export function buildOrganizePrompt(opts: {
  windowInfo?: WindowSignature | null
  ocrText: string
  existingProjects: string[]
}): string {
  const lines: string[] = [
    `You help organize screenshots and screen recordings on macOS.
Look at the attached image first. OCR below is only a secondary hint.
Return JSON only with suggestedName, suggestedProject, and confidence.

suggestedProject (when clear):
- Name the product, client, brand, codebase, or workspace identity visible IN THE IMAGE.
- If the image shows a clear product brand (large logo, CLI welcome, product name + version), that brand IS the project — even when Captured app / Window title is Cursor, VS Code, Xcode, Terminal, or another host IDE.
- Prefer the ACTIVE / selected browser or app tab when that tab names the pictured product. Ignore inactive sibling tabs.
- Match an existing project folder ONLY when that same product/workspace is visibly the subject of the image. If unsure, propose a NEW name from the image or leave suggestedProject as "". Never default to an unrelated existing folder (SIMnet, Cursor, courseware, etc.).
- People project — ONLY when the image clearly shows real people: faces, portraits, video-call / meeting participants, or on-screen name overlays. Do NOT use People for product UIs, app directories, marketplaces, dashboards, code, company logos, or fine art.
- Artwork project — ONLY when the image is clearly a painting, drawing, sculpture, illustration, or other fine-art piece (including photos of art). suggestedProject MUST be "Artwork" (or an existing art-related folder that clearly means the same). Do NOT use Artwork for product UIs, IDE/browser chrome, or ordinary photos of real-world scenes that are not art.
- CRITICAL: If the pixels show a painting/drawing/sculpture, NEVER assign a software, course, or product folder from the existing list — use "Artwork".
- Never use sidebar/nav chrome or host IDE chrome (Agents, Chat Session, New Chat) as the project when the pixels show a different product.
- Never use OCR inventory/accession/catalog IDs (e.g. DP233702, ap08.237.3) as suggestedProject or suggestedName. Empty string is allowed when unclear.

suggestedName (filename, no extension):
- Describe what is VISIBLE in the image (content / how-to / panel), not host IDE chrome when that chrome is not the subject.
- Short descriptive name: product/workspace context plus the main panel, selection, or subject (about 3–7 words, Title Case).
- Artwork captures: describe the depicted scene or subject (e.g. "Storm Shipwreck Survivors On Rocks"), not artist catalog codes, accession numbers, museum labels, or page chrome.
- MUST differ from suggestedProject when both are filled. Never copy only one OCR line.
- Leave fields empty only when the capture is truly unusable.

Example for a painting of a stormy shipwreck:
suggestedProject = "Artwork"
suggestedName = "Storm Shipwreck Survivors On Rocks"`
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

  const scrubbed = scrubOrganizeFields({
    project: (json.suggestedProject as string | undefined) ?? (json.project as string | undefined),
    name: (json.suggestedName as string | undefined) ?? (json.name as string | undefined)
  })
  if (!scrubbed) return null

  let confidence = 0.7
  if (typeof json.confidence === 'number') confidence = json.confidence
  else if (typeof json.confidence === 'string') {
    const n = Number(json.confidence)
    if (Number.isFinite(n)) confidence = n
  }

  return {
    name: scrubbed.name,
    project: scrubbed.project,
    confidence: Math.min(Math.max(confidence, 0), 1),
    rationale: typeof json.rationale === 'string' ? json.rationale : undefined
  }
}

export function mimeForPath(filePath: string): string {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  return 'image/png'
}
