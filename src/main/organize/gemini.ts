/**
 * BYOK Gemini vision Tidy — ported from
 * archive/swiftui CaptureClassifierCloud.swift
 */
import fs from 'fs'
import { getApiKey } from '../storage/secrets'
import {
  buildOrganizePrompt,
  mimeForPath,
  parseOrganizeJson,
  type VisionOrganizeResult
} from './shared'
import type { LearnedContext } from './tidyLearning'

export type GeminiOrganizeResult = VisionOrganizeResult

const MODEL_CANDIDATES = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']
/** Keep the To Tidy background drain moving when a model stalls. */
const FETCH_TIMEOUT_MS = 45_000

async function jpegBase64FromPath(filePath: string): Promise<string | null> {
  try {
    if (!fs.existsSync(filePath)) return null
    const buf = fs.readFileSync(filePath)
    return buf.toString('base64')
  } catch {
    return null
  }
}

async function requestModel(
  modelID: string,
  apiKey: string,
  prompt: string,
  imageBase64: string,
  mimeType: string
): Promise<GeminiOrganizeResult | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelID}:generateContent`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
            { text: prompt }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            suggestedName: {
              type: 'STRING',
              description:
                '3–7 word filename from visible image content (art: scene description; not IDE chrome, catalog IDs, or prompt-echo phrases like Auto Organize / Product Workspace)'
            },
            suggestedProject: {
              type: 'STRING',
              description:
                'Short folder name only (1–4 words, ~40 chars) invented from visible image content (product/brand/site title), or "Artwork"/"People" when those apply — never "New Project", sentences, or thinking aloud'
            },
            confidence: {
              type: 'NUMBER',
              description: 'Confidence from 0 to 1'
            },
            projectRecommendations: {
              type: 'ARRAY',
              description:
                '2–3 {project, reason} items: primary first, another genuine alternate when available, and a new project name option',
              items: {
                type: 'OBJECT',
                properties: {
                  project: {
                    type: 'STRING',
                    description:
                      'Short folder name only (1–4 words). No sentences, commas, or reasoning — put that in reason'
                  },
                  reason: {
                    type: 'STRING',
                    description: 'One short sentence explaining why this folder fits'
                  }
                },
                required: ['project', 'reason']
              }
            },
            recommendDiscard: {
              type: 'BOOLEAN',
              description:
                'True only when the capture clearly looks accidental, blank, heavily blurred, or severely miscropped (e.g. a cut-off sliver of a dock or window edge)'
            },
            discardReason: {
              type: 'STRING',
              description:
                'When recommendDiscard is true, one short plain sentence explaining why this capture should be moved to Trash or retaken'
            }
          },
          required: ['suggestedName', 'suggestedProject', 'confidence']
        }
      }
    })
  })

  if (!res.ok) {
    const text = await res.text()
    console.warn(`Gemini ${modelID} HTTP ${res.status}: ${text.slice(0, 200)}`)
    // High demand / rate limit — don't burn the rest of the candidate list.
    if (res.status === 429 || res.status === 503) {
      throw new Error(`Gemini ${modelID} HTTP ${res.status}`)
    }
    return null
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const text =
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n')?.trim() ?? ''
  return parseOrganizeJson(text)
}

export async function geminiOrganize(opts: {
  imagePath: string
  ocrText: string
  windowInfo?: import('../../shared/types').WindowSignature | null
  existingProjects?: string[]
  learned?: LearnedContext | null
  organizingStyle?: string | null
  /**
   * Caller must pass a warm key. Do not fall back to getApiKey here —
   * sync Keychain decrypt can ANR the library during Tidy.
   */
  apiKey?: string
}): Promise<GeminiOrganizeResult | null> {
  const key = opts.apiKey?.trim() || null
  if (!key) return null

  const imageBase64 = await jpegBase64FromPath(opts.imagePath)
  if (!imageBase64) {
    console.warn('Gemini organize skipped: could not read capture image')
    return null
  }

  const prompt = buildOrganizePrompt({
    windowInfo: opts.windowInfo,
    ocrText: opts.ocrText,
    existingProjects: opts.existingProjects ?? [],
    learned: opts.learned,
    organizingStyle: opts.organizingStyle
  })
  const mime = mimeForPath(opts.imagePath)

  for (const modelID of MODEL_CANDIDATES) {
    try {
      const suggestion = await requestModel(modelID, key, prompt, imageBase64, mime)
      if (suggestion) return suggestion
    } catch (err) {
      console.warn(`Gemini ${modelID} failed`, err)
      const msg = err instanceof Error ? err.message : String(err)
      // Capacity / rate-limit — stop burning sibling models on the same outage.
      if (/\bHTTP 429\b|\bHTTP 503\b/.test(msg)) return null
    }
  }
  return null
}

function parseDescriptionJson(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  let json: Record<string, unknown> | null = null
  try {
    json = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (match) {
      try {
        json = JSON.parse(match[0]) as Record<string, unknown>
      } catch {
        return null
      }
    }
  }
  if (!json) return null
  const description = typeof json.description === 'string' ? json.description.trim() : ''
  return description || null
}

export type GeminiDescribeTextResult =
  | { ok: true; description: string }
  | { ok: false; error: string }

function summarizeGeminiHttpError(status: number, body: string): string {
  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 160)
  if (snippet) return `HTTP ${status}: ${snippet}`
  return `HTTP ${status}`
}

async function requestTextModel(
  modelID: string,
  apiKey: string,
  prompt: string
): Promise<{ description: string } | { error: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelID}:generateContent`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            description: {
              type: 'STRING',
              description: '2–4 sentence summary of how this user organizes captures'
            }
          },
          required: ['description']
        }
      }
    })
  })

  if (!res.ok) {
    const text = await res.text()
    const error = summarizeGeminiHttpError(res.status, text)
    console.warn(`Gemini text ${modelID} ${error}`)
    return { error: `${modelID} ${error}` }
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const text =
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n')?.trim() ?? ''
  const description = parseDescriptionJson(text)
  if (!description) {
    return { error: `${modelID} returned empty or unparseable description` }
  }
  return { description }
}

/** Text-only Gemini call for library organize-style summaries (no image). */
export async function geminiDescribeText(prompt: string): Promise<GeminiDescribeTextResult> {
  const key = getApiKey('gemini')
  if (!key) return { ok: false, error: 'Gemini API key missing' }

  let lastError = 'all candidate models failed or returned empty'
  for (const modelID of MODEL_CANDIDATES) {
    try {
      const result = await requestTextModel(modelID, key, prompt)
      if ('description' in result) return { ok: true, description: result.description }
      lastError = result.error
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      console.warn(`Gemini text ${modelID} failed`, err)
    }
  }
  return { ok: false, error: lastError }
}

export type GeminiJsonResult =
  | { ok: true; json: Record<string, unknown> }
  | { ok: false; error: string }

function parseLooseJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (!match) return null
    try {
      return JSON.parse(match[0]) as Record<string, unknown>
    } catch {
      return null
    }
  }
}

export interface GeminiImage {
  /** Text placed just before the image, so the prompt can refer to it. */
  label: string
  mimeType: string
  base64: string
}

async function requestJsonModel(
  modelID: string,
  apiKey: string,
  prompt: string,
  images: GeminiImage[] = []
): Promise<{ json: Record<string, unknown> } | { error: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelID}:generateContent`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [
        {
          parts: [
            ...images.flatMap((img) => [
              { text: img.label },
              { inline_data: { mime_type: img.mimeType, data: img.base64 } }
            ]),
            { text: prompt }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json'
      }
    })
  })

  if (!res.ok) {
    const text = await res.text()
    const error = summarizeGeminiHttpError(res.status, text)
    console.warn(`Gemini json ${modelID} ${error}`)
    return { error: `${modelID} ${error}` }
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const text =
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n')?.trim() ?? ''
  const json = parseLooseJson(text)
  if (!json) return { error: `${modelID} returned empty or unparseable JSON` }
  return { json }
}

/** Gemini call that returns arbitrary JSON (library chat, etc.), with optional images. */
export async function geminiGenerateJson(
  prompt: string,
  images: GeminiImage[] = []
): Promise<GeminiJsonResult> {
  const key = getApiKey('gemini')
  if (!key) return { ok: false, error: 'Gemini API key missing' }

  let lastError = 'all candidate models failed or returned empty'
  for (const modelID of MODEL_CANDIDATES) {
    try {
      const result = await requestJsonModel(modelID, key, prompt, images)
      if ('json' in result) return { ok: true, json: result.json }
      lastError = result.error
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      console.warn(`Gemini json ${modelID} failed`, err)
    }
  }
  return { ok: false, error: lastError }
}
