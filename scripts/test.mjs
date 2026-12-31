/** Run tests/*.test.ts with Node's built-in runner. */
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { bundle } from './lib-bundle.mjs'

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts')).map((f) => path.join('tests', f))

/**
 * Tests run in plain Node. Code that needs Electron gets a stand-in, and so does the Mac
 * helper, so no test can ever reach the real Trash.
 */
const standIns = {
  name: 'stand-ins',
  setup(build) {
    const use = (name) => () => ({ path: path.resolve('tests/standIns', name) })
    build.onResolve({ filter: /^electron$/ }, use('electron.ts'))
    build.onResolve({ filter: /^electron-store$/ }, use('electronStore.ts'))
    build.onResolve({ filter: /\/nativeHelper$/ }, use('nativeHelper.ts'))
    build.onResolve({ filter: /\/tray$/ }, use('tray.ts'))
  }
}
const dir = await bundle(files, [standIns])
const outputs = readdirSync(dir).map((f) => path.join(dir, f))
const { status } = spawnSync(process.execPath, ['--test', ...outputs], { stdio: 'inherit' })
rmSync(dir, { recursive: true, force: true })
process.exit(status ?? 1)
