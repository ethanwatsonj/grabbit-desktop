import { globalShortcut, app } from 'electron'
import { showLibrary, showOnboarding } from './windows/windowManager'
import { getSettings } from './storage/settings'
import { SHORTCUT_ACTIONS, type ShortcutAction, mergeShortcuts } from '../shared/shortcuts'

const handlers: Record<ShortcutAction, () => void> = {
  showLibrary: () => {
    showLibrary()
  }
}

export function registerShortcuts(): void {
  unregisterShortcuts()

  const shortcuts = mergeShortcuts(getSettings().shortcuts)

  for (const action of SHORTCUT_ACTIONS) {
    const accel = shortcuts[action]
    if (!accel) continue
    try {
      const ok = globalShortcut.register(accel, handlers[action])
      if (!ok) {
        console.warn('Shortcut already in use by another app:', accel, `(${action})`)
      }
    } catch (err) {
      console.warn('Failed to register shortcut', accel, err)
    }
  }
}

/** Re-read settings and rebind globals (call after Settings changes). */
export function reregisterShortcuts(): void {
  registerShortcuts()
}

export function unregisterShortcuts(): void {
  globalShortcut.unregisterAll()
}

export function ensureOnboarding(): void {
  const settings = getSettings()
  if (!settings.onboardingComplete) {
    showOnboarding()
  }
}

app.on('will-quit', () => {
  unregisterShortcuts()
})
