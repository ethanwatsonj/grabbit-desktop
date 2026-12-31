/** Stand-in for the Mac helper, as if it were not installed. */
export const helperTrash = async (): Promise<undefined> => undefined
export const helperCloudStatus = async (): Promise<null> => null
export const helperStartDownload = async (): Promise<null> => null
export const helperAppleFMSuggest = async (): Promise<null> => null
export const getHelperStatus = async (): Promise<{ available: boolean; appleFMAvailable: boolean }> => ({
  available: false,
  appleFMAvailable: false
})
/** A test can set `globalThis.readImageForTest` to say what text is in a picture. */
export const helperOcr = async (imagePath: string): Promise<string> =>
  (globalThis as { readImageForTest?: (p: string) => { text: string } }).readImageForTest?.(imagePath)?.text ?? ''
