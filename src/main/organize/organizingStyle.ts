/**
 * On-demand AI summary of how the user organizes their capture library.
 * Apple FM or Gemini only — result persisted as read-only Settings fields.
 */
import path from 'path'
import type { AppSettings, OrganizingStyleProvider } from '../../shared/types'
import { getHelperStatus, helperAppleFMDescribe } from '../helper/nativeHelper'
import { getApiKey, hasApiKey } from '../storage/secrets'
import { getSettings, setSettings } from '../storage/settings'
import { listFilesInDestination, listProjectFolders } from '../storage/libraryBrowser'
import { resolveDestination } from '../storage/destination'
import { geminiDescribeText } from './gemini'

const SAMPLE_CAP = 100

export type DescribeOrganizingStyleResult =
  | {
      ok: true
      organizingStyle: string
      organizingStyleUpdatedAt: string
      organizingStyleProvider: OrganizingStyleProvider
      settings: AppSettings
    }
  | { ok: false; error: string }

function buildCorpusPrompt(): { prompt: string; sampleCount: number } | { error: string } {
  const root = resolveDestination()
  const projects = listProjectFolders()
  const files = listFilesInDestination('all')
  if (files.length === 0 && projects.length === 0) {
    return { error: 'Library is empty — capture something first, then describe again.' }
  }

  const samples = files.slice(0, SAMPLE_CAP)
  let inProject = 0
  let atRoot = 0
  const folderCounts = new Map<string, number>()

  for (const file of files) {
    if (file.projectTag) {
      inProject += 1
      folderCounts.set(file.projectTag, (folderCounts.get(file.projectTag) ?? 0) + 1)
    } else {
      atRoot += 1
    }
  }

  const topFolders = Array.from(folderCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20)
    .map(([name, count]) => `${name} (${count})`)

  const sampleLines = samples.map((f) => {
    const rel = path.relative(root, f.path).split(path.sep).join('/')
    return `- [${f.kind}] ${rel || f.displayName || path.basename(f.path)}`
  })

  const total = files.length
  const rootPct = total ? Math.round((atRoot / total) * 100) : 0
  const projectPct = total ? Math.round((inProject / total) * 100) : 0

  const prompt = `You analyze how a macOS user organizes screenshots and screen recordings in a single destination folder.

Write 2–4 sentences describing THEIR organizing style. Cover:
- Primary axis (by project/product, by app, flat root, by date, by type/device, mixed, or unclear)
- Naming habits (descriptive titles, timestamps, defaults like "Screenshot …", mixed)
- Consistency (disciplined folders vs mostly flat with a few projects)

Be concrete and grounded in the data below. Do not invent folders that are not listed.
Return JSON only: { "description": "..." }

Destination root: ${root}
Project folders (${projects.length}): ${projects.length ? projects.join(', ') : '(none)'}
Top folders by file count: ${topFolders.length ? topFolders.join(', ') : '(none)'}
Totals: ${total} files — ${projectPct}% in a project folder, ${rootPct}% at root
Sample paths (newest first, up to ${SAMPLE_CAP}):
${sampleLines.length ? sampleLines.join('\n') : '(no files)'}`

  return { prompt, sampleCount: samples.length }
}

async function fromAppleFM(prompt: string): Promise<{ description: string } | { error: string }> {
  const helper = await getHelperStatus()
  if (!helper.appleFMAvailable) return { error: 'Apple FM unavailable' }
  const description = await helperAppleFMDescribe(prompt)
  if (!description?.trim()) return { error: 'Apple FM returned empty' }
  return { description: description.trim() }
}

async function fromGemini(prompt: string): Promise<{ description: string } | { error: string }> {
  if (!hasApiKey('gemini')) return { error: 'Gemini API key missing' }
  const result = await geminiDescribeText(prompt)
  if (result.ok) return { description: result.description }
  return { error: result.error }
}

function styleProviderLabel(provider: OrganizingStyleProvider): string {
  return provider === 'appleFM' ? 'Apple FM' : 'Gemini'
}

function buildDescribeFailureError(
  attempted: OrganizingStyleProvider[],
  errors: Partial<Record<OrganizingStyleProvider, string>>
): string {
  if (attempted.length === 0) {
    return 'Connect Gemini or enable Apple FM before describing organize style.'
  }

  const parts = attempted.map((provider) => {
    const detail = errors[provider]?.trim()
    const label = styleProviderLabel(provider)
    return detail ? `${label}: ${detail}` : `${label} failed or returned empty`
  })

  if (attempted.length === 1) {
    return `Could not describe organize style — ${parts[0]}.`
  }
  return `Could not describe organize style — ${parts.join('; ')}.`
}

export async function describeOrganizingStyle(): Promise<DescribeOrganizingStyleResult> {
  const built = buildCorpusPrompt()
  if ('error' in built) return { ok: false, error: built.error }
  const described = resolveDestination()

  const settings = getSettings()
  const preferred = settings.organizeProvider
  const helper = await getHelperStatus()
  const geminiReady = hasApiKey('gemini')
  const appleReady = helper.appleFMAvailable

  if (!geminiReady && !appleReady) {
    return {
      ok: false,
      error: 'Connect Gemini or enable Apple FM before describing organize style.'
    }
  }

  type Attempt = {
    provider: OrganizingStyleProvider
    run: () => Promise<{ description: string } | { error: string }>
  }
  const attempts: Attempt[] = []

  if (preferred === 'appleFM' && appleReady) {
    attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
    if (geminiReady) attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
  } else if (preferred === 'gemini' && geminiReady) {
    attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
    if (appleReady) attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
  } else {
    // openAICompat preferred, or preferred provider not ready — Gemini then Apple FM
    if (geminiReady) attempts.push({ provider: 'gemini', run: () => fromGemini(built.prompt) })
    if (appleReady) attempts.push({ provider: 'appleFM', run: () => fromAppleFM(built.prompt) })
  }

  const errors: Partial<Record<OrganizingStyleProvider, string>> = {}
  const attempted = attempts.map((a) => a.provider)

  for (const attempt of attempts) {
    try {
      const result = await attempt.run()
      if ('error' in result) {
        errors[attempt.provider] = result.error
        continue
      }
      if (resolveDestination() !== described) {
        return { ok: false, error: 'You switched folders while this ran. Describe this folder again.' }
      }
      const updatedAt = new Date().toISOString()
      const next = setSettings({
        organizingStyle: result.description,
        organizingStyleUpdatedAt: updatedAt,
        organizingStyleProvider: attempt.provider
      })
      return {
        ok: true,
        organizingStyle: next.organizingStyle!,
        organizingStyleUpdatedAt: updatedAt,
        organizingStyleProvider: attempt.provider,
        settings: next
      }
    } catch (err) {
      errors[attempt.provider] = err instanceof Error ? err.message : String(err)
      console.warn(`organize-style ${attempt.provider} failed`, err)
    }
  }

  return {
    ok: false,
    error: buildDescribeFailureError(attempted, errors)
  }
}
