import { Menu, Tray, nativeImage, app } from 'electron'
import fs from 'fs'
import path from 'path'
import { listCaptures } from './storage/history'
import { openInLibrary, showLibrary, showSettings } from './windows/windowManager'
import { getSettings } from './storage/settings'
import { mergeShortcuts } from '../shared/shortcuts'

let tray: Tray | null = null

/** Resolve tray rabbit PNG (Swift MenuBarIcon) across dev + packaged layouts. */
function trayIconCandidates(): string[] {
  const roots = [
    path.join(__dirname, '../../resources'),
    path.join(__dirname, '../resources'),
    path.join(app.getAppPath(), 'resources'),
    path.join(process.resourcesPath || '', 'resources'),
    path.join(process.cwd(), 'resources')
  ]
  const names = ['trayTemplate.png', 'MenuBarIcon.png', 'trayTemplate.svg']
  const out: string[] = []
  for (const root of roots) {
    for (const name of names) {
      out.push(path.join(root, name))
    }
  }
  return out
}

function trayIcon(): Electron.NativeImage {
  for (const candidate of trayIconCandidates()) {
    try {
      if (!fs.existsSync(candidate)) continue
      if (candidate.endsWith('.svg')) continue // Electron tray SVG often yields empty
      const img = nativeImage.createFromPath(candidate)
      if (img.isEmpty()) continue
      // Menu bar template: black glyph → system tints for light/dark
      const sized = img.resize({ width: 22, height: 18, quality: 'best' })
      sized.setTemplateImage(true)
      return sized
    } catch {
      /* try next */
    }
  }
  // Last resort: 16×16 filled template so the item still appears
  const fallback = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6aAAAAAElFTkSuQmCC'
  )
  fallback.setTemplateImage(true)
  return fallback
}

function rebuildMenu(): void {
  if (!tray) return
  const recents = listCaptures().slice(0, 3)
  const shortcuts = mergeShortcuts(getSettings().shortcuts)

  const recentItems = recents.map((r) => ({
    label: r.displayName || path.basename(r.path),
    click: () => openInLibrary(r.id)
  }))

  const menu = Menu.buildFromTemplate([
    ...(recentItems.length
      ? ([{ label: 'Recents', enabled: false }, ...recentItems, { type: 'separator' as const }] as const)
      : []),
    {
      label: 'Show All',
      ...(shortcuts.showLibrary ? { accelerator: shortcuts.showLibrary } : {}),
      click: () => showLibrary()
    },
    {
      label: 'Settings…',
      // Menu-local only — never register ⌘, as a global (steals Preferences from every app).
      accelerator: 'Command+,',
      click: () => showSettings()
    },
    { type: 'separator' },
    { label: 'Quit Grabbit', click: () => app.quit() }
  ])

  tray.setContextMenu(menu)
}

export function createTray(): Tray {
  tray = new Tray(trayIcon())
  tray.setToolTip('Grabbit')
  rebuildMenu()
  return tray
}

export function refreshTrayMenu(): void {
  rebuildMenu()
}
