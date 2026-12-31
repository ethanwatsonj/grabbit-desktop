/** A folder with years of captures shows, and can search, all of them. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { invalidateCaptureListCache, listCaptures, updateCapture } from '../src/main/storage/history'
import { stableId } from '../src/main/storage/libraryBrowser'
import { setSettings } from '../src/main/storage/settings'

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-test-'))
after(() => fs.rmSync(sandbox, { recursive: true, force: true }))

test('captures past the newest 500 are listed too, each with its own saved details', () => {
  process.env.GRABBIT_TEST_DIR = sandbox
  const library = path.join(sandbox, 'Library')
  fs.mkdirSync(library)
  setSettings({ destinationFolder: library })
  const files = Array.from({ length: 620 }, (_, i) => path.join(library, `Shot ${i}.png`))
  files.forEach((file, i) => {
    fs.writeFileSync(file, String(i))
    fs.utimesSync(file, 1_700_000_000 - i, 1_700_000_000 - i)
  })
  const oldest = stableId(files[619])
  updateCapture(oldest, { windowSignature: { appName: 'Safari' } })
  invalidateCaptureListCache()

  const listed = listCaptures()
  assert.deepEqual(new Set(listed.map((c) => c.path)), new Set(files))
  const withDetails = listed.filter((c) => c.windowSignature)
  assert.deepEqual(withDetails.map((c) => c.id), [oldest])
})
