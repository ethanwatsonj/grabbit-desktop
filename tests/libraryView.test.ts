import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearLibraryView,
  getLibraryView,
  saveLibraryView,
  type LibraryView
} from '../src/shared/libraryView'

const view = (patch: Partial<LibraryView> = {}): LibraryView => ({
  selection: [],
  anchor: null,
  navFocusGroup: null,
  expandedGroups: [],
  chatOpen: false,
  activeChatId: null,
  reviewIds: null,
  reviewFromQueue: false,
  previewFromToTidyId: null,
  searchQuery: '',
  ...patch
})
const trashed = { trashed: {}, acceptedSnapshot: null }
const accepted = { trashed: null, acceptedSnapshot: {} }

test('the open capture is kept', () => {
  const open = view({ selection: ['b'], anchor: 'b', expandedGroups: ['Work'] })
  saveLibraryView(open, {})
  assert.deepEqual(getLibraryView(), open)
})

test('a trashed capture is not reopened', () => {
  saveLibraryView(view({ selection: ['b'], anchor: 'b' }), { b: trashed })
  assert.deepEqual(getLibraryView()?.selection, [])
  assert.equal(getLibraryView()?.anchor, null)
})

test('To Tidy reopens without the captures already dealt with', () => {
  const ids = ['a', 'b', 'c']
  saveLibraryView(view({ selection: ids, anchor: 'a', reviewIds: ids, reviewFromQueue: true }), {
    a: accepted,
    b: trashed
  })
  assert.deepEqual(getLibraryView()?.reviewIds, ['c'])
  assert.deepEqual(getLibraryView()?.selection, ['c'])
  assert.equal(getLibraryView()?.anchor, 'c')
})

test('a finished To Tidy list is not reopened', () => {
  saveLibraryView(view({ selection: ['a'], reviewIds: ['a'], reviewFromQueue: true }), {
    a: accepted
  })
  assert.equal(getLibraryView()?.reviewIds, null)
  assert.equal(getLibraryView()?.reviewFromQueue, false)
})

test('switching workspace forgets the view', () => {
  saveLibraryView(view({ selection: ['b'] }), {})
  clearLibraryView()
  assert.equal(getLibraryView(), null)
})
