import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lastChatActivity } from '../src/shared/libraryChatActivity'

test('a chat is as recent as its newest message', () => {
  assert.equal(lastChatActivity([{ createdAt: 10 }, { createdAt: 30 }, { createdAt: 20 }], 99), 30)
})

test('a chat with no messages uses the fallback', () => {
  assert.equal(lastChatActivity([], 99), 99)
})
