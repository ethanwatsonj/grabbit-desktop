import type { CaptureRecord } from './types'

/**
 * Auto-generated capture basenames that still need a real name.
 * - Grabbit / legacy Screenshot: `Name YYYY-MM-DD HH-MM-SS` (+ optional uniqueness suffix)
 * - macOS Screenshot / Screen Recording: `… YYYY-MM-DD at H.MM.SS AM|PM`
 *   (narrow no-break space before AM/PM is common on recent macOS; no AM/PM with a
 *   24-hour clock; ` (2)` for a second display, ` 2` for a copy)
 */
const DEFAULT_CAPTURE_NAME =
  /^(Grabbit|Screenshot|Snipsnap) \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}( \d+)?$/i
const MACOS_CAPTURE_NAME =
  /^(Screenshot|Screen ?Shot|Screen Recording) \d{4}-\d{2}-\d{2} at \d{1,2}\.\d{2}\.\d{2}([\s\u00a0\u202f]*(AM|PM))?( \(\d+\)| \d+| copy( \d+)?)?$/i

/** UUID (bare or prefixed, e.g. Import-943DAC65-…). */
const UUID_IN_NAME =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
/** Long hex digests used as download / blob ids. */
const HEX_HASH_NAME = /^[0-9a-f]{16,}$/i

export function isDefaultCaptureName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return true
  return DEFAULT_CAPTURE_NAME.test(trimmed) || MACOS_CAPTURE_NAME.test(trimmed)
}

/**
 * Machine / CDN / inventory basenames that are clearly not human titles —
 * e.g. Medium `1*Mew…`, Import-UUID, DP233702. Having a project must not
 * clear rename tidy for these.
 */
export function isOpaqueMachineName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  // Medium / CDN download ids often embed `*` (e.g. 1*MewJDvuul1OKYvNlRlVHFA).
  if (trimmed.includes('*')) return true
  if (UUID_IN_NAME.test(trimmed)) return true
  if (HEX_HASH_NAME.test(trimmed)) return true
  // Museum / catalog accession-style tokens (no spaces): DP233702.
  if (/\s/.test(trimmed)) return false
  if (trimmed.length < 5 || trimmed.length > 24) return false
  if (!/[A-Za-z]/.test(trimmed) || !/\d/.test(trimmed)) return false
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)) return false
  return (trimmed.match(/\d/g) ?? []).length >= 3
}

/** True when the basename should still get a rename suggestion. */
export function needsRename(name: string): boolean {
  return isDefaultCaptureName(name) || isOpaqueMachineName(name)
}

/**
 * No project, or still on an auto-generated / opaque capture name — mirrors
 * `LibraryEntry.needsTidying` on Grabbit-iOS.
 */
export function needsTidying(entry: CaptureRecord): boolean {
  const noProject = !(entry.projectTag?.trim() ?? '')
  const name = entry.displayName?.trim() || ''
  return noProject || needsRename(name)
}
