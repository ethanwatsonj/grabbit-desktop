/**
 * How often does Tidy pick the folder you already chose?
 *
 *   npm run eval:tidy              50 filed images, on-device model with the image
 *   npm run eval:tidy -- --text    same, without the image
 *   npm run eval:tidy -- --n=20 --verbose
 *
 * Reads your real library but never changes it, and only uses Apple's
 * on-device model. Results print folder names, so don't commit them.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { bundle } from './lib-bundle.mjs'

const exec = promisify(execFile)
const args = process.argv.slice(2)
const flag = (n) => args.includes(`--${n}`)
const value = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
const LIMIT = Number(value('n') ?? 50)
const HELPER = value('helper') ?? 'native/helper/.build/release/grabbit-helper'
const WORKERS = 3

const support = path.join(homedir(), 'Library/Application Support/Grabbit')
const root = value('library') ?? readFileSync(path.join(support, 'destinationFolderPath.txt'), 'utf8').trim()
const folders = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
  .map((e) => e.name)
  .sort((a, b) => a.localeCompare(b))

// Same captures every run, spread across folders. Skips files only in iCloud.
const perFolder = folders.map((folder) =>
  readdirSync(path.join(root, folder))
    .filter((n) => !n.startsWith('.') && /\.(png|jpe?g|webp|heic)$/i.test(n))
    .map((n) => path.join(root, folder, n))
    .filter((file) => statSync(file).blocks > 0)
    .map((file) => ({ file, folder, key: createHash('sha1').update(file).digest('hex') }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
)
const cases = []
for (let i = 0; cases.length < LIMIT && perFolder.some((l) => l[i]); i++) {
  for (const list of perFolder) if (list[i] && cases.length < LIMIT) cases.push(list[i])
}

const dir = await bundle(['src/main/organize/shared.ts'])
const { buildAppleFMPayload, finalizeSuggestion } = await import(path.join(dir, 'shared.mjs'))
rmSync(dir, { recursive: true, force: true })

const helper = async (a) => {
  try {
    return JSON.parse((await exec(HELPER, a, { timeout: 60_000 })).stdout)
  } catch {
    return null
  }
}
const same = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase())

const rows = []
async function worker(queue) {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const ocr = (await helper(['ocr', c.file]))?.text ?? ''
    const fm = await helper([
      'apple-fm',
      'suggest',
      buildAppleFMPayload({ ocr, existingProjects: folders, imagePath: flag('text') ? null : c.file })
    ])
    const s = finalizeSuggestion({
      captureId: c.key,
      raw: { name: fm?.name, project: fm?.project, confidence: 0.75 },
      provider: 'appleFM',
      signals: { ocr, existingProjects: folders }
    })
    rows.push({ folder: c.folder, model: fm?.project, tidy: s?.suggestedProject, name: s?.suggestedName, failed: !fm })
  }
}
const queue = [...cases]
await Promise.all(Array.from({ length: WORKERS }, () => worker(queue)))

const count = (f) => rows.filter(f).length
const known = (p) => folders.some((f) => same(f, p))
if (flag('verbose')) {
  for (const r of rows) console.log(`${r.folder} | model: ${r.model ?? '-'} | tidy: ${r.tidy ?? '-'} | ${r.name ?? '-'}`)
}
console.log(`Captures checked:            ${rows.length}`)
console.log(`Tidy chose your folder:      ${count((r) => same(r.tidy, r.folder))}`)
console.log(`Model chose your folder:     ${count((r) => same(r.model, r.folder))} (before filtering)`)
console.log(`Tidy proposed a new folder:  ${count((r) => r.tidy && !known(r.tidy))}`)
console.log(`Tidy gave a usable name:     ${count((r) => r.name)}`)
console.log(`Model calls that failed:     ${count((r) => r.failed)}`)
