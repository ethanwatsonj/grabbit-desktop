/**
 * Recognize files and folders that were moved or renamed outside Grabbit, also while it was
 * not running. macOS keeps a file's number and creation time when it moves, so the same pair
 * at another path is the same file. No Electron, so it can be tested.
 */
import type { Stats } from 'fs'

/** Path to file key. */
export type FileKeys = Record<string, string>

export interface FileMove {
  from: string
  to: string
}

export function fileKey(stat: Pick<Stats, 'ino' | 'birthtimeMs'>): string {
  return `${stat.ino}:${Math.round(stat.birthtimeMs)}`
}

/** Each key to its path. Left out when several paths share it, because then it proves nothing. */
function pathsByKey(keys: FileKeys): Map<string, string | null> {
  const paths = new Map<string, string | null>()
  for (const [p, key] of Object.entries(keys)) paths.set(key, paths.has(key) ? null : p)
  return paths
}

/** Files that left one path and are now at a path that was not in use before. */
export function findMoves(before: FileKeys, after: FileKeys): FileMove[] {
  const old = pathsByKey(before)
  const moves: FileMove[] = []
  for (const [key, to] of pathsByKey(after)) {
    const from = old.get(key)
    if (!from || !to || from in after || to in before) continue
    moves.push({ from, to })
  }
  return moves
}
