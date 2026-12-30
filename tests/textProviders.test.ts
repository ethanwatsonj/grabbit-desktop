import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialChatModel, textProvidersToTry } from '../src/shared/textProviders'

const both = { gemini: true, appleFM: true }
const onlyGemini = { gemini: true, appleFM: false }
const onlyApple = { gemini: false, appleFM: true }

test('choosing Apple FM never falls back to Gemini', () => {
  assert.deepEqual(textProvidersToTry('appleFM', both), ['appleFM'])
  assert.deepEqual(textProvidersToTry('appleFM', onlyGemini), [])
})

test('other choices try Gemini, then Apple FM', () => {
  assert.deepEqual(textProvidersToTry('gemini', both), ['gemini', 'appleFM'])
  assert.deepEqual(textProvidersToTry('gemini', onlyApple), ['appleFM'])
  assert.deepEqual(textProvidersToTry('openAICompat', both), ['gemini', 'appleFM'])
})

test('chat does not start on Gemini when Apple FM was chosen but is unavailable', () => {
  assert.equal(initialChatModel('appleFM', both), 'appleFM')
  assert.equal(initialChatModel('appleFM', onlyGemini), null)
  assert.equal(initialChatModel('gemini', both), 'gemini')
  assert.equal(initialChatModel('gemini', onlyApple), 'appleFM')
  assert.equal(initialChatModel('openAICompat', onlyGemini), 'gemini')
})
