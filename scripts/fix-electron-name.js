#!/usr/bin/env node
/**
 * Dev-only branding for macOS Dock / application menu / TCC.
 *
 * Dock tooltip uses the .app bundle filename, not CFBundleDisplayName —
 * so Electron.app must become Grabbit.app (and the Mach-O + path.txt
 * must match). Also align CFBundleIdentifier with electron-builder appId
 * so Accessibility / Screen Recording list Grabbit instead of Electron/node.
 * Packaged builds get the name from electron-builder productName.
 */
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { stampAppBundle } = require('./stamp-macos-sdk')

if (process.platform !== 'darwin') process.exit(0)

const NAME = 'Grabbit'
const BUNDLE_ID = 'ewew.design.grabbit-desktop'
const dist = path.join(__dirname, '../node_modules/electron/dist')
const electronApp = path.join(dist, 'Electron.app')
const grabbitApp = path.join(dist, `${NAME}.app`)
const pathTxt = path.join(__dirname, '../node_modules/electron/path.txt')

const appPath = fs.existsSync(grabbitApp)
  ? grabbitApp
  : fs.existsSync(electronApp)
    ? electronApp
    : null

if (!appPath) process.exit(0)

const plist = path.join(appPath, 'Contents/Info.plist')
const macOS = path.join(appPath, 'Contents/MacOS')
const exeElectron = path.join(macOS, 'Electron')
const exeGrabbit = path.join(macOS, NAME)

for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
  execFileSync('plutil', ['-replace', key, '-string', NAME, plist])
}
execFileSync('plutil', ['-replace', 'CFBundleExecutable', '-string', NAME, plist])
execFileSync('plutil', ['-replace', 'CFBundleIdentifier', '-string', BUNDLE_ID, plist])

if (fs.existsSync(exeElectron) && !fs.existsSync(exeGrabbit)) {
  fs.renameSync(exeElectron, exeGrabbit)
}

let finalApp = appPath
if (appPath === electronApp) {
  fs.renameSync(electronApp, grabbitApp)
  finalApp = grabbitApp
}

fs.writeFileSync(pathTxt, `${NAME}.app/Contents/MacOS/${NAME}`)

// Electron 35 records SDK 15, so macOS 26+ draws legacy flat traffic lights.
// Stamp a modern linked SDK, then re-sign — vtool invalidates the ad-hoc signature.
if (stampAppBundle(finalApp, NAME)) {
  execFileSync('codesign', ['--force', '--sign', '-', '--timestamp=none', finalApp])
}

// Drop Launch Services / Dock cache for this bundle so the tooltip updates.
try {
  execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', [
    '-f',
    finalApp
  ])
} catch {
  /* non-fatal on older macOS layouts */
}
