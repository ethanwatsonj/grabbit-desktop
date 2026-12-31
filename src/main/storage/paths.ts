import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import { coverFileName } from './covers'

/** Match Swift app Application Support folder name for migration. */
export const APP_SUPPORT_NAME = 'Grabbit'

export function appSupportDir(): string {
  const dir = path.join(app.getPath('appData'), APP_SUPPORT_NAME)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function recentsDir(): string {
  const dir = path.join(appSupportDir(), 'recents')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function destinationMirrorPath(): string {
  return path.join(appSupportDir(), 'destinationFolderPath.txt')
}

export function thumbsDir(): string {
  const dir = path.join(recentsDir(), 'thumbs')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Pictures as they were before their first edit in the annotator. Versions in between are not
 * kept. Never cleared.
 */
export function originalsDir(): string {
  return path.join(appSupportDir(), 'Originals')
}

/** New captures that could not be written to the library. Never cleared. */
export function unsavedDir(): string {
  const dir = path.join(appSupportDir(), 'Unsaved Captures')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Where the cover for the file at `filePath` is kept. See coverFileName. */
export function coverPathFor(filePath: string): string {
  return path.join(thumbsDir(), coverFileName(filePath))
}

export function formatCaptureFilename(
  kind: 'screenshot' | 'recording' | 'audio',
  date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  const ext = kind === 'screenshot' ? 'png' : kind === 'audio' ? 'm4a' : 'webm'
  return `Grabbit ${stamp}.${ext}`
}
