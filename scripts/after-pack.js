const path = require('path')
const { stampAppBundle } = require('./stamp-macos-sdk')

/** electron-builder afterPack — opt packaged macOS builds into current window chrome. */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return

  const appName = context.packager.appInfo.productFilename
  const appPath = path.join(context.appOutDir, `${appName}.app`)
  stampAppBundle(appPath, appName)
}
