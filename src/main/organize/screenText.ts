/**
 * What the text in a screenshot says about where it was taken. macOS screenshots
 * don't record the app or page, but a browser's address bar is often in the picture.
 */

/** Common endings only, so file names such as "main.py" or "notes.md" are not taken for sites. */
const SITE =
  /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|co|ai|edu|gov|design|me|xyz|gg|tv|fm|so|to|us|uk|ca|de|fr|nl|eu|au|jp|studio|shop|store|blog|art|page|site|online|tech|cloud|news))(?::\d+)?(?:[/?#]\S*)?$/i
/** The address bar is near the top; links further down are page content. */
const ADDRESS_LINES = 25

/** The site in the address bar, as a URL without its path. */
export function siteInText(text: string): string | undefined {
  for (const line of text.split('\n').slice(0, ADDRESS_LINES)) {
    // The padlock is often read as a stray character in front of the address.
    const address = line.trim().replace(/^\S{1,2}\s+(?=\S+$)/, '')
    const host = SITE.exec(address)?.[1]
    if (host) return `https://${host.toLowerCase()}`
  }
  return undefined
}

const MENU_WORDS = new Set(
  (
    'file edit view window help history bookmarks profiles tab develop go format tools selection ' +
    'run terminal insert arrange object text shell session scripts image layer type select filter ' +
    'plugins vector preferences message mailbox conversation'
  ).split(' ')
)
const BROWSER_OR_FINDER = /^(finder|safari|chrome|google chrome|firefox|arc|brave browser|microsoft edge)$/i
const CLOCK =
  /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)?,?\s*(?:at\s+)?\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:am|pm)?$/i

/** Menu bar, clock, battery and address bar: on screen, but not what the capture is about. */
export function isScreenChrome(line: string): boolean {
  const text = line.trim()
  if (!/\p{L}{2}/u.test(text) || CLOCK.test(text)) return true
  if (BROWSER_OR_FINDER.test(text) || siteInText(text)) return true
  const words = text.toLowerCase().split(/\s+/)
  const menus = words.filter((w) => MENU_WORDS.has(w)).length
  return menus >= 3 || menus === words.length
}
