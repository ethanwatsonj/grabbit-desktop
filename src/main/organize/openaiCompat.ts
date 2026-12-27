/**
 * BYOK OpenAI-compatible vision Tidy.
 * Works with OpenRouter, Groq, Together, Fireworks, Ollama, LM Studio, etc.
 */
import fs from 'fs'
import { getSettings } from '../storage/settings'
import { OPENAI_COMPAT_DEFAULTS, type WindowSignature } from '../../shared/types'
import {
  buildOrganizePrompt,
  mimeForPath,
  parseOrganizeJson,
  type VisionOrganizeResult
} from './shared'
import type { LearnedContext } from './tidyLearning'

export type OpenAICompatOrganizeResult = VisionOrganizeResult

/** Keep the To Tidy background drain moving when a host stalls. */
const FETCH_TIMEOUT_MS = 45_000

function normalizeBaseUrl(raw: string | null | undefined): string {
  const trimmed = (raw || OPENAI_COMPAT_DEFAULTS.baseUrl).trim().replace(/\/+$/, '')
  return trimmed || OPENAI_COMPAT_DEFAULTS.baseUrl
}

function chatCompletionsUrl(baseUrl: string): string {
  if (baseUrl.endsWith('/chat/completions')) return baseUrl
  return `${baseUrl}/chat/completions`
}

async function imageBase64FromPath(filePath: string): Promise<string | null> {
  try {
    if (!fs.existsSync(filePath)) return null
    return fs.readFileSync(filePath).toString('base64')
  } catch {
    return null
  }
}

async function requestModel(opts: {
  baseUrl: string
  model: string
  apiKey: string
  prompt: string
  imageBase64: string
  mimeType: string
}): Promise<OpenAICompatOrganizeResult | null> {
  const url = chatCompletionsUrl(opts.baseUrl)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`
  }
  // OpenRouter optional attribution headers (ignored by other hosts).
  if (opts.baseUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/ethanwatsonj/grabbit-desktop'
    headers['X-Title'] = 'Grabbit'
  }

  // Avoid response_format — many open-source hosts (Ollama, older proxies) reject it.
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    body: JSON.stringify({
      model: opts.model,
      temperature: 0.2,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: `data:${opts.mimeType};base64,${opts.imageBase64}`
              }
            },
            {
              type: 'text',
              text: `${opts.prompt}\n\nRespond with a single JSON object only.`
            }
          ]
        }
      ]
    })
  })

  if (!res.ok) {
    const text = await res.text()
    console.warn(`OpenAI-compat ${opts.model} HTTP ${res.status}: ${text.slice(0, 200)}`)
    return null
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>
  }
  const content = data.choices?.[0]?.message?.content
  let text = ''
  if (typeof content === 'string') text = content
  else if (Array.isArray(content)) {
    text = content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n')
  }
  return parseOrganizeJson(text)
}

export async function openAICompatOrganize(opts: {
  imagePath: string
  ocrText: string
  windowInfo?: WindowSignature | null
  existingProjects?: string[]
  learned?: LearnedContext | null
  organizingStyle?: string | null
  /**
   * Caller must pass a warm key. Do not fall back to getApiKey here —
   * sync Keychain decrypt can ANR the library during Tidy.
   */
  apiKey?: string
}): Promise<OpenAICompatOrganizeResult | null> {
  const key = opts.apiKey?.trim() || null
  if (!key) return null

  const settings = getSettings()
  const baseUrl = normalizeBaseUrl(settings.openAICompatBaseUrl)
  const model =
    (settings.openAICompatModel || OPENAI_COMPAT_DEFAULTS.model).trim() ||
    OPENAI_COMPAT_DEFAULTS.model

  const imageBase64 = await imageBase64FromPath(opts.imagePath)
  if (!imageBase64) {
    console.warn('OpenAI-compat organize skipped: could not read capture image')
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

  try {
    return await requestModel({
      baseUrl,
      model,
      apiKey: key,
      prompt,
      imageBase64,
      mimeType: mime
    })
  } catch (err) {
    console.warn(`OpenAI-compat ${model} failed`, err)
    return null
  }
}
