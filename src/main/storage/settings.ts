import Store from 'electron-store'
import fs from 'fs'
import type { AppSettings, OrganizeProvider, OrganizingStyleProvider } from '../../shared/types'
import { OPENAI_COMPAT_DEFAULTS } from '../../shared/types'
import { DEFAULT_SHORTCUTS, mergeShortcuts } from '../../shared/shortcuts'
import { destinationMirrorPath } from './paths'

const VALID_PROVIDERS = new Set<OrganizeProvider>(['appleFM', 'gemini', 'openAICompat'])
const VALID_STYLE_PROVIDERS = new Set<OrganizingStyleProvider>(['appleFM', 'gemini'])

/** Keys written only by the organize-style describe task — strip from general settings:set. */
export const ORGANIZING_STYLE_KEYS = [
  'organizingStyle',
  'organizingStyleUpdatedAt',
  'organizingStyleProvider'
] as const

type WorkspaceStyle = Pick<AppSettings, (typeof ORGANIZING_STYLE_KEYS)[number]>

interface StoredSettings extends AppSettings {
  /** Connected folders. `destinationFolder` is the one in use. */
  workspaceFolders: string[]
  /** Organize styles of the connected folders that are not in use. */
  workspaceStyles: Record<string, WorkspaceStyle>
}

const store = new Store<StoredSettings>({
  name: 'settings',
  defaults: {
    destinationFolder: null,
    workspaceFolders: [],
    workspaceStyles: {},
    onboardingComplete: false,
    libraryIntroSeen: false,
    organizeProvider: 'gemini',
    openAICompatBaseUrl: OPENAI_COMPAT_DEFAULTS.baseUrl,
    openAICompatModel: OPENAI_COMPAT_DEFAULTS.model,
    libraryWidth: 1024,
    libraryHeight: 720,
    recordingBackground: 'none',
    micEnabledDefault: false,
    libraryGroupBy: 'none',
    libraryMediaFilter: [],
    librarySidebarWidth: 268,
    shortcuts: { ...DEFAULT_SHORTCUTS },
    organizingStyle: null,
    organizingStyleUpdatedAt: null,
    organizingStyleProvider: null
  }
})

function normalizeProvider(value: unknown): OrganizeProvider {
  if (typeof value === 'string' && VALID_PROVIDERS.has(value as OrganizeProvider)) {
    return value as OrganizeProvider
  }
  return 'gemini'
}

function normalizeStyleProvider(value: unknown): OrganizingStyleProvider | null {
  if (typeof value === 'string' && VALID_STYLE_PROVIDERS.has(value as OrganizingStyleProvider)) {
    return value as OrganizingStyleProvider
  }
  return null
}

function normalizeStyleText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function getSettings(): AppSettings {
  // Migrate destination from Swift mirror file if store empty.
  if (!store.get('destinationFolder')) {
    const mirror = destinationMirrorPath()
    if (fs.existsSync(mirror)) {
      const p = fs.readFileSync(mirror, 'utf8').trim()
      if (p && fs.existsSync(p)) {
        store.set('destinationFolder', p)
      }
    }
  }
  return {
    destinationFolder: store.get('destinationFolder'),
    onboardingComplete: store.get('onboardingComplete'),
    libraryIntroSeen: store.get('libraryIntroSeen'),
    organizeProvider: normalizeProvider(store.get('organizeProvider')),
    openAICompatBaseUrl: store.get('openAICompatBaseUrl') || OPENAI_COMPAT_DEFAULTS.baseUrl,
    openAICompatModel: store.get('openAICompatModel') || OPENAI_COMPAT_DEFAULTS.model,
    libraryWidth: store.get('libraryWidth'),
    libraryHeight: store.get('libraryHeight'),
    recordingBackground: store.get('recordingBackground'),
    micEnabledDefault: store.get('micEnabledDefault'),
    libraryGroupBy: store.get('libraryGroupBy') ?? 'none',
    libraryMediaFilter: store.get('libraryMediaFilter') ?? [],
    librarySidebarWidth: store.get('librarySidebarWidth') ?? 268,
    shortcuts: mergeShortcuts(store.get('shortcuts')),
    organizingStyle: normalizeStyleText(store.get('organizingStyle')),
    organizingStyleUpdatedAt: normalizeStyleText(store.get('organizingStyleUpdatedAt')),
    organizingStyleProvider: normalizeStyleProvider(store.get('organizingStyleProvider'))
  }
}

export function setSettings(partial: Partial<AppSettings>): AppSettings {
  for (const [key, value] of Object.entries(partial)) {
    if (value === undefined) continue
    if (key === 'shortcuts') {
      store.set('shortcuts', mergeShortcuts(value as AppSettings['shortcuts']))
      continue
    }
    store.set(key as keyof AppSettings, value as never)
  }
  if (partial.destinationFolder) {
    fs.writeFileSync(destinationMirrorPath(), partial.destinationFolder, 'utf8')
  }
  return getSettings()
}

export function getWorkspaceFolders(): string[] {
  const raw: unknown = store.get('workspaceFolders')
  return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : []
}

export function setWorkspaceFolders(folders: string[]): void {
  store.set('workspaceFolders', folders)
}

export function getWorkspaceStyle(folder: string): WorkspaceStyle {
  return (
    store.get('workspaceStyles')?.[folder] ?? {
      organizingStyle: null,
      organizingStyleUpdatedAt: null,
      organizingStyleProvider: null
    }
  )
}

export function setWorkspaceStyle(folder: string, style: WorkspaceStyle): void {
  store.set('workspaceStyles', { ...store.get('workspaceStyles'), [folder]: style })
}

export function setOrganizeProvider(provider: OrganizeProvider): void {
  store.set('organizeProvider', normalizeProvider(provider))
}
