import { globalShortcut, app, BrowserWindow } from 'electron'
import { takeScreenshot } from './capture/captureService'
import { getRecordingState, cancelRecording } from './capture/recordingService'
import {
  showCaptureBar,
  showLibrary,
  showRegionPicker,
  showOnboarding
} from './windows/windowManager'
import { getSettings } from './storage/settings'
import { SHORTCUT_ACTIONS, type ShortcutAction, mergeShortcuts } from '../shared/shortcuts'

const handlers: Record<ShortcutAction, () => void> = {
  grabScreen: () => {
    void takeScreenshot('fullscreen')
  },
  grabRegion: () => {
    void (async () => {
      const region = await showRegionPicker()
      if (region && region.width > 2 && region.height > 2) {
        await takeScreenshot('region', { region })
      }
    })()
  },
  captureBar: () => {
    showCaptureBar()
  },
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

  // Escape cancels an in-progress recording — not user-remappable.
  try {
    globalShortcut.register('Escape', () => {
      if (getRecordingState().active) {
        for (const win of BrowserWindow.getAllWindows()) {
          win.webContents.send('record:request-stop')
        }
        cancelRecording()
      }
    })
  } catch (err) {
    console.warn('Failed to register Escape shortcut', err)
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
