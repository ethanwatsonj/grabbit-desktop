/** Below this length, four characters would give away too much of the key. */
const MIN_KEY_LENGTH_FOR_HINT = 12

/** Last 4 characters of an API key, the only part of it the renderer may see. */
export function keyHint(key: string | null | undefined): string | null {
  const trimmed = key?.trim() ?? ''
  return trimmed.length >= MIN_KEY_LENGTH_FOR_HINT ? trimmed.slice(-4) : null
}
