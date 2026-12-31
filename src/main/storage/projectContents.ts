/** What a project folder holds besides the captures Grabbit shows in it. Only ever reads. */
import fs from 'fs'
import path from 'path'
import { isVisualFile } from '../../shared/mediaFiles'
import type { ProjectContents } from '../../shared/types'
import { resolveDestination } from './destination'
import { listProjectFolders } from './libraryBrowser'

/** Folders that Finder shows as one file. */
const PACKAGE_EXTS: ReadonlySet<string> = new Set([
  '.app',
  '.band',
  '.fcpbundle',
  '.imovielibrary',
  '.key',
  '.logicx',
  '.numbers',
  '.pages',
  '.photoslibrary',
  '.playground',
  '.rtfd',
  '.xcodeproj',
  '.xcworkspace'
])

/** Finder's own files. Custom folder icons are called "Icon" and a return character. */
function isHidden(name: string): boolean {
  return name.startsWith('.') || name === 'Icon\r'
}

export function readProjectContents(projectDir: string): ProjectContents {
  const contents: ProjectContents = { otherFiles: 0, subfolders: 0, subfolderCaptures: 0 }
  const walk = (dir: string, subfolder: string | null): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    const folders: string[] = []
    for (const entry of entries) {
      if (isHidden(entry.name)) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && !PACKAGE_EXTS.has(path.extname(entry.name).toLowerCase())) {
        folders.push(full)
        if (!subfolder) {
          contents.subfolders++
          contents.subfolderPath ??= full
        }
      } else if (entry.isFile() && isVisualFile(entry.name)) {
        if (!subfolder) continue
        contents.subfolderCaptures++
      } else {
        contents.otherFiles++
        contents.otherFilePath ??= full
      }
    }
    // After the files, so that Show in Finder prefers one that is not in a subfolder.
    for (const full of folders) walk(full, subfolder ?? full)
  }
  walk(projectDir, null)
  return contents
}

/** By project name, as spelled on disk. */
export function listProjectContents(): Record<string, ProjectContents> {
  const root = resolveDestination()
  return Object.fromEntries(
    listProjectFolders().map((name) => [name, readProjectContents(path.join(root, name))])
  )
}
