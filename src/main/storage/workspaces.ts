/** Connected folders. Grabbit works in one at a time: the destination folder. */
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { Workspace } from '../../shared/types'
import { defaultDestination, resolveDestination } from './destination'
import { appSupportDir } from './paths'
import {
  getSettings,
  getWorkspaceFolders,
  getWorkspaceStyle,
  setSettings,
  setWorkspaceFolders,
  setWorkspaceStyle
} from './settings'
import {
  adoptLegacyState,
  mergeFolders,
  workspaceStateDir,
  type WorkspaceFileName
} from './workspaceState'

/** The folder in use right now, as an id for state that belongs to it. */
export function currentWorkspace(): string {
  return path.resolve(resolveDestination())
}

export function workspaceFile(name: WorkspaceFileName, root = currentWorkspace()): string {
  const dir = workspaceStateDir(appSupportDir(), root)
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}

/** The folder the user chose, even while its disk is disconnected. */
export function chosenWorkspace(): string {
  return path.resolve(getSettings().destinationFolder ?? defaultDestination())
}

/** Run at launch, before anything reads per-folder state. */
export function prepareWorkspaces(): void {
  try {
    adoptLegacyState(appSupportDir(), chosenWorkspace())
  } catch (err) {
    console.warn('[grabbit] could not carry over folder state', err)
  }
}

function connectedFolders(): string[] {
  const saved = getWorkspaceFolders()
  const active = chosenWorkspace()
  return saved.some((p) => path.resolve(p) === active)
    ? mergeFolders(saved)
    : mergeFolders([active], saved)
}

function isFolder(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function withTilde(p: string): string {
  const home = os.homedir()
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p
}

export function listWorkspaces(): Workspace[] {
  const active = chosenWorkspace()
  return connectedFolders().map((p) => ({
    path: p,
    name: path.basename(p) || p,
    displayPath: withTilde(p),
    active: p === active,
    available: isFolder(p)
  }))
}

/** Adds folders to the list. The folder in use stays in use. */
export function connectWorkspaces(paths: string[]): void {
  // Pin the default, so it stays put in the list once another folder is in use.
  if (!getSettings().destinationFolder) setSettings({ destinationFolder: chosenWorkspace() })
  setWorkspaceFolders(mergeFolders(connectedFolders(), paths.filter(isFolder)))
}

/** False when the folder is not connected or can't be found. */
export function switchWorkspace(target: string): boolean {
  const next = path.resolve(target)
  const folders = connectedFolders()
  const active = chosenWorkspace()
  if (!folders.includes(next) || !isFolder(next)) return false
  if (next === active) return true
  setWorkspaceFolders(folders)
  // The organize style describes one folder's habits, and Tidy follows it.
  const { organizingStyle, organizingStyleUpdatedAt, organizingStyleProvider } = getSettings()
  setWorkspaceStyle(active, { organizingStyle, organizingStyleUpdatedAt, organizingStyleProvider })
  setSettings({ destinationFolder: next, ...getWorkspaceStyle(next) })
  return true
}

/** Forgets a folder that is not in use. Its files and saved state are left alone. */
export function removeWorkspace(target: string): void {
  const gone = path.resolve(target)
  if (gone === chosenWorkspace()) return
  setWorkspaceFolders(connectedFolders().filter((p) => p !== gone))
}
