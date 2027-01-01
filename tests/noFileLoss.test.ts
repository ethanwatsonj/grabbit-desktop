/** Grabbit must never lose a file. Runs the real library code on throwaway folders. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { shell } from 'electron'
import { mergedMessage } from '../src/shared/projectContents'
import {
  deleteCapture,
  deleteProject,
  importImageFiles,
  listCaptures,
  mergeProjects,
  moveCaptureToProject,
  renameCaptureFile,
  renameProject,
  restoreCapture
} from '../src/main/storage/history'
import { stableId } from '../src/main/storage/libraryBrowser'
import { originalsDir, thumbsDir } from '../src/main/storage/paths'
import {
  assertMayTrash,
  copyToNewFile,
  discardTempFile,
  isTrashNameFor,
  moveFile,
  replaceKeepingOriginal
} from '../src/main/storage/safeFiles'
import { setSettings } from '../src/main/storage/settings'

const realHome = os.homedir()
const sandboxes: string[] = []
let sandbox = ''
let library = ''
let trash = ''

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-test-'))
  sandboxes.push(sandbox)
  library = path.join(sandbox, 'Library')
  trash = path.join(sandbox, '.Trash')
  fs.mkdirSync(library)
  fs.mkdirSync(trash)
  process.env.GRABBIT_TEST_DIR = sandbox
  // The code looks for the Trash in the home folder, and scripts Finder as a last resort.
  process.env.HOME = sandbox
  process.env.PATH = ''
  assert.notEqual(os.homedir(), realHome)
  setSettings({ destinationFolder: library })
})

after(() => {
  for (const dir of sandboxes) fs.rmSync(dir, { recursive: true, force: true })
})

function put(relative: string, content = relative): string {
  const file = path.join(library, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  return file
}

/** Contents of every file under `dir`. */
function contents(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) return contents(full)
      return e.isFile() && e.name !== '.DS_Store' ? [fs.readFileSync(full, 'utf8')] : []
    })
    .sort()
}

const read = (relative: string): string => fs.readFileSync(path.join(library, relative), 'utf8')

test('renaming or moving onto a used name keeps both files', () => {
  const a = put('One/a.png')
  put('One/b.png')
  put('Two/b.png')
  const renamed = renameCaptureFile(stableId(a), 'b')
  assert.equal(path.basename(renamed!.path), 'b 2.png')
  const moved = moveCaptureToProject(stableId(path.join(library, 'One/b.png')), 'Two')
  assert.equal(path.basename(moved!.path), 'b 2.png')
  assert.deepEqual(contents(library), ['One/a.png', 'One/b.png', 'Two/b.png'])
})

test('a rename can not hide a file', () => {
  const renamed = renameCaptureFile(stableId(put('a.png')), '..secret')
  assert.equal(path.basename(renamed!.path), 'secret.png')
  assert.equal(listCaptures().length, 1)
})

test('a file can not be moved out of the library', () => {
  const file = put('a.png')
  moveCaptureToProject(stableId(file), '../../outside')
  assert.deepEqual(contents(library), ['a.png'])
  assert.equal(moveCaptureToProject(stableId(file), '..'), undefined)
})

test('merging keeps every file, hidden ones and links too, and trashes only the empty folder', async () => {
  put('From/a.png')
  put('From/.hidden')
  put('From/notes.txt')
  put('From/sub/.deep')
  put('From/1/2/3/4/5/6/7/8/9/10/deep.png')
  put('From/.DS_Store')
  put('Into/a.png')
  fs.symlinkSync('/nowhere', path.join(library, 'From/link'))
  const before = contents(library)
  assert.equal((await mergeProjects('From', 'Into')).ok, true)
  assert.deepEqual(contents(path.join(library, 'Into')), before)
  assert.ok(fs.lstatSync(path.join(library, 'Into/link')).isSymbolicLink())
  assert.equal(fs.existsSync(path.join(library, 'From')), false)
  assert.deepEqual(contents(trash), [])
})

test('a project of only PDFs merges whole, and the chat says where everything went', async () => {
  for (const f of ['a.pdf', 'b.pdf', 'sub/c.pdf', '.DS_Store']) put(`Stanford AI/${f}`)
  put('Stanford/d.pdf')
  const before = contents(library)
  const result = await mergeProjects('Stanford AI', 'Stanford')
  assert.ok(result.ok)
  assert.deepEqual(contents(path.join(library, 'Stanford')), before)
  assert.ok(fs.statSync(path.join(trash, 'Stanford AI')).isDirectory())
  assert.equal(
    mergedMessage({ ...result, into: result.to }),
    'Merged “Stanford AI” into “Stanford”. 3 files are now in “Stanford”. ' +
      'The empty “Stanford AI” folder is in the Trash.'
  )
})

test('when the Trash refuses a merged folder, it stays and the chat says so', async (t) => {
  put('From/a.png')
  t.mock.method(shell, 'trashItem', async () => {
    throw new Error('no Trash here')
  })
  const result = await mergeProjects('From', 'Into')
  assert.ok(result.ok)
  assert.equal(result.folder, 'kept')
  assert.ok(fs.existsSync(path.join(library, 'From')))
  assert.equal(read('Into/a.png'), 'From/a.png')
  assert.match(mergedMessage({ ...result, into: result.to }), /could not be moved to the Trash/)
})

test('merging a folder with a link to itself changes nothing', async () => {
  put('From/a.png')
  fs.symlinkSync(path.join(library, 'From'), path.join(library, 'Link'))
  assert.equal((await mergeProjects('From', 'Link')).ok, false)
  assert.equal(read('From/a.png'), 'From/a.png')
})

test('a project folder is only ever found by its real name', async () => {
  put('A B/keep.png')
  put('A-B/keep.png')
  // Cleaned up, these names would be "A B" and "A-B".
  for (const name of ['A  B', 'A:B', 'A/B', '', '.', '..', '../Library']) await deleteProject(name)
  assert.equal(contents(library).length, 2)
  put('A:B/go.png')
  assert.equal((await deleteProject('A:B')).ok, true)
  assert.deepEqual(contents(library), ['A B/keep.png', 'A-B/keep.png'])
  assert.deepEqual(contents(trash), ['A:B/go.png'])
})

test('renaming a project onto another one is refused', () => {
  put('One/a.png')
  put('Two/a.png')
  assert.equal(renameProject('One', 'Two').ok, false)
  assert.deepEqual(contents(library), ['One/a.png', 'Two/a.png'])
})

test('deleting moves to the Trash, and undo brings back the same file', async () => {
  fs.writeFileSync(path.join(trash, 'a.png'), 'older a')
  fs.writeFileSync(path.join(trash, 'a 9.png'), 'unrelated')
  fs.utimesSync(path.join(trash, 'a 9.png'), new Date(), new Date(Date.now() + 60_000))
  const result = await deleteCapture(stableId(put('a.png')))
  assert.ok(result.ok)
  assert.deepEqual(contents(trash), ['a.png', 'older a', 'unrelated'])
  assert.ok(await restoreCapture({ record: result.record, trashPath: result.trashPath }))
  assert.equal(read('a.png'), 'a.png')
  assert.deepEqual(contents(trash), ['older a', 'unrelated'])
})

test('undo keeps a new file that took the name', async () => {
  const result = await deleteCapture(stableId(put('a.png', 'first')))
  assert.ok(result.ok)
  put('a.png', 'the second one')
  const back = await restoreCapture({ record: result.record, trashPath: result.trashPath })
  assert.equal(path.basename(back!.path), 'a 2.png')
  assert.deepEqual(contents(library), ['first', 'the second one'])
})

test('importing never replaces a file', () => {
  put('a.png', 'mine')
  const outside = path.join(sandbox, 'a.png')
  fs.writeFileSync(outside, 'theirs')
  importImageFiles([{ path: outside }, { name: 'a.png', bytes: new Uint8Array(Buffer.from('pasted')) }])
  assert.deepEqual(contents(library), ['mine', 'pasted', 'theirs'])
  assert.equal(fs.readFileSync(outside, 'utf8'), 'theirs')
})

/** Save an edit the way crop does. */
const edit = (file: string, content: string): string =>
  replaceKeepingOriginal(file, Buffer.from(content), originalsDir())

/** What is kept of edited pictures, without the list of which original belongs to which. */
function keptVersions(): string[] {
  const ledger = path.join(originalsDir(), 'edits.json')
  const list = fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8') : null
  return contents(originalsDir()).filter((content) => content !== list)
}

test('an edited picture keeps only its original and the current version', () => {
  const file = put('a.png', 'original')
  for (const content of ['edit 1', 'edit 2', 'edit 3']) edit(file, content)
  assert.equal(read('a.png'), 'edit 3')
  assert.deepEqual(keptVersions(), ['original'])
  assert.deepEqual(fs.readdirSync(originalsDir()).sort(), ['a.png', 'edits.json'])
})

test('a renamed and moved picture still has just the one original', () => {
  const file = put('One/a.png', 'original')
  edit(file, 'edit 1')
  const renamed = renameCaptureFile(stableId(file), 'b')!
  edit(renamed.path, 'edit 2')
  const moved = moveCaptureToProject(stableId(renamed.path), 'Two')!
  edit(moved.path, 'edit 3')
  assert.equal(read('Two/b.png'), 'edit 3')
  assert.deepEqual(keptVersions(), ['original'])

  // Another picture that takes over the old name has an original of its own.
  edit(put('One/a.png', 'another'), 'another edit')
  assert.deepEqual(keptVersions(), ['another', 'original'])
})

test('a picture changed outside Grabbit is kept too', () => {
  const file = put('a.png', 'original')
  edit(file, 'edit 1')
  fs.writeFileSync(file, 'from another app')
  edit(file, 'edit 2')
  edit(file, 'edit 3')
  assert.equal(read('a.png'), 'edit 3')
  assert.deepEqual(keptVersions(), ['from another app', 'original'])
})

test('pictures with the same content never lose an original', () => {
  const [a, b, c] = [put('a.png', 'same'), put('b.png', 'same'), put('c.png', 'different')]
  for (const file of [a, b, c]) edit(file, 'same edit')
  for (const file of [a, b, c]) edit(file, `last edit of ${path.basename(file)}`)
  const kept = keptVersions()
  assert.equal(kept.filter((content) => content === 'same').length, 2)
  assert.ok(kept.includes('different'))
})

test('a damaged list of edits, or a missing original, loses nothing', () => {
  const file = put('a.png', 'original')
  const ledger = path.join(originalsDir(), 'edits.json')
  let last = 'original'
  const expected = ['original']
  edit(file, (last = 'edit 0'))
  for (const [i, damage] of ['{ half a fi', '[]', 'null', '{"x":1}'].entries()) {
    fs.writeFileSync(ledger, damage)
    expected.push(last)
    edit(file, (last = `edit ${i + 1}`))
    assert.equal(read('a.png'), last)
    assert.deepEqual(keptVersions(), [...expected].sort(), damage)
  }
  // The list names an original that is gone: keep what there is now.
  const entries = JSON.parse(fs.readFileSync(ledger, 'utf8')) as Record<string, string>
  for (const hash of Object.keys(entries)) entries[hash] = 'gone.png'
  fs.writeFileSync(ledger, JSON.stringify(entries))
  edit(file, 'final')
  assert.deepEqual(keptVersions(), [...expected, last].sort())
})

test('a failed save leaves the current version and the original', (t) => {
  const file = put('a.png', 'original')
  const realWrite = fs.writeFileSync
  /** The disk fills up halfway through writing the picture. */
  const failToSave = (content: string): void => {
    const mock = t.mock.method(fs, 'writeFileSync', ((to, data, options) => {
      if (to !== file) return realWrite(to, data, options)
      realWrite(to, (data as Buffer).subarray(0, 3))
      throw new Error('disk full')
    }) as typeof fs.writeFileSync)
    assert.throws(() => edit(file, content), /disk full/)
    mock.mock.restore()
  }
  failToSave('edit 1')
  assert.equal(read('a.png'), 'original')
  assert.deepEqual(keptVersions(), ['original'])

  edit(file, 'edit 1')
  assert.deepEqual(keptVersions(), ['original'])
  failToSave('edit 2')
  assert.equal(read('a.png'), 'edit 1')
  // The backup stays after a failed save.
  assert.deepEqual(keptVersions(), ['edit 1', 'original'])

  // Restoring fails as well: the current version is still in the backup.
  const copy = t.mock.method(fs, 'copyFileSync', ((from, to, mode) => {
    if (to === file) throw new Error('still full')
    fs.writeFileSync(to, fs.readFileSync(from), { flag: mode ? 'wx' : 'w' })
  }) as typeof fs.copyFileSync)
  const write = t.mock.method(fs, 'writeFileSync', ((to, data, options) => {
    if (to !== file) return realWrite(to, data, options)
    realWrite(to, '')
    throw new Error('disk full')
  }) as typeof fs.writeFileSync)
  assert.throws(() => edit(file, 'edit 2'))
  write.mock.restore()
  copy.mock.restore()
  assert.deepEqual(keptVersions(), ['edit 1', 'edit 1', 'original'])
})

test('a trimmed video keeps only its original and the current version', () => {
  const file = put('clip.mov', 'original')
  const trimmed = path.join(sandbox, 'trimmed.mov')
  // More than one part, to check that parts are put back together in order.
  const big = Buffer.alloc(9 * 1024 * 1024, 'long video ')
  for (const content of [big, Buffer.from('shorter')]) {
    fs.writeFileSync(trimmed, content)
    replaceKeepingOriginal(file, { file: trimmed }, originalsDir())
    assert.ok(fs.readFileSync(file).equals(content))
    assert.deepEqual(keptVersions(), ['original'])
  }
  fs.writeFileSync(trimmed, '')
  assert.throws(() => replaceKeepingOriginal(file, { file: trimmed }, originalsDir()))
  assert.throws(() => replaceKeepingOriginal(file, { file: '/nowhere' }, originalsDir()))
  assert.equal(read('clip.mov'), 'shorter')
})

test('a picture is never emptied', () => {
  const file = put('a.png', 'original')
  assert.throws(() => edit(file, ''))
  edit(file, 'edit 1')
  assert.throws(() => edit(file, ''))
  assert.equal(read('a.png'), 'edit 1')
  assert.deepEqual(keptVersions(), ['original'])
})

test('a damaged library list is kept aside, not replaced', () => {
  renameCaptureFile(stableId(put('a.png')), 'b')
  const workspaces = path.join(sandbox, 'appData/Grabbit/workspaces')
  const dir = path.join(workspaces, fs.readdirSync(workspaces)[0])
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ half a fi')
  renameCaptureFile(stableId(path.join(library, 'b.png')), 'c')
  assert.equal(fs.readFileSync(path.join(dir, 'manifest.damaged.json'), 'utf8'), '{ half a fi')
})

test('the building blocks refuse to do harm', () => {
  const a = put('a.png')
  const b = put('b.png')
  assert.throws(() => moveFile(a, b))
  assert.throws(() => copyToNewFile(a, b))
  fs.symlinkSync('/nowhere', path.join(library, 'broken'))
  assert.throws(() => moveFile(a, path.join(library, 'broken')))

  for (const p of [library, sandbox, path.dirname(sandbox), '/', path.join(sandbox, 'other.png')]) {
    assert.throws(() => assertMayTrash(p, library, thumbsDir()), p)
  }
  assertMayTrash(a, library, thumbsDir())

  discardTempFile(a)
  const temp = path.join(os.tmpdir(), `not-ours-${path.basename(sandbox)}`)
  fs.writeFileSync(temp, '')
  sandboxes.push(temp)
  discardTempFile(temp)
  assert.ok(fs.existsSync(a) && fs.existsSync(temp))
})

test('only names macOS makes up are taken for the trashed file', () => {
  for (const name of ['Shot.png', 'Shot 2.png', 'Shot 6.40.12 PM.png', 'Shot 6.40.12\u202FPM.png']) {
    assert.ok(isTrashNameFor('/lib/Shot.png', name), name)
  }
  for (const name of ['Shot of cat.png', 'Shot 2.jpg', 'Shots.png']) {
    assert.equal(isTrashNameFor('/lib/Shot.png', name), false, name)
  }
})

/** Repeatable random numbers, so a failure can be run again. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >>> 8) % below
  }
}

test('no file is lost in thousands of random actions', async () => {
  for (let seed = 1; seed <= 20; seed++) {
    const root = path.join(library, `run ${seed}`)
    fs.mkdirSync(root)
    setSettings({ destinationFolder: root })
    fs.rmSync(trash, { recursive: true })
    fs.mkdirSync(trash)

    const random = randomFrom(seed)
    const pick = <T,>(list: readonly T[]): T => list[random(list.length)]
    const names = ['a', 'A', 'b', 'b 2', '.a', 'a/b', '..', ' ', 'x:y', 'x-y'] as const
    const projects = ['One', 'one', 'Two', 'A B', 'A  B', 'x:y', 'x-y', '..', '.', '', 'New'] as const
    const files = ['a.png', 'b.png', '.hidden', 'notes.txt', 'clip.mov']
    const known: string[] = []
    const inTrash = new Set<string>()
    const undo: Array<Parameters<typeof restoreCapture>[0]> = []

    for (const project of ['', 'One', 'Two', 'A B', 'A  B', 'x:y', 'x-y', 'Two/sub']) {
      for (const name of files) {
        const relative = path.join(`run ${seed}`, project, name)
        put(relative)
        known.push(relative)
      }
    }

    for (let step = 0; step < 100; step++) {
      const captures = listCaptures()
      const id = captures.length ? pick(captures).id : 'none'
      const action = pick([
        'rename', 'move', 'merge', 'renameProject', 'trash', 'undo', 'import', 'trashProject'
      ] as const)
      const label = `seed ${seed}, step ${step}: ${action}`
      if (action === 'rename') renameCaptureFile(id, pick(names))
      if (action === 'move') moveCaptureToProject(id, pick(projects) || undefined)
      if (action === 'merge') await mergeProjects(pick(projects), pick(projects))
      if (action === 'renameProject') renameProject(pick(projects), pick(projects))
      if (action === 'trash') {
        const result = await deleteCapture(id)
        if (result.ok) undo.push({ record: result.record, trashPath: result.trashPath ?? '' })
      }
      if (action === 'undo' && undo.length) await restoreCapture(undo.pop()!)
      if (action === 'trashProject' && random(4) === 0) await deleteProject(pick(projects))
      if (action === 'import') {
        const source = path.join(sandbox, 'a.png')
        fs.writeFileSync(source, label)
        known.push(label)
        importImageFiles([{ path: source }])
      }

      const trashed = contents(trash)
      const inLibrary = contents(root)
      // Every file is still there, and once. A trashed file's cover goes to the Trash too.
      assert.deepEqual([...new Set([...inLibrary, ...trashed])].sort(), [...known].sort(), label)
      assert.equal(new Set(inLibrary).size, inLibrary.length, label)
      // Only the two actions that say Trash may put anything there.
      if (action !== 'trash' && action !== 'trashProject') {
        for (const content of trashed) assert.ok(inTrash.has(content), `${label} trashed ${content}`)
      }
      inTrash.clear()
      for (const content of trashed) inTrash.add(content)
    }
  }
})

test('nothing else in the app deletes, moves or overwrites files', () => {
  /** Calls outside safeFiles.ts. Each only touches Grabbit's own files, never a capture. */
  const allowed: Record<string, string[]> = {
    'src/main/ipc.ts': ['writeFileSync'], // cover
    'src/main/organize/tidyFeedback.ts': ['writeFileSync'],
    'src/main/organize/toTidyQueue.ts': ['writeFileSync'],
    'src/main/storage/history.ts': ['trashItem', 'writeFileSync'], // moveToTrash, behind assertMayTrash; cover
    'src/main/storage/secrets.ts': ['unlinkSync', 'writeFileSync', 'writeFileSync', 'writeFileSync'], // API keys
    'src/main/storage/settings.ts': ['writeFileSync'],
    'src/main/storage/videoCover.ts': ['writeFileSync'], // cover
    'src/main/storage/workspaceState.ts': ['copyFileSync', 'renameSync', 'rmSync'] // copies of saved state
  }
  const calls =
    /\b(?:fs|fsp|promises)\s*\.\s*((?:rm|rmdir|unlink|rename|copyFile|cp|writeFile|appendFile|truncate|ftruncate|open|write|createWriteStream)(?:Sync)?)\b|\b(trashItem|removeItem|replaceItem\w*)\s*\(|(\bto delete\b.*POSIX)|(['"](?:node:)?fs\/promises['"]|\{[^}]*\}\s*from\s*['"](?:node:)?fs['"]|\bfs\.promises\b)/g

  const found: Record<string, string[]> = {}
  const scan = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(file)
      else if (/\.tsx?$/.test(entry.name) && file !== 'src/main/storage/safeFiles.ts') {
        const hits = [...fs.readFileSync(file, 'utf8').matchAll(calls)].map(
          (m) => m[1] ?? m[2] ?? m[0]
        )
        if (hits.length) found[file] = hits.sort()
      }
    }
  }
  scan('src')
  assert.deepEqual(found, allowed, 'Use src/main/storage/safeFiles.ts to change files')

  // The Mac helper may trash, and write a trimmed copy to a new file. Never delete.
  const swift = fs.readdirSync('native/helper/Sources').filter((f) => f.endsWith('.swift'))
  for (const file of swift) {
    const source = fs.readFileSync(path.join('native/helper/Sources', file), 'utf8')
    assert.doesNotMatch(source, /removeItem|replaceItem|moveItem|unlink\(/, file)
  }
})
