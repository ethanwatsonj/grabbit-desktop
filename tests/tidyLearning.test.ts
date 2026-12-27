import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  hostOf,
  learnFrom,
  MAX_FEEDBACK_ENTRIES,
  preferenceLines,
  upsertFeedback,
  type TidyFeedbackEntry
} from '../src/main/organize/tidyLearning'

const entry = (captureId: string, over: Partial<TidyFeedbackEntry> = {}): TidyFeedbackEntry => ({
  captureId,
  at: '2026-01-01T00:00:00.000Z',
  ...over
})
const folders = ['Travel', 'Invoices']

test('two matching corrections become a rule, one does not', () => {
  const fix = { suggestedProject: 'Trips', finalProject: 'Travel' }
  assert.deepEqual(learnFrom([entry('a', fix)], {}, folders).corrections, {})
  assert.deepEqual(learnFrom([entry('a', fix), entry('b', fix)], {}, folders).corrections, {
    trips: 'Travel'
  })
})

test('mixed outcomes are not a rule', () => {
  const list = [
    entry('a', { suggestedProject: 'Trips', finalProject: 'Travel' }),
    entry('b', { suggestedProject: 'Trips', finalProject: 'Invoices' })
  ]
  assert.deepEqual(learnFrom(list, {}, folders).corrections, {})
})

test('same site suggests its folder; a browser alone does not', () => {
  const list = [
    entry('a', { host: 'air.example', appName: 'Safari', finalProject: 'Travel' }),
    entry('b', { host: 'air.example', appName: 'Safari', finalProject: 'Travel' })
  ]
  const at = (url: string) => learnFrom(list, { url, appName: 'Safari' }, folders).projects
  assert.deepEqual(at('https://www.air.example/pass'), ['Travel'])
  assert.deepEqual(at('https://other.example'), [])
})

test('ignores deleted folders and the capture itself', () => {
  const list = [
    entry('a', { host: 'x.example', finalProject: 'Gone' }),
    entry('b', { host: 'x.example', finalProject: 'Travel' })
  ]
  const r = learnFrom(list, { captureId: 'b', url: 'https://x.example' }, folders)
  assert.deepEqual(r.projects, [])
  assert.deepEqual(r.examples, [])
})

test('history is one entry per capture and capped', () => {
  let list: TidyFeedbackEntry[] = []
  for (let i = 0; i < MAX_FEEDBACK_ENTRIES + 5; i++) list = upsertFeedback(list, entry(`c${i}`))
  assert.equal(list.length, MAX_FEEDBACK_ENTRIES)
  list = upsertFeedback(list, entry(list[3].captureId, { finalName: 'New' }))
  assert.equal(list.length, MAX_FEEDBACK_ENTRIES)
  assert.equal(list[0].finalName, 'New')
})

test('only the site host is kept, and empty preferences add nothing', () => {
  assert.equal(hostOf('https://www.air.example/pass?id=secret'), 'air.example')
  assert.equal(hostOf('nope'), undefined)
  assert.deepEqual(preferenceLines(null, '  '), [])
})
