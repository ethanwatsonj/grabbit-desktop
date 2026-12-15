/**
 * Drop leading/trailing junk models paste onto folder and file labels.
 * `• Getting Started` and `° Personal` both become the plain name.
 */
const NUMBERED_MARKER = /^\d+[.)]\s*/

/** Degree signs, bullets, and similar marks models use as fake list prefixes. */
const MARK_CODES = new Set([
  0x00aa, 0x00b0, 0x00b7, 0x00ba, 0x02da, 0x2022, 0x2023, 0x2043, 0x2219,
  0x25aa, 0x25a0, 0x25cb, 0x25cf, 0x25e6
])

function isAsciiWord(ch: string): boolean {
  return /[A-Za-z0-9]/.test(ch)
}

function isEdgeJunk(ch: string, trailing: boolean): boolean {
  if (!ch || isAsciiWord(ch) || /\s/.test(ch)) return false
  if (trailing && (ch === '+' || ch === '#')) return false
  const code = ch.codePointAt(0) ?? 0
  if (MARK_CODES.has(code)) return true
  if (code < 0x80) return true
  // Keep letters and digits outside ASCII, including accented and CJK text.
  if (ch.toLocaleLowerCase() !== ch.toLocaleUpperCase()) return false
  if (
    (code >= 0x00c0 && code <= 0x024f) ||
    (code >= 0x0370 && code <= 0x1fff && !(code >= 0x2000 && code <= 0x206f)) ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff)
  ) {
    return false
  }
  return true
}

function stripEdges(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && isEdgeJunk(text[start], false)) start += 1
  while (end > start && isEdgeJunk(text[end - 1], true)) end -= 1
  return text.slice(start, end).trim()
}

export function stripLeadingListMarker(raw: string): string {
  let text = raw.trim()
  let prev = ''
  while (text && text !== prev) {
    prev = text
    text = stripEdges(text.replace(NUMBERED_MARKER, ''))
  }
  return text
}
