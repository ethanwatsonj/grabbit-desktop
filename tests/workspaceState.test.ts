import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  adoptLegacyState,
  isInsideFolder,
  mergeFolders,
  workspaceStateDir
} from '../src/main/storage/workspaceState'

test('a folder is connected once, in the order it was added', () => {
  assert.deepEqual(mergeFolders(['/a/One'], ['/a/Two', '/a/One/', '']), ['/a/One', '/a/Two'])
})

test('folders with the same name keep separate state', () => {
  assert.notEqual(workspaceStateDir('/s', '/a/Work'), workspaceStateDir('/s', '/b/Work'))
  assert.equal(workspaceStateDir('/s', '/a/Work/'), workspaceStateDir('/s', '/a/Work'))
})

test('state saved before switching existed goes to the folder in use, once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-workspaces-'))
  try {
    fs.mkdirSync(path.join(dir, 'recents'))
    fs.writeFileSync(path.join(dir, 'recents/manifest.json'), 'manifest')
    fs.writeFileSync(path.join(dir, 'toTidyQueue.json'), 'queue')
    adoptLegacyState(dir, '/a/One')
    const one = workspaceStateDir(dir, '/a/One')
    assert.equal(fs.readFileSync(path.join(one, 'manifest.json'), 'utf8'), 'manifest')
    assert.equal(fs.readFileSync(path.join(one, 'toTidyQueue.json'), 'utf8'), 'queue')
    assert.ok(fs.existsSync(path.join(dir, 'toTidyQueue.json')))

    adoptLegacyState(dir, '/a/Two')
    assert.equal(fs.existsSync(workspaceStateDir(dir, '/a/Two')), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('only files under a folder count as inside it', () => {
  assert.ok(isInsideFolder('/a/One', '/a/One/Brand/x.png'))
  assert.ok(isInsideFolder('/a/One', '/a/One/..x.png'))
  assert.equal(isInsideFolder('/a/One', '/a/One Two/x.png'), false)
  assert.equal(isInsideFolder('/a/One', '/a/x.png'), false)
})
