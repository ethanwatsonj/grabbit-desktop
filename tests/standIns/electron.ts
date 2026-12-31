/** Stand-in for Electron. Everything stays inside GRABBIT_TEST_DIR, the Trash included. */
import fs from 'node:fs'
import path from 'node:path'

function testDir(): string {
  const dir = process.env.GRABBIT_TEST_DIR
  if (!dir) throw new Error('Set GRABBIT_TEST_DIR to a throwaway folder first')
  return dir
}

export const app = { getPath: (name: string): string => path.join(testDir(), name) }

export const shell = {
  /** Like macOS: a name already used in the Trash gets a number. */
  async trashItem(filePath: string): Promise<void> {
    const trash = path.join(testDir(), '.Trash')
    const { base, name, ext } = path.parse(filePath)
    let to = path.join(trash, base)
    for (let i = 2; fs.existsSync(to); i++) to = path.join(trash, `${name} ${i}${ext}`)
    fs.renameSync(filePath, to)
  },
  showItemInFolder(): void {}
}

/** No windows are open, and nothing is encrypted. */
export const BrowserWindow = { getAllWindows: (): never[] => [] }
export const safeStorage = { isEncryptionAvailable: (): boolean => false }

const noImage = { isEmpty: () => true }
export const nativeImage = {
  createFromPath: () => noImage,
  createFromBuffer: () => noImage,
  createThumbnailFromPath: async () => noImage
}
