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

/** Decrypted keys stay in process memory so safeStorage/keychain is hit once. */
const decryptedCache = new Map<SecretProvider, string | null>()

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

/**
 * True when a secret file exists. Does not touch the Keychain — safe on the
 * library / IPC hot path where safeStorage.decryptString can block the UI.
 */
export function hasApiKey(provider: SecretProvider): boolean {
  if (decryptedCache.has(provider)) return Boolean(decryptedCache.get(provider))
  try {
    return fs.existsSync(secretPath(provider))
  } catch {
    return false
  }
}

/**
 * In-memory key only — never decrypts. Use for background / auto paths so
 * safeStorage cannot freeze the main thread behind a SecurityAgent prompt.
 */
export function peekApiKey(provider: SecretProvider): string | null {
  if (!decryptedCache.has(provider)) return null
  return decryptedCache.get(provider) ?? null
}

/** Decrypt on first use; later calls reuse the in-memory value. */
export function getApiKey(provider: SecretProvider): string | null {
  if (decryptedCache.has(provider)) return decryptedCache.get(provider) ?? null
  const value = readEncryptedSecret(secretPath(provider))
  decryptedCache.set(provider, value)
  return value
}

/**
 * Load a saved key into memory once at launch, so Tidy can use it. macOS may ask for
 * Keychain access, and the app waits until that is answered. If it is refused, nothing
 * is remembered, so the next explicit use asks again.
 */
export function preloadApiKey(provider: SecretProvider): void {
  if (decryptedCache.has(provider) || !hasApiKey(provider)) return
  if (!getApiKey(provider)) {
    decryptedCache.delete(provider)
    console.warn(`Could not read the saved ${provider} key; Tidy will use Apple FM until it is available`)
  }
}

export function setApiKey(provider: SecretProvider, key: string | null): void {
  writeEncryptedSecret(secretPath(provider), key)
  decryptedCache.set(provider, key?.trim() ? key.trim() : null)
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
