import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isWholePicture, moveCrop, resizeCrop, roundCrop } from '../src/shared/cropRect'
import { formatTrimTime, isWholeVideo, moveTrimEnd } from '../src/shared/trimRange'

const picture = { w: 400, h: 300 }
const whole = { x: 0, y: 0, w: 400, h: 300 }

test('a crop handle moves only its own edges, and stays inside the picture', () => {
  assert.deepEqual(resizeCrop(whole, 'nw', 50, 20, picture, 20), { x: 50, y: 20, w: 350, h: 280 })
  assert.deepEqual(resizeCrop(whole, 'e', -100, 99, picture, 20), { x: 0, y: 0, w: 300, h: 300 })
  assert.deepEqual(resizeCrop(whole, 'se', 500, 500, picture, 20), whole)
})

test('a crop can not be turned inside out', () => {
  assert.deepEqual(resizeCrop(whole, 'w', 9999, 0, picture, 20), { x: 380, y: 0, w: 20, h: 300 })
  assert.deepEqual(resizeCrop(whole, 'n', 0, 9999, picture, 20), { x: 0, y: 280, w: 400, h: 20 })
})

test('moving a crop keeps its size', () => {
  const crop = { x: 10, y: 10, w: 100, h: 50 }
  assert.deepEqual(moveCrop(crop, -99, 999, picture), { x: 0, y: 250, w: 100, h: 50 })
})

test('a saved crop is whole pixels inside the picture', () => {
  assert.deepEqual(roundCrop({ x: 0.4, y: 0.6, w: 399.5, h: 299.4 }, picture), { x: 0, y: 1, w: 400, h: 299 })
  assert.equal(isWholePicture({ x: 0.2, y: 0.1, w: 399.6, h: 299.8 }, picture), true)
  assert.equal(isWholePicture({ x: 2, y: 0, w: 398, h: 300 }, picture), false)
})

test('the ends of a trim stay in order and inside the video', () => {
  const range = { start: 2, end: 8 }
  assert.deepEqual(moveTrimEnd(range, 'start', 9, 10), { start: 7.5, end: 8 })
  assert.deepEqual(moveTrimEnd(range, 'start', -1, 10), { start: 0, end: 8 })
  assert.deepEqual(moveTrimEnd(range, 'end', 1, 10), { start: 2, end: 2.5 })
  assert.deepEqual(moveTrimEnd(range, 'end', 99, 10), { start: 2, end: 10 })
  assert.equal(isWholeVideo({ start: 0, end: 10 }, 10), true)
  assert.equal(isWholeVideo({ start: 0, end: 9 }, 10), false)
})

test('trim times read as minutes and seconds', () => {
  assert.equal(formatTrimTime(0), '0:00.0')
  assert.equal(formatTrimTime(75.32), '1:15.3')
  assert.equal(formatTrimTime(59.96), '1:00.0')
})
