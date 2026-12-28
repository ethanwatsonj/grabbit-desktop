import assert from 'node:assert/strict'
import { test } from 'node:test'
import { remapReviewIds } from '../src/shared/reviewIds'

test('a renamed capture keeps its place', () => {
  assert.deepEqual(remapReviewIds(['a', 'old', 'b'], 'old', 'new'), ['a', 'new', 'b'])
})

test('a capture whose new id was already queued is listed once', () => {
  assert.deepEqual(remapReviewIds(['new', 'a', 'old'], 'old', 'new'), ['a', 'new'])
})

test('an unlisted capture changes nothing', () => {
  assert.deepEqual(remapReviewIds(['a', 'new'], 'old', 'new'), ['a', 'new'])
})
