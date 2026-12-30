import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keyHint } from '../src/shared/keyHint'

test('shows only the last 4 characters', () => {
  assert.equal(keyHint('test-key-1234abcd'), 'abcd')
  assert.equal(keyHint('  test-key-1234abcd \n'), 'abcd')
})

test('shows nothing for short or missing keys', () => {
  assert.equal(keyHint('12345678901'), null)
  assert.equal(keyHint('123456789012'), '9012')
  assert.equal(keyHint(''), null)
  assert.equal(keyHint(null), null)
})
