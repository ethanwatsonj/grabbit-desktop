import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepTrashed, searchCaptures, searchFolders, type SearchableCapture } from '../src/shared/librarySearch'

const capture = (id: string, text = '', labels: string[] = [], project?: string): SearchableCapture => ({
  id,
  name: id,
  project,
  contents: { text, labels }
})
const ids = (query: string, list: SearchableCapture[]) => searchCaptures(query, list).map((m) => m.id)

test('finds by name, project, text and what is pictured, best first', () => {
  const list = [
    capture('one', 'Checkout total'),
    capture('two', '', ['checkout_counter']),
    capture('three', '', [], 'Checkout'),
    capture('Checkout page'),
    capture('five', 'Something else')
  ]
  assert.deepEqual(searchCaptures('checkout', list), [
    { id: 'Checkout page' },
    { id: 'three' },
    { id: 'one', snippet: 'Checkout total' },
    { id: 'two', snippet: 'Looks like checkout counter' }
  ])
})

test('finds folders by name, empty ones too', () => {
  const names = ['Brand', 'Café menus', 'Grabbit', 'Grabbit Mobile']
  assert.deepEqual(searchFolders('grab', names), ['Grabbit', 'Grabbit Mobile'])
  assert.deepEqual(searchFolders('mobile grabbit', names), ['Grabbit Mobile'])
  assert.deepEqual(searchFolders('cafe', names), ['Café menus'])
  assert.deepEqual(searchFolders(' ', names), [])
})

test('every word has to match, but each one anywhere', () => {
  const list = [capture('Stripe pricing', 'Pay monthly'), capture('Stripe home', 'Welcome')]
  assert.deepEqual(ids('  monthly   STRIPE ', list), ['Stripe pricing'])
  assert.deepEqual(ids('   ', list), [])
})

test('text matches from the start of a word, names anywhere', () => {
  assert.deepEqual(ids('art', [capture('a', 'Start now'), capture('b', 'Start with art'), capture('Smartphone')]), [
    'Smartphone',
    'b'
  ])
  assert.deepEqual(ids('価格', [capture('a', '月額価格')]), ['a'])
})

test('accents, letter case and odd spaces make no difference', () => {
  assert.deepEqual(ids('cafe', [capture('a', 'CAFÉ menu')]), ['a'])
  assert.deepEqual(ids('resume', [capture('Re\u0301sume\u0301')]), ['Re\u0301sume\u0301'])
  assert.deepEqual(ids('2.10.04 pm', [capture('Shot 2.10.04\u202fPM')]), ['Shot 2.10.04\u202fPM'])
})

test('a capture that was not read yet is still found by name', () => {
  assert.deepEqual(ids('hero', [{ id: 'x', name: 'Launch hero' }]), ['x'])
})

test('a long line is cut around the match', () => {
  const words = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'
  const long = searchCaptures('eleven', [capture('a', words)])[0].snippet ?? ''
  assert.match(long, /^…nine ten eleven twelve .*…$/)
  const unbroken = searchCaptures('needle', [capture('a', `${'x'.repeat(80)}-needle ${'y'.repeat(80)}`)])
  assert.match(unbroken[0].snippet ?? '', /needle/)
})

test('a trashed capture stays where it was, so it can be undone', () => {
  const [a, b, c] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(keepTrashed([a, b, c], [a, c], (id) => id === 'b'), [a, b, c])
  assert.deepEqual(keepTrashed([a, b, c], [a, c], () => false), [a, c])
  assert.deepEqual(keepTrashed([a, b, c], [a, b, c], (id) => id === 'b'), [a, b, c])
})
