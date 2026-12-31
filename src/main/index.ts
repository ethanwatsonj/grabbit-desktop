import { app, BrowserWindow } from 'electron'
import { setupAppMenu } from './appMenu'
import { registerIpc } from './ipc'
import { startToTidyQueue } from './organize/toTidyQueue'
import { repairSharedCovers } from './storage/history'
import { adoptUntaggedChats } from './storage/libraryChatStore'
import { readNewCaptures } from './storage/imageContents'
import { followFinderChanges, startLibraryWatch } from './storage/libraryWatch'
import { allowVideoUrls, serveVideos } from './video/videoProtocol'
import { chosenWorkspace, prepareWorkspaces } from './storage/workspaces'
import { createTray, refreshTrayMenu } from './tray'
import { ensureOnboarding, registerShortcuts } from './shortcuts'
import { preloadApiKey } from './storage/secrets'
import { getSettings } from './storage/settings'
import { showLibrary } from './windows/windowManager'

// Brand before ready — Dock / About / getName(); menu bar name also needs
// scripts/fix-electron-name.js (dev) or electron-builder productName (dist).
app.setName('Grabbit')
allowVideoUrls()

/** Once the library has drawn and its covers have loaded. */
const READ_CAPTURES_DELAY_MS = 5000
/** After the library has drawn, and well before Tidy's first background run. */
const KEY_PRELOAD_DELAY_MS = 2000

app.whenReady().then(() => {
  // Menu-bar accessory by default; Show All flips to Dock via presentLibraryInDock()
  if (process.platform === 'darwin') {
    app.dock?.hide()
  }

  prepareWorkspaces()
  adoptUntaggedChats(chosenWorkspace())
  repairSharedCovers()
  followFinderChanges()
  setupAppMenu()
  registerIpc()
  serveVideos()
  createTray()
  registerShortcuts()
  refreshTrayMenu()
  startToTidyQueue()
  startLibraryWatch()
  setTimeout(readNewCaptures, READ_CAPTURES_DELAY_MS)

  const settings = getSettings()
  if (!settings.onboardingComplete) {
    ensureOnboarding()
  } else {
    // Open the file library so the primary rail is visible immediately
    // (also shows Dock icon while library is open — Swift AppDockPresentation)
    showLibrary()
    setTimeout(() => {
      const { organizeProvider } = getSettings()
      if (organizeProvider !== 'appleFM') preloadApiKey(organizeProvider)
    }, KEY_PRELOAD_DELAY_MS)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const s = getSettings()
      if (!s.onboardingComplete) ensureOnboarding()
      else showLibrary()
    }
  })
})

app.on('window-all-closed', () => {
  // Keep running in tray on macOS
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
