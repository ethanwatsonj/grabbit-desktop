import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildAppleFMPayload,
  buildOrganizePrompt,
  finalizeSuggestion,
  parseOrganizeJson,
  type OrganizeSignalContext,
  type VisionOrganizeResult
} from '../src/main/organize/shared'
import type { LearnedContext } from '../src/main/organize/tidyLearning'

const finalize = (
  raw: Partial<VisionOrganizeResult>,
  signals: OrganizeSignalContext = {},
  learned?: LearnedContext
) =>
  finalizeSuggestion({
    captureId: 'c1',
    raw: { confidence: 0.8, ...raw },
    provider: 'gemini',
    signals: { existingProjects: ['Travel', 'Invoices'], ...signals },
    learned
  })

const learned = (over: Partial<LearnedContext>): LearnedContext => ({
  examples: [],
  projects: [],
  corrections: {},
  ...over
})

test('keeps a good name and folder unchanged', () => {
  const s = finalize({ name: 'March Hosting Invoice', project: 'Invoices' }, { ocr: 'Invoices' })
  assert.equal(s?.suggestedName, 'March Hosting Invoice')
  assert.equal(s?.suggestedProject, 'Invoices')
})

test('filtering a finished suggestion again changes nothing', () => {
  const signals = { ocr: 'Northwind orders dashboard' }
  const once = finalize({ name: 'Orders Dashboard Overview', project: 'Northwind' }, signals)
  const twice = finalize({ name: once?.suggestedName, project: once?.suggestedProject }, signals)
  assert.equal(twice?.suggestedName, once?.suggestedName)
  assert.equal(twice?.suggestedProject, once?.suggestedProject)
})

test('keeps a long existing folder name', () => {
  const long = 'Client Website Redesign Launch Assets'
  const s = finalize(
    { name: 'Homepage Hero Draft', project: long },
    { ocr: long, existingProjects: [long] }
  )
  assert.equal(s?.suggestedProject, long)
})

test('drops sentences, prompt echoes and placeholders used as folders', () => {
  for (const project of ['Wait, let us keep it simple.', 'Auto Organize', 'New Project']) {
    const s = finalize({ name: 'Orders Dashboard Overview', project })
    assert.notEqual(s?.suggestedProject, project)
  }
})

test('a discard-only answer survives, an empty answer does not', () => {
  assert.equal(finalize({ recommendDiscard: { reason: 'Blank.' } })?.suggestedProject, null)
  assert.equal(finalize({}), null)
})

test('a learned folder counts as evidence', () => {
  const raw = { name: 'Boarding Pass Details', project: 'Travel' }
  assert.notEqual(finalize(raw, { ocr: 'Gate 12' })?.suggestedProject, 'Travel')
  assert.equal(
    finalize(raw, { ocr: 'Gate 12' }, learned({ projects: ['Travel'] }))?.suggestedProject,
    'Travel'
  )
})

test('a consistent correction replaces the proposed folder', () => {
  const s = finalize(
    { name: 'Boarding Pass Details', project: 'Trips' },
    { ocr: 'Gate 12' },
    learned({ corrections: { trips: 'Travel' } })
  )
  assert.equal(s?.suggestedProject, 'Travel')
})

test('parsing returns the model answer unfiltered', () => {
  const r = parseOrganizeJson(
    'Sure: {"suggestedName":"A B","suggestedProject":"New Project","confidence":"2"}'
  )
  assert.equal(r?.project, 'New Project')
  assert.equal(r?.confidence, 1)
  assert.equal(parseOrganizeJson('not json'), null)
  assert.equal(parseOrganizeJson('{"suggestedName":""}'), null)
})

test('the built-in prompt names none of the owner’s folders', () => {
  const prompt = buildOrganizePrompt({ ocrText: '', existingProjects: [] })
  assert.doesNotMatch(prompt, /snipsnap|simnet|handwerk|playground/i)
})

test('both prompts carry style and past choices', () => {
  const opts = {
    existingProjects: ['Travel'],
    learned: learned({ examples: ['folder "Travel" (changed from "Trips")'] }),
    organizingStyle: 'Files by project.'
  }
  const cloud = buildOrganizePrompt({ ocrText: '', ...opts })
  const apple = buildAppleFMPayload({ ocr: '', imagePath: '/tmp/a.png', ...opts })
  for (const text of [cloud, apple]) {
    assert.match(text, /Files by project\./)
    assert.match(text, /changed from/)
  }
  assert.equal(JSON.parse(apple).imagePath, '/tmp/a.png')
})
