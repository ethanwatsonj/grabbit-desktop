import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildOrganizePrompt,
  finalizeSuggestion,
  isGenericCaptureLabel
} from '../src/main/organize/shared'

const suggest = (name: string, project: string | null = null, existingProjects: string[] = []) =>
  finalizeSuggestion({
    captureId: 'a',
    raw: { name, project, confidence: 0.75 },
    provider: 'appleFM',
    signals: { ocr: '', displayName: 'Screenshot 2026-12-29 at 8.41.10 PM', existingProjects }
  })

test('a name that only says it is a capture is never suggested', () => {
  for (const name of ['macOS Capture', 'macos capture', 'Mac OS Screen Capture', 'macOS Screen Recording 2', 'Macintosh screen capture']) {
    assert.equal(isGenericCaptureLabel(name), true, name)
    assert.equal(suggest(name, 'Northwind')?.suggestedName, null, name)
    assert.equal(suggest(name), null, name)
  }
})

test('names that say what is shown are kept', () => {
  for (const name of ['macOS Screenshot Settings', 'Northwind Welcome Screen', 'Apple Store Checkout']) {
    assert.equal(suggest(name, 'Northwind')?.suggestedName, name)
  }
})

test('a generic folder is dropped unless the user already has it', () => {
  assert.equal(suggest('Northwind Welcome Screen', 'macOS Captures')?.suggestedProject === 'macOS Captures', false)
  const signals = { ocr: 'mac screenshots', existingProjects: ['Mac Screenshots'] }
  const kept = finalizeSuggestion({
    captureId: 'a',
    raw: { name: 'Northwind Welcome Screen', project: 'Mac Screenshots', confidence: 0.75 },
    provider: 'gemini',
    signals
  })
  assert.equal(kept?.suggestedProject, 'Mac Screenshots')
})

test('the prompt does not hand the model "macOS" to repeat', () => {
  assert.doesNotMatch(buildOrganizePrompt({ ocrText: '', existingProjects: [] }), /macos/i)
})
