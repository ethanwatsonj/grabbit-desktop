/**
 * The only place that may move, copy, overwrite or remove files. Grabbit must never lose
 * one: nothing here replaces a file that is in the way, and nothing here deletes a
 * capture. Trashing is in history.ts. tests/noFileLoss.test.ts fails if other code calls
 * these fs functions itself. No Electron, so it can be tested.
 */
import { createHash, randomUUID } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { isInsideFolder } from './workspaceState'

/**
 * Grabbit's own temp files all start with this. Only these are ever deleted, and the backup
 * replaceKeepingOriginal makes for one write.
 */
export const TEMP_PREFIX = 'grabbit-'

/** What to write: bytes, or another file's content. */
export type NewContent = Buffer | { file: string }

/** In the folder of kept originals. See readEdits. */
const EDITS_FILE = 'edits.json'

/** True when something is at `p`, even a broken link. If that can't be checked, assume so. */
export function isTaken(p: string): boolean {
  try {
    fs.lstatSync(p)
    return true
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code !== 'ENOENT' && code !== 'ENOTDIR'
  }
}

function isSameEntry(a: string, b: string): boolean {
  try {
    const x = fs.lstatSync(a, { bigint: true })
    const y = fs.lstatSync(b, { bigint: true })
    return x.dev === y.dev && x.ino === y.ino
  } catch {
    return false
  }
}

/** Same name apart from letter case, and really the same file on this disk. */
export function isCaseChange(from: string, to: string): boolean {
  return from !== to && from.toLowerCase() === to.toLowerCase() && isSameEntry(from, to)
}

/** An unused path in `dir`: `basename`, or the same name with a number added. */
export function uniquePathInDir(dir: string, basename: string): string {
  const { name, ext } = path.parse(basename)
  for (let i = 1; i < 10_000; i++) {
    const candidate = path.join(dir, i === 1 ? basename : `${name} ${i}${ext}`)
    if (!isTaken(candidate)) return candidate
  }
  throw new Error(`No free name for ${basename} in ${dir}`)
}

/** Move or rename. Refuses when something else is already at `to`. */
export function moveFile(from: string, to: string): void {
  if (isTaken(to) && !isCaseChange(from, to)) throw new Error(`Already exists: ${to}`)
  fs.renameSync(from, to)
}

/** Copy to a path that is not in use, and check that all of it arrived. */
export function copyToNewFile(from: string, to: string): void {
  const { size } = fs.statSync(from)
  // FICLONE: on a Mac disk the copy shares its data with the original until one changes.
  fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE)
  const copied = fs.statSync(to).size
  if (copied !== size) throw new Error(`Only copied ${copied} of ${size} bytes to ${to}`)
}

/** Write a file that must not exist yet. */
export function writeNewFile(to: string, data: Buffer): void {
  fs.writeFileSync(to, data, { flag: 'wx' })
}

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

/** Videos can be bigger than memory, so files are read in parts. */
function readParts(filePath: string, onPart: (part: Buffer) => void): void {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buffer = Buffer.allocUnsafe(4 * 1024 * 1024)
    for (;;) {
      const length = fs.readSync(fd, buffer, 0, buffer.length, null)
      if (length === 0) return
      onPart(buffer.subarray(0, length))
    }
  } finally {
    fs.closeSync(fd)
  }
}

function hashFile(filePath: string): string {
  const hash = createHash('sha256')
  readParts(filePath, (part) => hash.update(part))
  return hash.digest('hex')
}

/** Write over a file in place, so it keeps its Finder tags. */
function overwrite(filePath: string, content: NewContent): void {
  if (Buffer.isBuffer(content)) {
    fs.writeFileSync(filePath, content)
    return
  }
  const fd = fs.openSync(filePath, 'w')
  try {
    readParts(content.file, (part) => {
      for (let done = 0; done < part.length; ) done += fs.writeSync(fd, part, done)
    })
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Which edited files already have their original kept: the sha256 of the bytes Grabbit last
 * wrote, to the original's name in `keepDir`. By content, because files get renamed and moved.
 */
function readEdits(keepDir: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(keepDir, EDITS_FILE), 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(([, name]) => typeof name === 'string' && name !== '')
    )
  } catch {
    // Missing or damaged. The next save of each file keeps one more copy, so nothing is lost.
    return {}
  }
}

/** The kept original of a file whose content has this hash, if there surely is one. */
function keptOriginal(edits: Record<string, string>, hash: string, keepDir: string): string | null {
  const name = edits[hash]
  if (!name || name !== path.basename(name) || name === EDITS_FILE) return null
  const kept = path.join(keepDir, name)
  try {
    return fs.lstatSync(kept).isFile() ? kept : null
  } catch {
    return null
  }
}

/** Point the ledger at a file's new content. If that fails, the next save keeps one more copy. */
function recordEdit(keepDir: string, oldHash: string, newHash: string, kept: string): void {
  try {
    const { [oldHash]: _replaced, ...others } = readEdits(keepDir)
    const edits = { ...others, [newHash]: path.basename(kept) }
    writeStateFile(path.join(keepDir, EDITS_FILE), JSON.stringify(edits, null, 2))
  } catch (err) {
    console.error('[grabbit] could not record which original is kept', err)
  }
}

/** Copy `filePath` into `keepDir`, and check that the copy has the content hashed before. */
function keepCopy(filePath: string, hash: string, keepDir: string, basename: string): string {
  const copy = uniquePathInDir(keepDir, basename)
  copyToNewFile(filePath, copy)
  if (hashFile(copy) !== hash) throw new Error(`Changed while copying: ${filePath}`)
  return copy
}

/**
 * Replace one of the user's files, keeping only its original (in `keepDir`) and the new
 * version. Content Grabbit did not write itself counts as an original. Returns the original.
 */
export function replaceKeepingOriginal(
  filePath: string,
  content: NewContent,
  keepDir: string
): string {
  const size = Buffer.isBuffer(content) ? content.length : fs.statSync(content.file).size
  if (size === 0) throw new Error(`Refusing to empty ${filePath}`)
  const newHash = Buffer.isBuffer(content) ? sha256(content) : hashFile(content.file)
  fs.mkdirSync(keepDir, { recursive: true })
  const currentHash = hashFile(filePath)
  const base = path.basename(filePath)

  const alreadyKept = keptOriginal(readEdits(keepDir), currentHash, keepDir)
  // On a first save the original is the backup. After that, hold one just for this write.
  const backup = keepCopy(filePath, currentHash, keepDir, alreadyKept ? `Backup of ${base}` : base)
  const kept = alreadyKept ?? backup
  try {
    overwrite(filePath, content)
    if (hashFile(filePath) !== newHash) throw new Error(`Not fully saved: ${filePath}`)
  } catch (err) {
    // For example a full disk, which can leave half a file. The backup stays, to be safe.
    fs.copyFileSync(backup, filePath)
    // So that trying again does not keep the same original twice.
    if (!alreadyKept) recordEdit(keepDir, currentHash, currentHash, kept)
    throw err
  }
  recordEdit(keepDir, currentHash, newHash, kept)
  if (alreadyKept) {
    try {
      fs.unlinkSync(backup)
    } catch {
      /* one copy too many, which is harmless */
    }
  }
  return kept
}

/** Replace one of Grabbit's own state files in one step, so a crash can't leave half of it. */
export function writeStateFile(filePath: string, data: string): void {
  const partial = `${filePath}.${randomUUID()}.partial`
  fs.writeFileSync(partial, data, 'utf8')
  fs.renameSync(partial, filePath)
}

/** Copy a picture over a cover. Covers are made from captures, and live in `coversDir`. */
export function copyCover(from: string, coverPath: string, coversDir: string): void {
  if (!isInsideFolder(coversDir, coverPath)) throw new Error(`Not a cover: ${coverPath}`)
  fs.copyFileSync(from, coverPath)
}

/** Delete a temp file Grabbit made. Does nothing for any other path. */
export function discardTempFile(filePath: string): void {
  if (path.dirname(path.resolve(filePath)) !== path.resolve(os.tmpdir())) return
  if (!path.basename(filePath).startsWith(TEMP_PREFIX)) return
  try {
    if (fs.lstatSync(filePath).isFile()) fs.unlinkSync(filePath)
  } catch {
    /* macOS clears temp files itself */
  }
}

/** Only things inside the library, or covers, may go to the Trash. Never the library itself. */
export function assertMayTrash(filePath: string, libraryRoot: string, coversDir: string): void {
  if (isInsideFolder(libraryRoot, filePath) || isInsideFolder(coversDir, filePath)) return
  throw new Error(`Refusing to move to Trash: ${filePath}`)
}

/**
 * Whether `name` is what macOS calls `originalPath` in the Trash: the same name, or with a
 * number or time added when that name was taken ("Shot 2.png", "Shot 6.40.12 PM.png").
 */
export function isTrashNameFor(originalPath: string, name: string): boolean {
  const { base, name: stem, ext } = path.parse(originalPath)
  if (name === base) return true
  if (!name.startsWith(stem) || !name.endsWith(ext)) return false
  const added = name.slice(stem.length, name.length - ext.length)
  return /^\s\d[\d.:]*(\s?[AP]M)?$/i.test(added)
}
