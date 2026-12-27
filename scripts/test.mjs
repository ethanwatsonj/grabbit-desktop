/** Run tests/*.test.ts with Node's built-in runner. */
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { bundle } from './lib-bundle.mjs'

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts')).map((f) => path.join('tests', f))
const dir = await bundle(files)
const outputs = readdirSync(dir).map((f) => path.join(dir, f))
const { status } = spawnSync(process.execPath, ['--test', ...outputs], { stdio: 'inherit' })
rmSync(dir, { recursive: true, force: true })
process.exit(status ?? 1)
