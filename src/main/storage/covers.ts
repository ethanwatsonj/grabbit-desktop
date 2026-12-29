/** Which cover image belongs to which capture. No Electron, so it can be tested. */
import crypto from 'crypto'
import fs from 'fs'

/**
 * Cover filename for the file at `filePath` right now. The folder is part of it, so
 * same-named files in different projects don't share a cover. Size and modified time are
 * too, so a new file at a path that was used before doesn't pick up the old cover.
 * After a rename or move, the manifest still points at the cover made earlier.
 */
export function coverFileName(filePath: string): string {
  let version = ''
  try {
    const stat = fs.statSync(filePath)
    version = `${stat.size}|${Math.round(stat.mtimeMs)}`
  } catch {
    /* missing file: the path alone still gives a stable name */
  }
  return `${crypto.createHash('sha1').update(`${filePath}|${version}`).digest('hex')}.png`
}

/**
 * Covers used to be named after the capture alone, so captures could end up sharing one.
 * There is no telling whose picture it is: forget it for all of them, and each gets its
 * own again. Returns null when nothing is shared.
 */
export function dropSharedCovers<T extends { thumbnailPath?: string }>(items: T[]): T[] | null {
  const uses = new Map<string, number>()
  // Mac disks normally ignore letter case, so "Image.png" and "image.png" are one file.
  const key = (p: string): string => p.toLowerCase()
  for (const { thumbnailPath: p } of items) if (p) uses.set(key(p), (uses.get(key(p)) ?? 0) + 1)
  const isShared = (p?: string): boolean => Boolean(p && (uses.get(key(p)) ?? 0) > 1)
  if (!items.some((item) => isShared(item.thumbnailPath))) return null
  return items.map((item) =>
    isShared(item.thumbnailPath) ? { ...item, thumbnailPath: undefined } : item
  )
}
