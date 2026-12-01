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

export type GeminiOrganizeResult = VisionOrganizeResult

const MODEL_CANDIDATES = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']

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
                '3–7 word filename from visible image content (art: scene description; not IDE chrome or catalog IDs)'
            },
            suggestedProject: {
              type: 'STRING',
              description:
                'In-image product/brand when clear; "Artwork" for paintings/drawings/sculptures; "People" for real faces; else "" — never unrelated existing folders or accession IDs'
            },
            confidence: {
              type: 'NUMBER',
              description: 'Confidence from 0 to 1'
            }
          },
          // suggestedProject optional so fine-art / unclear captures are not forced into a random existing folder
          required: ['suggestedName', 'confidence']
        }
      }
    })
  })

  if (!res.ok) {
    const text = await res.text()
    console.warn(`Gemini ${modelID} HTTP ${res.status}: ${text.slice(0, 200)}`)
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
}): Promise<GeminiOrganizeResult | null> {
  const key = getApiKey('gemini')
  if (!key) return null

  const imageBase64 = await jpegBase64FromPath(opts.imagePath)
  if (!imageBase64) {
    console.warn('Gemini organize skipped: could not read capture image')
    return null
  }

  const prompt = buildOrganizePrompt({
    windowInfo: opts.windowInfo,
    ocrText: opts.ocrText,
    existingProjects: opts.existingProjects ?? []
  })
  const mime = mimeForPath(opts.imagePath)

  for (const modelID of MODEL_CANDIDATES) {
    try {
      const suggestion = await requestModel(modelID, key, prompt, imageBase64, mime)
      if (suggestion) return suggestion
    } catch (err) {
      console.warn(`Gemini ${modelID} failed`, err)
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
