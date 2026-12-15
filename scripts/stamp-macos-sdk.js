#!/usr/bin/env node
/**
 * macOS 26+ draws Liquid Glass window chrome — including traffic lights —
 * only when the main executable's LC_BUILD_VERSION sdk is 26 or newer.
 * Electron 35 ships linked against SDK 15, so AppKit keeps the old flat
 * gray buttons. Rewriting the recorded SDK (not the deployment target)
 * opts the existing binary into the current system look.
 */
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const MIN_MODERN_SDK = '26.0'

function parseVersion(value) {
  return String(value)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
}

function compareVersions(a, b) {
  const left = parseVersion(a)
  const right = parseVersion(b)
  const len = Math.max(left.length, right.length)
  for (let i = 0; i < len; i += 1) {
    const delta = (left[i] || 0) - (right[i] || 0)
    if (delta !== 0) return delta
  }
  return 0
}

function hostSdkVersion() {
  try {
    return execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-version'], {
      encoding: 'utf8'
    }).trim()
  } catch {
    return MIN_MODERN_SDK
  }
}

function targetSdkVersion() {
  const host = hostSdkVersion()
  return compareVersions(host, MIN_MODERN_SDK) >= 0 ? host : MIN_MODERN_SDK
}

function readBuildVersion(exePath) {
  const output = execFileSync('xcrun', ['vtool', '-show-build-version', exePath], {
    encoding: 'utf8'
  })
  const minos = output.match(/minos\s+([0-9.]+)/)
  const sdk = output.match(/sdk\s+([0-9.]+)/)
  return {
    minos: minos ? minos[1] : '11.0',
    sdk: sdk ? sdk[1] : null
  }
}

function stampExecutable(exePath) {
  if (process.platform !== 'darwin') return false
  if (!exePath || !fs.existsSync(exePath)) return false

  const current = readBuildVersion(exePath)
  const sdk = targetSdkVersion()
  if (current.sdk && compareVersions(current.sdk, sdk) >= 0) return false

  const tmp = `${exePath}.sdkstamp`
  execFileSync('xcrun', [
    'vtool',
    '-set-build-version',
    'macos',
    current.minos,
    sdk,
    '-replace',
    '-output',
    tmp,
    exePath
  ])
  fs.renameSync(tmp, exePath)
  fs.chmodSync(exePath, 0o755)
  return true
}

function stampAppBundle(appPath, executableName) {
  if (process.platform !== 'darwin') return false
  const exe = path.join(appPath, 'Contents', 'MacOS', executableName)
  return stampExecutable(exe)
}

module.exports = {
  stampAppBundle,
  stampExecutable,
  targetSdkVersion
}
