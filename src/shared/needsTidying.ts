import type { CaptureRecord } from './types'

/**
 * Auto-generated capture basenames that still need a real name.
 * - Grabbit / legacy Screenshot: `Name YYYY-MM-DD HH-MM-SS` (+ optional uniqueness suffix)
 * - macOS Screenshot / Screen Recording: `… YYYY-MM-DD at H.MM.SS AM|PM`
 *   (narrow no-break space before AM/PM is common on recent macOS)
 */
const DEFAULT_CAPTURE_NAME =
  /^(Grabbit|Screenshot|Snipsnap) \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}( \d+)?$/i
const MACOS_CAPTURE_NAME =
  /^(Screenshot|Screen Recording) \d{4}-\d{2}-\d{2} at \d{1,2}\.\d{2}\.\d{2}[\s\u00a0\u202f]*(AM|PM)$/i

export function isDefaultCaptureName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return true
  return DEFAULT_CAPTURE_NAME.test(trimmed) || MACOS_CAPTURE_NAME.test(trimmed)
}

/**
 * No project, or still on an auto-generated capture name — mirrors
 * `LibraryEntry.needsTidying` on Grabbit-iOS.
 */
export function needsTidying(entry: CaptureRecord): boolean {
  const noProject = !(entry.projectTag?.trim() ?? '')
  const name = entry.displayName?.trim() || ''
  return noProject || isDefaultCaptureName(name)
}
