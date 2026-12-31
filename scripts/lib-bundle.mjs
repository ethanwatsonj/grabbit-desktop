/** Bundle one TypeScript entry to a temp file, so plain Node can import it. */
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export async function bundle(entries, plugins = []) {
  const outdir = mkdtempSync(path.join(tmpdir(), 'grabbit-bundle-'))
  await build({
    entryPoints: entries,
    outdir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
    logLevel: 'warning',
    plugins
  })
  return outdir
}
