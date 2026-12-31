/** Which folders are connected, and where each one's state is kept. No Electron, so it can be tested. */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

/** Files that describe one folder's captures, so each connected folder has its own. */
type LegacyFileName = 'manifest.json' | 'toTidyQueue.json' | 'tidyFeedback.json'
export type WorkspaceFileName = LegacyFileName | 'imageContents.json' | 'files.json'

/** Before folders could be switched, there was one of each. */
const LEGACY_FILES: Record<LegacyFileName, string> = {
  'manifest.json': 'recents/manifest.json',
  'toTidyQueue.json': 'toTidyQueue.json',
  'tidyFeedback.json': 'tidyFeedback.json'
}

export function workspaceStateDir(supportDir: string, root: string): string {
  const id = crypto.createHash('sha1').update(path.resolve(root)).digest('hex').slice(0, 16)
  return path.join(supportDir, 'workspaces', id)
}

/**
 * Give the state saved before workspaces existed to the folder that was in use.
 * Copies, so an older Grabbit still finds its files. Runs once.
 */
export function adoptLegacyState(supportDir: string, root: string): void {
  const base = path.join(supportDir, 'workspaces')
  if (fs.existsSync(base)) return
  // Build it aside, so a failure part-way is retried at the next launch.
  const staging = path.join(supportDir, 'workspaces.partial')
  fs.rmSync(staging, { recursive: true, force: true })
  const dir = path.join(staging, path.basename(workspaceStateDir(supportDir, root)))
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, legacy] of Object.entries(LEGACY_FILES)) {
    const from = path.join(supportDir, legacy)
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, name))
  }
  fs.renameSync(staging, base)
}

/** Connected folders in the order they were added, without repeats. */
export function mergeFolders(...lists: string[][]): string[] {
  return Array.from(new Set(lists.flat().filter(Boolean).map((p) => path.resolve(p))))
}

export function isInsideFolder(root: string, filePath: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(filePath))
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}
