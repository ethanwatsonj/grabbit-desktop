import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildRenamePrompt,
  listFilesForChat,
  parseRenames,
  pickRenameTargets
} from '../src/main/organize/chatRenames'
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

const files = [
  file('Travel', 'Map One'),
  file('Travel', 'Map Two'),
  file('Invoices', 'March'),
  file(undefined, 'Loose')
]
const { text, refs } = listFilesForChat(files, ['Empty', 'Invoices', 'Travel'])
const travel = pickRenameTargets(['f1', 'f2'], refs)

test('lists every file under its folder with a ref', () => {
  assert.match(text, /- Travel \(2 captures\)\n {2}\[f1\] Map One\n {2}\[f2\] Map Two/)
  assert.match(text, /- Empty \(0 captures\)/)
  assert.match(text, /- \(not in a folder\)\n {2}\[f4\] Loose/)
})

test('picks real files only, once each', () => {
  const picked = pickRenameTargets(['[f2]', 'f2', 'f99', 7], refs)
  assert.deepEqual(picked.map(([, f]) => f.displayName), ['Map Two'])
  assert.deepEqual(pickRenameTargets(undefined, refs), [])
})

test('the naming prompt carries the request and the current names', () => {
  const prompt = buildRenamePrompt(travel, 'make them shorter', '(none)')
  assert.match(prompt, /\[f1\] Map One \(folder: Travel\)/)
  assert.match(prompt, /User: make them shorter/)
})

test('keeps good names and strips the extension', () => {
  const out = parseRenames([{ file: 'f1', name: 'Lisbon Tram Route.png', reason: 'Clearer.' }], travel, files)
  assert.equal(out.length, 1)
  assert.equal(out[0].name, 'Lisbon Tram Route')
  assert.equal(out[0].captureId, 'Travel/Map One')
})

test('drops unchanged, taken, duplicate and unknown names', () => {
  const out = parseRenames(
    [
      { file: 'f1', name: 'Map One' },
      { file: 'f1', name: 'map two' },
      { file: 'f1', name: 'Porto Hotel Map' },
      { file: 'f2', name: 'Porto Hotel Map' },
      { file: 'f3', name: 'Not Requested' }
    ],
    travel,
    files
  )
  assert.deepEqual(out.map((r) => r.name), ['Porto Hotel Map'])
})
