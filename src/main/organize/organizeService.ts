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
  updateCapture
} from '../storage/history'
import { getSettings } from '../storage/settings'
import { getApiKey } from '../storage/secrets'
import { helperAppleFMSuggest, helperOcr, getHelperStatus } from '../helper/nativeHelper'
import { geminiOrganize } from './gemini'
import { openAICompatOrganize } from './openaiCompat'
import { scrubOrganizeFields } from './shared'
import { listProjectFolders, stableId } from '../storage/libraryBrowser'
import fs from 'fs'
import path from 'path'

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

function usable(s: OrganizeSuggestion): boolean {
  return Boolean(s.suggestedName?.trim() || s.suggestedProject?.trim())
}

function cloudKeyReady(provider: OrganizeProvider): boolean {
  if (provider === 'gemini') return Boolean(getApiKey('gemini'))
  if (provider === 'openAICompat') return Boolean(getApiKey('openAICompat'))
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

export async function suggestOrganize(captureId: string): Promise<OrganizeSuggestion> {
  const capture = getCapture(captureId)
  if (!capture) return emptySuggestion(captureId, 'heuristic')

  const settings = getSettings()
  const existingProjects = listProjectFolders()
  const imagePath =
    capture.kind === 'screenshot'
      ? capture.path
      : capture.thumbnailPath && pathExists(capture.thumbnailPath)
        ? capture.thumbnailPath
        : capture.path

  const ocr = capture.kind === 'screenshot' ? await helperOcr(capture.path) : ''
  const sig = capture.windowSignature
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

  const finalize = (
    raw: { name?: string | null; project?: string | null; confidence: number; rationale?: string },
    provider: OrganizeSuggestion['provider'],
    requireGroundedProject = false
  ): OrganizeSuggestion | null => {
    const scrubbed = scrubOrganizeFields({
      name: raw.name,
      project: raw.project,
      signals,
      requireGroundedProject
    })
    if (!scrubbed) return null
    const suggestion: OrganizeSuggestion = {
      captureId,
      suggestedName: scrubbed.name,
      suggestedProject: scrubbed.project,
      confidence: raw.confidence,
      rationale: raw.rationale,
      provider
    }
    return usable(suggestion) ? suggestion : null
  }

  const fromGemini = async (): Promise<OrganizeSuggestion | null> => {
    if (!getApiKey('gemini')) return null
    try {
      const result = await geminiOrganize({
        imagePath,
        ocrText: ocr,
        windowInfo: sig,
        existingProjects
      })
      if (!result) return null
      return finalize(result, 'gemini')
    } catch (err) {
      console.warn('Gemini organize failed', err)
      return null
    }
  }

  const fromOpenAICompat = async (): Promise<OrganizeSuggestion | null> => {
    if (!getApiKey('openAICompat')) return null
    try {
      const result = await openAICompatOrganize({
        imagePath,
        ocrText: ocr,
        windowInfo: sig,
        existingProjects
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

  if (preferCloud) {
    const cloud = await fromPreferredCloud()
    if (cloud) return cloud
  }

  const helper = await getHelperStatus()
  if (settings.organizeProvider === 'appleFM' && helper.appleFMAvailable) {
    const prompt = JSON.stringify({
      ocr: ocr.slice(0, 3000),
      windowTitle: sig?.windowTitle,
      appName: sig?.appName,
      bundleID: sig?.bundleID,
      url: sig?.url,
      existingProjects: existingProjects.slice(0, 40)
    })
    const fm = await helperAppleFMSuggest(prompt)
    if (fm?.name || fm?.project) {
      // Require grounded projects so SIMnet-style library attractors fall through to vision.
      const suggestion = finalize(
        {
          name: fm.name || null,
          project: fm.project || null,
          confidence: 0.75,
          rationale: fm.rationale
        },
        'appleFM',
        true
      )
      if (suggestion) return suggestion
    }
  }

  // Cloud fallbacks when preferred path failed / unavailable but a key exists
  if (!preferCloud || preferred !== 'gemini') {
    const gemini = await fromGemini()
    if (gemini) return gemini
  }
  if (!preferCloud || preferred !== 'openAICompat') {
    const open = await fromOpenAICompat()
    if (open) return open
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

  // Swift returns nil when unclear — surface empty so UI shows “No suggestions”
  return emptySuggestion(
    captureId,
    settings.organizeProvider === 'appleFM' ? 'appleFM' : 'heuristic'
  )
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
  const name = suggestion.suggestedName?.trim()
  if (name) {
    // Prefer the live record id (path hash) — suggestion.captureId can lag after remaps.
    const renamed = renameCaptureFile(latest.id, name)
    if (!renamed) return null
    latest = renamed
  }
  if (suggestion.suggestedProject !== undefined && suggestion.suggestedProject !== null) {
    const project = suggestion.suggestedProject.trim()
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
