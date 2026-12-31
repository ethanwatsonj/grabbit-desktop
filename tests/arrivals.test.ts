/** A screenshot macOS saves into the folder reaches To Tidy by itself. Throwaway files only. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { applyOrganize } from '../src/main/organize/organizeService'
import { finalizeSuggestion } from '../src/main/organize/shared'
import { isScreenChrome, siteInText } from '../src/main/organize/screenText'
import { getToTidySnapshot, runNowToTidy, setTidiesByItself } from '../src/main/organize/toTidyQueue'
import { recordTidyOutcome, learnedContextFor } from '../src/main/organize/tidyFeedback'
import { isStillArriving } from '../src/main/storage/arrivals'
import { getCapture } from '../src/main/storage/history'
import { stableId } from '../src/main/storage/libraryBrowser'
import { startLibraryWatch } from '../src/main/storage/libraryWatch'
import { setApiKey } from '../src/main/storage/secrets'
import { setSettings } from '../src/main/storage/settings'
import { needsTidying } from '../src/shared/needsTidying'
import type { CaptureRecord, ToTidyDraft } from '../src/shared/types'

/** What the text in a picture is, by file name. */
const ocrText = new Map<string, string>()
let sandbox = ''
let library = ''
const realFetch = globalThis.fetch
/** What the pretend Gemini was sent, and what it answers. Null means it is unreachable. */
const sent: Array<{ prompt: string; image: string }> = []
let answer: { suggestedName: string; suggestedProject: string } | null = null

before(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit-arrivals-'))
  library = path.join(sandbox, 'Library')
  fs.mkdirSync(path.join(library, 'Northwind'), { recursive: true })
  process.env.GRABBIT_TEST_DIR = sandbox
  process.env.HOME = sandbox
  setSettings({ destinationFolder: library, organizeProvider: 'gemini' })
  setApiKey('gemini', 'test-key')
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    if (!answer) throw new Error('offline')
    const parts = JSON.parse(init.body).contents[0].parts
    sent.push({
      prompt: parts[1].text,
      image: Buffer.from(parts[0].inline_data.data, 'base64').toString()
    })
    const text = JSON.stringify({ ...answer, confidence: 0.9 })
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }))
  }) as unknown as typeof fetch
  ;(globalThis as { readImageForTest?: unknown }).readImageForTest = (file: string) => ({
    text: ocrText.get(path.basename(file)) ?? '',
    labels: []
  })
  startLibraryWatch()
})

beforeEach(() => {
  setTidiesByItself(true)
  sent.length = 0
  answer = { suggestedName: 'Northwind Pricing Page', suggestedProject: 'Northwind' }
})

after(() => {
  globalThis.fetch = realFetch
  fs.rmSync(sandbox, { recursive: true, force: true })
  // The folder watcher runs for as long as the app does.
  setTimeout(() => process.exit(), 200).unref()
})

async function draftWhen(file: string, phase: ToTidyDraft['phase']): Promise<ToTidyDraft> {
  const id = stableId(file)
  for (let i = 0; i < 100; i++) {
    const draft = getToTidySnapshot().drafts.find((d) => d.captureId === id)
    if (draft?.phase === phase) return draft
    await sleep(100)
  }
  throw new Error(`${path.basename(file)} never became ${phase}`)
}

test('a new macOS screenshot gets a suggestion, and only moves once it is accepted', async () => {
  const file = path.join(library, 'Screenshot 2026-12-31 at 2.30.12\u202fPM.png')
  ocrText.set(path.basename(file), 'Chrome\nFile\nEdit\nnorthwind.com/pricing\nSimple pricing')
  fs.writeFileSync(file, 'picture')

  const draft = await draftWhen(file, 'ready')
  assert.equal(draft.suggestion?.suggestedName, 'Northwind Pricing Page')
  assert.equal(draft.suggestion?.suggestedProject, 'Northwind')
  assert.equal(draft.suggestion?.site, 'northwind.com')
  assert.match(sent[0].prompt, /URL: https:\/\/northwind\.com/)
  assert.deepEqual(fs.readdirSync(path.join(library, 'Northwind')), [])
  assert.equal(fs.readFileSync(file, 'utf8'), 'picture')

  const result = applyOrganize(draft.suggestion!)
  assert.equal(result?.path, path.join(library, 'Northwind', 'Northwind Pricing Page.png'))
  assert.equal(fs.readFileSync(result!.path, 'utf8'), 'picture')
  assert.equal(fs.existsSync(file), false)

  // The next capture of that site can use what was learned, with no window details at all.
  const record = getCapture(result!.captureId)!
  recordTidyOutcome(draft.suggestion, record, result!.captureId)
  const next = { id: 'next', windowSignature: { url: 'https://northwind.com' } } as CaptureRecord
  assert.deepEqual(learnedContextFor(next, ['Northwind']).projects, ['Northwind'])
})

test('with background tidying off, a new file waits in To Tidy until asked', async () => {
  setTidiesByItself(false)
  const file = path.join(library, 'Screenshot 2026-12-31 at 2.30.40\u202fPM.png')
  fs.writeFileSync(file, 'picture')
  await draftWhen(file, 'pending')
  // Longer than a new file is given to finish writing, plus the pause between runs.
  await sleep(4000)
  await draftWhen(file, 'pending')
  assert.equal(sent.length, 0)
  assert.equal(getToTidySnapshot().isWorking, false)

  runNowToTidy([stableId(file)])
  const draft = await draftWhen(file, 'ready')
  assert.equal(draft.suggestion?.suggestedName, 'Northwind Pricing Page')
})

test('a file is not read before it is fully written', async () => {
  const file = path.join(library, 'Screenshot 2026-12-31 at 2.31.00\u202fPM.png')
  fs.writeFileSync(file, 'half')
  for (let i = 0; i < 6; i++) {
    await sleep(400)
    assert.equal(sent.length, 0)
    fs.appendFileSync(file, '+')
  }
  await draftWhen(file, 'ready')
  assert.deepEqual(sent.map((s) => s.image), ['half++++++'])
})

test('while the AI is out of reach, a guess is not offered as a suggestion', async () => {
  answer = null
  const file = path.join(library, 'Screenshot 2026-12-31 at 2.32.00\u202fPM.png')
  ocrText.set(path.basename(file), 'Quarterly Goals')
  fs.writeFileSync(file, 'picture')
  await draftWhen(file, 'empty')
})

test('a file counts as arriving until writing stops', () => {
  const file = path.join(sandbox, 'new.png')
  fs.writeFileSync(file, 'x')
  const now = fs.statSync(file).ctimeMs
  assert.equal(isStillArriving(file, now + 100), true)
  assert.equal(isStillArriving(file, now + 1500), false)
  // A copy keeps its old date, but was still written just now.
  fs.utimesSync(file, new Date(2020, 0), new Date(2020, 0))
  assert.equal(isStillArriving(file, fs.statSync(file).ctimeMs + 100), true)
  fs.writeFileSync(file, '')
  assert.equal(isStillArriving(file, Date.now() + 5000), true)
  assert.equal(isStillArriving(file, Date.now() + 120_000), false)
  assert.equal(isStillArriving(path.join(sandbox, 'gone.png')), false)
})

test('names macOS gives are not kept as real names', () => {
  const inProject = (displayName: string) =>
    needsTidying({ projectTag: 'Northwind', displayName } as CaptureRecord)
  for (const name of [
    'Screenshot 2026-12-31 at 2.30.12\u202fPM',
    'Screenshot 2026-12-31 at 14.30.12',
    'Screenshot 2026-12-31 at 2.30.12\u202fPM (2)',
    'Screenshot 2026-12-31 at 2.30.12 PM 2',
    'Screen Recording 2026-12-31 at 14.30.12',
    'Screen Shot 2020-12-31 at 2.30.12 PM'
  ]) {
    assert.equal(inProject(name), true, name)
  }
  assert.equal(inProject('Northwind Pricing Page'), false)
})

test('the site is read from the address bar, not from file names or addresses in mail', () => {
  assert.equal(siteInText('Chrome\nFile\n8 mobbin.com\nExplore'), 'https://mobbin.com')
  assert.equal(siteInText('https://www.Northwind.com/pricing?id=secret'), 'https://www.northwind.com')
  for (const text of ['main.py', 'README.md', 'index.html', 'sam@northwind.com', 'v1.2.3', 'Read more at northwind.com today']) {
    assert.equal(siteInText(text), undefined, text)
  }
})

test('the menu bar never becomes a project', () => {
  for (const line of ['Finder', 'File', 'Safari File Edit View History', 'Thu Dec 31 2:30 PM', '87%', 'northwind.com']) {
    assert.equal(isScreenChrome(line), true, line)
  }
  assert.equal(isScreenChrome('Travel Plans'), false)
  const suggestion = finalizeSuggestion({
    captureId: 'a',
    raw: { name: null, project: null, confidence: 0.4 },
    provider: 'heuristic',
    signals: {
      ocr: 'Safari File Edit View History\nThu Dec 31 2:30 PM\nTravel Plans',
      displayName: 'Screenshot 2026-12-31 at 2.30.12 PM'
    }
  })
  assert.equal(suggestion?.suggestedProject, 'Travel Plans')
})

test('a topic folder is suggested when the capture is about its subject, and only then', () => {
  const existingProjects = ['Northwind', 'Travel Plans', 'Kitchen Remodel']
  const suggest = (name: string, project: string, ocr: string) =>
    finalizeSuggestion({
      captureId: 'a',
      raw: { name, project, confidence: 0.75 },
      provider: 'appleFM',
      signals: { ocr, existingProjects },
      requireGroundedProject: true
    })
  const folders = (s: ReturnType<typeof suggest>) => s?.projectRecommendations?.map((r) => r.project)

  const kitchen = suggest('Kitchen cabinet comparison', 'Kitchen Remodel', 'Compare cabinets')
  assert.equal(kitchen?.suggestedProject, 'Kitchen Remodel')

  // Only a word on the page: a choice to pick, not the first suggestion.
  const trip = suggest('Lisbon Porto Itinerary', 'Travel Plans', 'Lisbon and Porto\n2 travelers')
  assert.notEqual(trip?.suggestedProject, 'Travel Plans')
  assert.ok(folders(trip)?.includes('Travel Plans'))

  for (const [name, ocr] of [
    ['Late Night Jazz Playlist', 'Late Night Jazz'],
    ['Phone plans comparison', 'Compare phone plans']
  ]) {
    assert.ok(!folders(suggest(name, 'Travel Plans', ocr))?.includes('Travel Plans'), name)
  }
})
