import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMoves, parseTrash } from '../src/main/organize/chatFileActions'
import { listFilesForChat } from '../src/main/organize/chatRenames'
import type { CaptureRecord } from '../src/shared/types'

const file = (folder: string | undefined, name: string): CaptureRecord => ({
  id: `${folder}/${name}`,
  kind: 'screenshot',
  path: `/lib/${folder ? `${folder}/` : ''}${name}.png`,
  createdAt: '2026-12-01T00:00:00Z',
  projectTag: folder,
  customTags: [],
  displayName: name
})

const projects = ['Invoices', 'Travel']
const { refs } = listFilesForChat(
  [file('Travel', 'March Invoice'), file('Travel', 'Map'), file(undefined, 'Loose')],
  projects
)

test('moves a file into an existing project, using its real name', () => {
  const [move, ...rest] = parseMoves([{ file: '[f1]', to: 'invoices', reason: 'An invoice.' }], refs, projects)
  assert.equal(rest.length, 0)
  assert.equal(move.captureId, 'Travel/March Invoice')
  assert.equal(move.from, 'Travel')
  assert.equal(move.to, 'Invoices')
})

test('files outside a folder can be moved into one', () => {
  assert.equal(parseMoves([{ file: 'f3', to: 'Travel' }], refs, projects)[0].from, '')
})

test('drops unknown files, unknown projects, same-folder and repeated moves', () => {
  const out = parseMoves(
    [
      { file: 'f99', to: 'Invoices' },
      { file: 'f1', to: 'Made Up' },
      { file: 'f1', to: 'Travel' },
      { file: 'f1', to: 'Invoices' },
      { file: 'f1', to: 'Invoices' },
      { file: 'f2' },
      'f3'
    ],
    refs,
    projects
  )
  assert.deepEqual(out.map((m) => m.fileName), ['March Invoice'])
})

test('trash keeps real files once, and a trashed file is not also moved', () => {
  const trash = parseTrash([{ file: 'f2', reason: 'Old.' }, { file: 'f2' }, { file: 'f42' }], refs)
  assert.deepEqual(trash.map((t) => t.captureId), ['Travel/Map'])
  assert.deepEqual(parseMoves([{ file: 'f2', to: 'Invoices' }], refs, projects, new Set(['Travel/Map'])), [])
  assert.deepEqual(parseTrash(undefined, refs), [])
})
