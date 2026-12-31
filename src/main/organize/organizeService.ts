/**
 * Tidy pipeline — mirrors CaptureClassifier.swift order:
 * preferred AI (Gemini / OpenAI-compat vision when connected+selected, else Apple FM)
 * → remaining AI fallback → strong window/OCR signals only (no weak app-name heuristic).
 */
import type {
  CaptureLocationSnapshot,
  CaptureRecord,
  OrganizeApplyResult,
  OrganizeProvider,
  OrganizeSuggestion
} from '../../shared/types'
import {
  getCapture,
  moveCaptureToProject,
  renameCaptureFile,
  sanitizeProjectFolderName,
  updateCapture
} from '../storage/history'
import { getSettings } from '../storage/settings'
import { getApiKey, peekApiKey } from '../storage/secrets'
import { helperAppleFMSuggest, helperOcr, getHelperStatus } from '../helper/nativeHelper'
import { ensureLocalFile, getCloudAvailability } from '../storage/cloudFile'
import { ensureVideoCoverImage, existingLocalThumb, isVideoFilePath } from '../storage/videoCover'
import { geminiOrganize } from './gemini'
import { openAICompatOrganize } from './openaiCompat'
import {
  buildAppleFMPayload,
  finalizeSuggestion,
  inventProjectFromSignals,
  sanitized,
  type VisionOrganizeResult
} from './shared'
import { siteInText } from './screenText'
import { learnedContextFor } from './tidyFeedback'
import { hostOf } from './tidyLearning'
import { readImageContents } from '../storage/imageContents'
import { listProjectFolders, stableId } from '../storage/libraryBrowser'
import { isVisualFile } from '../../shared/mediaFiles'
import fs from 'fs'
import path from 'path'

export interface SuggestOrganizeOptions {
  /**
   * When false (batch To Tidy), never materialize cloud-only originals —
   * use local thumbs for vision and skip OCR. Default true for explicit AO.
   */
  allowDownload?: boolean
  /**
   * When false (default), cloud providers only run if the API key is already
   * warm in memory. Avoids sync safeStorage/Keychain decrypt on the main
   * thread (Application Not Responding). Prefer leaving this false — unlock
   * keys from Settings connect instead of during Library Tidy.
   */
  allowKeychainUnlock?: boolean
}

function emptySuggestion(captureId: string, provider: OrganizeSuggestion['provider']): OrganizeSuggestion {
  return {
    captureId,
    suggestedName: null,
    suggestedProject: null,
    confidence: 0,
    rationale: 'No usable rename or project suggestion',
    provider
  }
}

/** True when a cloud key is already decrypted in-process (never touches Keychain). */
function cloudKeyReady(provider: OrganizeProvider): boolean {
  if (provider === 'gemini') return Boolean(peekApiKey('gemini'))
  if (provider === 'openAICompat') return Boolean(peekApiKey('openAICompat'))
  return false
}

/** Deterministic fallback when AI unavailable — only strong window/title signals. */
function strongSignalSuggestion(captureId: string): OrganizeSuggestion | null {
  const capture = getCapture(captureId)
  if (!capture) return null
  const sig = capture.windowSignature
  const title = sig?.windowTitle?.trim()
  const project = sig?.url
    ? (() => {
        try {
          const host = new URL(sig.url!).hostname.replace(/^www\./, '')
          return host.split('.')[0] || null
        } catch {
          return null
        }
      })()
    : null

  // Skip IDE chrome titles
  const chrome = /agents|chat session|new chat|untitled/i
  let name: string | null = null
  if (title && !chrome.test(title) && title.split(/\s+/).length >= 2) {
    name = title.replace(/[\\/?:*|"<>]/g, '-').slice(0, 80)
  }

  // Grounding applied in suggestOrganize via finalize when used as fallback.
  if (!name && !project) return null
  return {
    captureId,
    suggestedName: name,
    suggestedProject: project,
    confidence: 0.55,
    rationale: 'From window / URL signals',
    provider: 'heuristic'
  }
}

export async function suggestOrganize(
  captureId: string,
  opts?: SuggestOrganizeOptions
): Promise<OrganizeSuggestion> {
  const capture = getCapture(captureId)
  // Never read, or send to an AI provider, a file that is not an image or video.
  if (!capture || !isVisualFile(capture.path)) return emptySuggestion(captureId, 'heuristic')

  const allowDownload = opts?.allowDownload !== false
  // Default false — sync Keychain decrypt during Tidy freezes the app (ANR).
  const allowKeychainUnlock = opts?.allowKeychainUnlock === true
  const resolveCloudKey = (provider: 'gemini' | 'openAICompat'): string | null => {
    const warm = peekApiKey(provider)
    if (warm) return warm
    if (!allowKeychainUnlock) return null
    return getApiKey(provider)
  }
  const availability = await getCloudAvailability(capture.path)
  const cloudOnly =
    availability.state === 'cloudOnly' || availability.state === 'downloading'
  const localThumb =
    capture.thumbnailPath && pathExists(capture.thumbnailPath) ? capture.thumbnailPath : null

  // Explicit organize may hydrate; batch To Tidy stays on local thumbs only.
  if (cloudOnly && allowDownload) {
    await ensureLocalFile(capture.path, { reason: 'organize' })
  }

  const settings = getSettings()
  const existingProjects = listProjectFolders()
  let imagePath: string
  if (cloudOnly && !allowDownload) {
    imagePath = localThumb || ''
  } else if (capture.kind === 'screenshot') {
    imagePath = capture.path
  } else {
    let thumb = localThumb
    if (!thumb && (!cloudOnly || allowDownload)) {
      await ensureVideoCoverImage(capture.path)
      thumb = existingLocalThumb(capture.path) ?? null
      if (thumb) updateCapture(capture.id, { thumbnailPath: thumb })
    }
    imagePath = thumb || capture.path
  }

  // Text of the picture, or of a recording's cover. The helper's plain OCR covers a helper
  // that was built before it could read images for search too.
  const canOcr =
    imagePath && !isVideoFilePath(imagePath) && pathExists(imagePath) && (!cloudOnly || allowDownload)
  const ocr =
    (await readImageContents(capture.path))?.text ?? (canOcr ? await helperOcr(imagePath) : '')
  // macOS screenshots don't say which page they show, but the address bar may be in the picture.
  const url = capture.windowSignature?.url ?? siteInText(ocr)
  const sig = url ? { ...capture.windowSignature, url } : capture.windowSignature
  const preferred = settings.organizeProvider
  const preferCloud =
    (preferred === 'gemini' || preferred === 'openAICompat') && cloudKeyReady(preferred)

  const signals = {
    ocr,
    windowTitle: sig?.windowTitle,
    url: sig?.url,
    appName: sig?.appName,
    displayName: capture.displayName || path.parse(capture.path).name,
    existingProjects
  }

  const learned = learnedContextFor({ ...capture, windowSignature: sig }, existingProjects)
  const organizingStyle = settings.organizingStyle

  const finalize = (
    raw: VisionOrganizeResult,
    provider: OrganizeSuggestion['provider'],
    requireGroundedProject = false
  ): OrganizeSuggestion | null => {
    const suggestion = finalizeSuggestion({
      captureId,
      raw,
      provider,
      signals,
      requireGroundedProject,
      learned
    })
    return suggestion && { ...suggestion, site: hostOf(url) }
  }

  const fromGemini = async (): Promise<OrganizeSuggestion | null> => {
    const key = resolveCloudKey('gemini')
    if (!key || !imagePath) return null
    try {
      const result = await geminiOrganize({
        imagePath,
        ocrText: ocr,
        windowInfo: sig,
        existingProjects,
        learned,
        organizingStyle,
        apiKey: key
      })
      if (!result) return null
      return finalize(result, 'gemini')
    } catch (err) {
      console.warn('Gemini organize failed', err)
      return null
    }
  }

  const fromOpenAICompat = async (): Promise<OrganizeSuggestion | null> => {
    const key = resolveCloudKey('openAICompat')
    if (!key || !imagePath) return null
    try {
      const result = await openAICompatOrganize({
        imagePath,
        ocrText: ocr,
        windowInfo: sig,
        existingProjects,
        learned,
        organizingStyle,
        apiKey: key
      })
      if (!result) return null
      return finalize(result, 'openAICompat')
    } catch (err) {
      console.warn('OpenAI-compat organize failed', err)
      return null
    }
  }

  const fromPreferredCloud = async (): Promise<OrganizeSuggestion | null> => {
    if (preferred === 'openAICompat') return fromOpenAICompat()
    if (preferred === 'gemini') return fromGemini()
    return null
  }

  const fromAppleFM = async (requireGroundedProject: boolean): Promise<OrganizeSuggestion | null> => {
    const helper = await getHelperStatus()
    if (!helper.appleFMAvailable) return null
    const prompt = buildAppleFMPayload({
      ocr,
      windowInfo: sig,
      existingProjects,
      // A recording without a cover falls back to the movie itself — not an image.
      imagePath: imagePath && !isVideoFilePath(imagePath) ? imagePath : null,
      learned,
      organizingStyle
    })
    try {
      const fm = await helperAppleFMSuggest(prompt)
      if (!fm?.name && !fm?.project) return null
      return finalize(
        {
          name: fm.name || null,
          project: fm.project || null,
          confidence: 0.75,
          rationale: fm.rationale
        },
        'appleFM',
        requireGroundedProject
      )
    } catch (err) {
      console.warn('Apple FM organize failed', err)
      return null
    }
  }

  // Preferred path first.
  if (preferCloud) {
    const cloud = await fromPreferredCloud()
    if (cloud) return cloud
  } else if (preferred === 'appleFM') {
    // Prefer on-device; require grounding so library attractors are dropped.
    const fm = await fromAppleFM(true)
    if (fm) return fm
  }

  // Cloud preferred but empty/failed → Apple FM before heuristics.
  if (preferCloud) {
    const fm = await fromAppleFM(false)
    if (fm) return fm
  }

  // Remaining cloud providers. Never when Apple FM was chosen: captures then stay on this Mac.
  const allowCloud = preferred !== 'appleFM'
  if (allowCloud && (!preferCloud || preferred !== 'gemini')) {
    const gemini = await fromGemini()
    if (gemini) return gemini
  }
  if (allowCloud && (!preferCloud || preferred !== 'openAICompat')) {
    const open = await fromOpenAICompat()
    if (open) return open
  }

  // Apple FM last AI chance when it was not preferred and cloud also failed/unavailable.
  if (preferred !== 'appleFM' && !preferCloud) {
    const fm = await fromAppleFM(false)
    if (fm) return fm
  }

  const signal = strongSignalSuggestion(captureId)
  if (signal) {
    const scrubbed = finalize(
      {
        name: signal.suggestedName,
        project: signal.suggestedProject,
        confidence: signal.confidence,
        rationale: signal.rationale
      },
      'heuristic',
      true
    )
    if (scrubbed) return scrubbed
  }

  // Always invent a real project name from capture signals rather than a placeholder.
  const invented = inventProjectFromSignals(signals)
  if (invented) {
    const fallback = finalize(
      {
        name: null,
        project: invented,
        confidence: 0.4,
        rationale: 'Invented project from capture signals',
        projectRecommendations: [
          { project: invented, reason: 'New project based on what’s in this capture' }
        ]
      },
      'heuristic',
      false
    )
    if (fallback) return fallback
  }

  // Nothing grounded enough to invent a name — surface empty so UI can retry.
  return emptySuggestion(captureId, preferred === 'appleFM' ? 'appleFM' : 'heuristic')
}

function pathExists(p: string): boolean {
  try {
    return fs.existsSync(p)
  } catch {
    return false
  }
}

export function snapshotCapture(captureId: string): CaptureLocationSnapshot | null {
  const item = getCapture(captureId)
  if (!item) return null
  return {
    name: item.displayName || path.parse(item.path).name,
    directoryPath: path.dirname(item.path),
    projectTag: item.projectTag
  }
}

function toApplyResult(record: CaptureRecord | undefined): OrganizeApplyResult | null {
  if (!record) return null
  return {
    captureId: stableId(record.path),
    path: record.path,
    name: record.displayName || path.parse(record.path).name,
    projectTag: record.projectTag
  }
}

/** Returns `null` on failure or the post-move record info. */
export function applyOrganize(suggestion: OrganizeSuggestion): OrganizeApplyResult | null {
  let latest: CaptureRecord | undefined = getCapture(suggestion.captureId)
  if (!latest) return null
  const name = sanitized(suggestion.suggestedName)
  if (name) {
    // Prefer the live record id (path hash) — suggestion.captureId can lag after remaps.
    const renamed = renameCaptureFile(latest.id, name)
    if (!renamed) return null
    latest = renamed
  }
  if (suggestion.suggestedProject !== undefined && suggestion.suggestedProject !== null) {
    // Model junk was filtered when the suggestion was made. By now this can be the
    // user's own folder name, so only make it safe to use as a folder.
    const cleaned = sanitizeProjectFolderName(suggestion.suggestedProject)
    const project =
      listProjectFolders().find((p) => p.toLowerCase() === cleaned?.toLowerCase()) ?? cleaned
    const moved = moveCaptureToProject(latest.id, project || undefined)
    if (!moved) return null
    latest = moved
  }
  return toApplyResult(latest)
}

export function revertOrganize(
  snapshot: CaptureLocationSnapshot & { captureId: string }
): OrganizeApplyResult | null {
  const item = getCapture(snapshot.captureId)
  if (!item) return null
  let latest = renameCaptureFile(snapshot.captureId, snapshot.name) ?? item
  latest = moveCaptureToProject(latest.id, snapshot.projectTag) ?? latest
  latest =
    updateCapture(latest.id, {
      displayName: snapshot.name,
      projectTag: snapshot.projectTag
    }) ?? latest
  return toApplyResult(latest)
}
