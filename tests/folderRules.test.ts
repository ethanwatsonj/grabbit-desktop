/** Other files, subfolders, and moves made in Finder. Runs on throwaway folders. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { findMoves } from '../src/main/storage/finderMoves'
import {
  invalidateCaptureListCache,
  listCaptures,
  loadManifest,
  mergeProjects,
  moveCaptureToProject,
  onFinderChanges,
  renameCaptureFile,
  renameProject,
  updateCapture
} from '../src/main/storage/history'
import { stableId } from '../src/main/storage/libraryBrowser'
import { listProjectContents } from '../src/main/storage/projectContents'
import { setSettings } from '../src/main/storage/settings'
import { alsoMovesNote, insideLabel } from '../src/shared/projectContents'
import type { FinderChanges } from '../src/shared/types'

const sandboxes: string[] = []
let library = ''
let followed: FinderChanges[] = []

beforeEach(() => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-test-'))
  sandboxes.push(sandbox)
  library = path.join(sandbox, 'Library')
  fs.mkdirSync(library)
  fs.mkdirSync(path.join(sandbox, '.Trash'))
  process.env.GRABBIT_TEST_DIR = sandbox
  process.env.HOME = sandbox
  process.env.PATH = ''
  setSettings({ destinationFolder: library })
  invalidateCaptureListCache()
  followed = []
  onFinderChanges((changes) => followed.push(changes))
})

after(() => {
  for (const dir of sandboxes) fs.rmSync(dir, { recursive: true, force: true })
})

const at = (relative: string): string => path.join(library, relative)

function put(relative: string): string {
  fs.mkdirSync(path.dirname(at(relative)), { recursive: true })
  fs.writeFileSync(at(relative), relative)
  return at(relative)
}

/** What Finder does: move, without telling Grabbit. */
function finderMove(from: string, to: string): void {
  fs.mkdirSync(path.dirname(at(to)), { recursive: true })
  fs.renameSync(at(from), at(to))
  invalidateCaptureListCache()
}

test('counts other files and subfolder captures, and leaves out hidden files', () => {
  for (const f of ['a.png', 'b.mov', 'notes.txt', '.DS_Store', '.hidden', 'Icon\r']) put(`P/${f}`)
  for (const f of ['old/c.png', 'old/deep/d.jpg', 'old/e.pdf', 'song.mp3']) put(`P/${f}`)
  put('P/Deck.key/Data/slide.png')
  put('P/Deck.key/Index.zip')
  put('Only files/a.pdf')
  fs.mkdirSync(at('Empty'))
  const all = listProjectContents()
  assert.equal(all.P.otherFiles, 4)
  assert.equal(path.dirname(all.P.otherFilePath!), at('P'))
  assert.equal(all.P.subfolders, 1)
  assert.equal(all.P.subfolderCaptures, 2)
  assert.equal(insideLabel(all.P), '1 subfolder and 4 other files inside')
  assert.equal(all.P.subfolderPath, at('P/old'))
  assert.deepEqual(all['Only files'], {
    otherFiles: 1,
    otherFilePath: at('Only files/a.pdf'),
    subfolders: 0,
    subfolderCaptures: 0
  })
  assert.deepEqual(all.Empty, { otherFiles: 0, subfolders: 0, subfolderCaptures: 0 })
  assert.equal(insideLabel(all.Empty), null)
})

test('only captures below the project folder itself are marked', () => {
  for (const f of ['loose.png', 'P/a.png', 'P/sub/b.png']) put(f)
  const marked = listCaptures().filter((c) => c.inSubfolder)
  assert.deepEqual(marked.map((c) => c.path), [at('P/sub/b.png')])
})

test('says what else moves', () => {
  assert.equal(alsoMovesNote({ otherFiles: 4, subfolderCaptures: 0 }), 'This also moves 4 other files.')
  assert.equal(
    alsoMovesNote({ otherFiles: 1, subfolderCaptures: 1 }, { otherFiles: 0, subfolderCaptures: 2 }),
    'This also moves 1 other file and 3 captures in subfolders.'
  )
  assert.equal(alsoMovesNote({ otherFiles: 0, subfolderCaptures: 0 }, undefined), null)
})

test('merging keeps subfolders whole and reports where each capture went', async () => {
  for (const f of ['a.png', 'site/index.html', 'site/img/logo.png', 'site/a.png']) put(`From/${f}`)
  put('Into/site/index.html')
  listCaptures()
  const result = await mergeProjects('From', 'Into')
  assert.ok(result.ok)
  assert.equal(fs.readFileSync(at('Into/site/index.html'), 'utf8'), 'Into/site/index.html')
  assert.equal(fs.readFileSync(at('Into/site 2/index.html'), 'utf8'), 'From/site/index.html')
  assert.ok(fs.existsSync(at('Into/site 2/img/logo.png')))
  assert.ok(
    result.remaps.some(
      (r) =>
        r.fromId === stableId(at('From/site/img/logo.png')) &&
        r.toId === stableId(at('Into/site 2/img/logo.png'))
    )
  )
  listCaptures()
  assert.deepEqual(followed, [])
})

test('tidying a capture in a subfolder leaves it in that subfolder', () => {
  const moved = moveCaptureToProject(stableId(put('P/sub/a.png')), 'P')
  assert.equal(moved!.path, at('P/sub/a.png'))
  assert.equal(moveCaptureToProject(moved!.id, 'Other')!.path, at('Other/a.png'))
})

test('a capture moved and renamed in Finder keeps its details, and Finder wins', () => {
  updateCapture(stableId(put('One/a.png')), { customTags: ['keep'], displayName: 'My name' })
  listCaptures()
  finderMove('One/a.png', 'Two/b.png')
  const [capture] = listCaptures()
  assert.deepEqual(capture.customTags, ['keep'])
  assert.equal(capture.displayName, 'b')
  assert.equal(capture.projectTag, 'Two')
  assert.equal(loadManifest().items.length, 1)
  assert.deepEqual(followed, [
    {
      captures: [
        {
          fromId: stableId(at('One/a.png')),
          toId: stableId(at('Two/b.png')),
          path: at('Two/b.png'),
          displayName: 'b',
          projectTag: 'Two'
        }
      ],
      projects: []
    }
  ])
})

test('a project renamed in Finder is followed, also without captures in it', () => {
  put('One/a.png')
  put('Files/a.pdf')
  listCaptures()
  finderMove('One', 'Uno')
  finderMove('Files', 'Papers')
  listCaptures()
  assert.deepEqual(
    followed[0].projects.sort((a, b) => a.from.localeCompare(b.from)),
    [
      { from: 'Files', to: 'Papers' },
      { from: 'One', to: 'Uno' }
    ]
  )
  assert.equal(followed[0].captures.length, 1)
})

test('moves Grabbit makes itself are not taken for Finder moves', () => {
  const a = put('One/a.png')
  put('One/b.png')
  listCaptures()
  const renamed = renameCaptureFile(stableId(a), 'c')!
  listCaptures()
  moveCaptureToProject(renamed.id, 'Two')
  listCaptures()
  assert.ok(renameProject('One', 'Three').ok)
  listCaptures()
  assert.deepEqual(followed, [])
  // The next change in Finder is still noticed.
  finderMove('Three/b.png', 'Two/b.png')
  listCaptures()
  assert.equal(followed.length, 1)
})

test('copies, new files and swapped names are not moves', () => {
  assert.deepEqual(findMoves({ a: '1' }, { a: '1', b: '1' }), [])
  assert.deepEqual(findMoves({ a: '1' }, { b: '2' }), [])
  assert.deepEqual(findMoves({ a: '1', b: '2' }, { a: '2', b: '1' }), [])
  assert.deepEqual(findMoves({ a: '1' }, { b: '1', c: '1' }), [])
  // Saved by an app that puts the old version aside.
  assert.deepEqual(findMoves({ a: '1' }, { a: '2', 'a backup': '1' }), [])
  assert.deepEqual(findMoves({ a: '1' }, { b: '1' }), [{ from: 'a', to: 'b' }])
})
