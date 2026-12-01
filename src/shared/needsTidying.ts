import type { CaptureRecord } from './types'

/** Default Grabbit / Screenshot timestamp names (optional uniqueness suffix). */
const DEFAULT_CAPTURE_NAME =
  /^(Grabbit|Screenshot) \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}( \d+)?$/

export function isDefaultCaptureName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return true
  return DEFAULT_CAPTURE_NAME.test(trimmed)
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
