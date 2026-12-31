/** Files that land in the folder from outside Grabbit, such as macOS screenshots. */
import fs from 'fs'

/** No write for this long means macOS, or a copy, is done with the file. */
const QUIET_MS = 1000
/** An empty file may be one that is about to be filled. After this long, it is just empty. */
const EMPTY_GRACE_MS = 60_000

/** True while the file looks half-written: reading it now would show a broken picture. */
export function isStillArriving(filePath: string, now = Date.now()): boolean {
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch {
    return false
  }
  // A copy can carry over an old modification date, but not an old change date.
  const age = now - Math.max(stat.mtimeMs, stat.ctimeMs)
  if (age < 0) return false // dated in the future: waiting would not help
  return age < (stat.size === 0 ? EMPTY_GRACE_MS : QUIET_MS)
}
