import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { coverFileName, dropSharedCovers } from '../src/main/storage/covers'

test('same-named files in different folders get different covers', () => {
  assert.notEqual(coverFileName('/lib/One/image.png'), coverFileName('/lib/Two/image.png'))
})

test('a new file at a reused path gets a new cover', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-covers-'))
  try {
    const file = path.join(dir, 'image.png')
    fs.writeFileSync(file, 'first')
    const first = coverFileName(file)
    assert.equal(coverFileName(file), first)
    fs.renameSync(file, path.join(dir, 'moved.png'))
    fs.writeFileSync(file, 'second file')
    assert.notEqual(coverFileName(file), first)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('covers shared by older versions are forgotten, others are kept', () => {
  const items = [
    { id: 'a', thumbnailPath: '/t/image.png' },
    { id: 'b', thumbnailPath: '/t/Image.png' },
    { id: 'c', thumbnailPath: '/t/own.png' },
    { id: 'd' }
  ]
  assert.deepEqual(
    dropSharedCovers(items)?.map((i) => i.thumbnailPath),
    [undefined, undefined, '/t/own.png', undefined]
  )
  assert.equal(dropSharedCovers(items.slice(1)), null)
})
