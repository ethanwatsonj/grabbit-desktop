import { safeStorage } from 'electron'
import fs from 'fs'
import path from 'path'
import { appSupportDir } from './paths'

export type SecretProvider = 'gemini' | 'openAICompat'

const SECRET_FILES: Record<SecretProvider, string> = {
  gemini: 'gemini-api-key.enc',
  openAICompat: 'openai-compat-api-key.enc'
}

const LEGACY_HINT = 'legacy-keychain-migrated'

function secretPath(provider: SecretProvider): string {
  return path.join(appSupportDir(), SECRET_FILES[provider])
}

function legacyFlagPath(): string {
  return path.join(appSupportDir(), LEGACY_HINT)
}

function readEncryptedSecret(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null
  if (!safeStorage.isEncryptionAvailable()) {
    const raw = fs.readFileSync(filePath, 'utf8').trim()
    return raw || null
  }
  const buf = fs.readFileSync(filePath)
  try {
    const text = safeStorage.decryptString(buf).trim()
    return text || null
  } catch {
    return null
  }
}

function writeEncryptedSecret(filePath: string, key: string | null): void {
  if (!key) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
    return
  }
  const trimmed = key.trim()
  if (!trimmed) {
    writeEncryptedSecret(filePath, null)
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(filePath, trimmed, 'utf8')
    return
  }
  fs.writeFileSync(filePath, safeStorage.encryptString(trimmed))
}

export function getApiKey(provider: SecretProvider): string | null {
  return readEncryptedSecret(secretPath(provider))
}

export function setApiKey(provider: SecretProvider, key: string | null): void {
  writeEncryptedSecret(secretPath(provider), key)
}

/** @deprecated Prefer getApiKey('gemini') */
export function getGeminiApiKey(): string | null {
  return getApiKey('gemini')
}

/** @deprecated Prefer setApiKey('gemini', key) */
export function setGeminiApiKey(key: string | null): void {
  setApiKey('gemini', key)
}

export function markLegacyKeychainMigrated(): void {
  fs.writeFileSync(legacyFlagPath(), new Date().toISOString(), 'utf8')
}

export function wasLegacyKeychainMigrated(): boolean {
  return fs.existsSync(legacyFlagPath())
}
