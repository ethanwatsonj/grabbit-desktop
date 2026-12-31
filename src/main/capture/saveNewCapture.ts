import { dialog, shell } from 'electron'
import type { CaptureRecord } from '../../shared/types'
import { addCaptureFile, CaptureNotSavedError } from '../storage/history'

/** Add a capture to the library. If that fails, say so and show where the file is instead. */
export function saveNewCapture(
  opts: Parameters<typeof addCaptureFile>[0]
): CaptureRecord | null {
  try {
    return addCaptureFile(opts)
  } catch (err) {
    if (!(err instanceof CaptureNotSavedError)) throw err
    console.error('[grabbit] capture not saved to the library', err)
    void dialog
      .showMessageBox({
        type: 'warning',
        message: 'Grabbit couldn’t save this capture to your folder',
        detail: `It is safe here instead:\n${err.keptAt}`,
        buttons: ['Show in Finder', 'OK'],
        defaultId: 0,
        cancelId: 1
      })
      .then(({ response }) => {
        if (response === 0) shell.showItemInFolder(err.keptAt)
      })
    return null
  }
}
