/** What is in captures is read once, kept per folder, and never guessed. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { knownContents, readImageContents, readNewCaptures } from '../src/main/storage/imageContents'
import { setSettings } from '../src/main/storage/settings'

const sandboxes: string[] = []
let library = ''
let reads: string[] = []
let read: (file: string) => unknown

beforeEach(() => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-test-'))
  sandboxes.push(sandbox)
  process.env.GRABBIT_TEST_DIR = sandbox
  library = path.join(sandbox, 'Library')
  fs.mkdirSync(library)
  setSettings({ destinationFolder: library })
  reads = []
  read = (file) => ({ text: fs.readFileSync(file, 'utf8'), labels: ['chart'] })
  ;(globalThis as { readImageForTest?: unknown }).readImageForTest = (file: string) => {
    reads.push(path.basename(file))
    return read(file)
  }
})

after(() => {
  for (const dir of sandboxes) fs.rmSync(dir, { recursive: true, force: true })
})

function put(name: string, content: string): string {
  const file = path.join(library, name)
  fs.writeFileSync(file, content)
  return file
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 25))
  assert.ok(done())
}

test('a capture is read once, also after a rename and when asked twice at once', async () => {
  const a = put('a.png', 'hello')
  const [first] = await Promise.all([readImageContents(a), readImageContents(a)])
  assert.deepEqual(first, { text: 'hello', labels: ['chart'] })
  const b = path.join(library, 'b.png')
  fs.renameSync(a, b)
  assert.equal((await readImageContents(b))?.text, 'hello')
  assert.deepEqual(reads, ['a.png'])
})

test('an edited capture is read again', async () => {
  const a = put('a.png', 'before')
  await readImageContents(a)
  put('a.png', 'after the crop')
  assert.equal((await readImageContents(a))?.text, 'after the crop')
})

test('a failed read, or one of a half-written file, is not kept', async () => {
  const a = put('a.png', 'whole')
  read = () => null
  assert.equal(await readImageContents(a), null)
  read = (file) => {
    const text = fs.readFileSync(file, 'utf8')
    fs.appendFileSync(file, ' and the rest')
    return { text, labels: [] }
  }
  assert.equal(await readImageContents(a), null)
  read = (file) => ({ text: fs.readFileSync(file, 'utf8'), labels: [] })
  assert.equal((await readImageContents(a))?.text, 'whole and the rest')
})

test('other files are never read', async () => {
  assert.equal(await readImageContents(put('notes.txt', 'private')), null)
  assert.deepEqual(reads, [])
})

test('all captures are read in the background, and the result is saved without the ones gone', async () => {
  const [a, b] = [put('a.png', 'one'), put('b.png', 'two two')]
  assert.equal(knownContents([a, b]).unread, 2)
  readNewCaptures()
  await until(() => knownContents([a, b]).unread === 0)
  assert.equal(knownContents([a, b]).byPath.get(b)?.text, 'two two')
  fs.renameSync(a, path.join(path.dirname(library), 'gone.png'))
  // Past the short time that the list of captures is reused.
  await new Promise((r) => setTimeout(r, 1600))
  readNewCaptures()
  const workspaces = path.join(process.env.GRABBIT_TEST_DIR!, 'appData/Grabbit/workspaces')
  // Delayed saves for the folders of earlier tests can land here too.
  const saved = () =>
    fs
      .readdirSync(workspaces)
      .map((dir) => path.join(workspaces, dir, 'imageContents.json'))
      .filter((file) => fs.existsSync(file))
      .map((file) => fs.readFileSync(file, 'utf8'))
      .join('\n')
  await until(() => saved().includes('two two') && !saved().includes('"one"'))
})
