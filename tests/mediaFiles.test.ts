import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isMediaFile, isVisualFile } from '../src/shared/mediaFiles'

test('images and videos are captures Tidy may read', () => {
  for (const f of ['/a/Shot.PNG', '/a/b.heic', '/a.b/demo.mov', 'clip.webm']) {
    assert.equal(isVisualFile(f), true, f)
  }
})

test('audio is media, but Tidy may not read it', () => {
  assert.equal(isMediaFile('/a/memo.m4a'), true)
  assert.equal(isVisualFile('/a/memo.m4a'), false)
})

test('documents, hidden files and files without an extension are not captures', () => {
  for (const f of ['/a/taxes.pdf', '/a/notes.txt', '/a/.env', '/a/.png', '/a.png/README', '/a/x.png.zip']) {
    assert.equal(isMediaFile(f), false, f)
  }
})
