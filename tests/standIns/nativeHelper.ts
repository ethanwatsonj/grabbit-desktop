/** Stand-in for the Mac helper, as if it were not installed. */
export const helperTrash = async (): Promise<undefined> => undefined
export const helperCloudStatus = async (): Promise<null> => null
export const helperStartDownload = async (): Promise<null> => null
export const helperOcr = async (): Promise<string> => ''
export const helperAppleFMSuggest = async (): Promise<null> => null
export const getHelperStatus = async (): Promise<{ available: boolean; appleFMAvailable: boolean }> => ({
  available: false,
  appleFMAvailable: false
})
/** A test can set `globalThis.readImageForTest` to play the part of Apple's image reading. */
export const helperReadImage = async (imagePath: string): Promise<unknown> =>
  (globalThis as { readImageForTest?: (p: string) => unknown }).readImageForTest?.(imagePath) ?? null
