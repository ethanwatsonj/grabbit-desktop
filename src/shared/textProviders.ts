import type { OrganizeProvider, OrganizingStyleProvider } from './types'

/**
 * Text models to try, in order. Choosing Apple FM means staying on this Mac,
 * so nothing falls back from it to Gemini, even when Apple FM is unavailable.
 */
export function textProvidersToTry(
  preferred: OrganizeProvider,
  ready: { gemini: boolean; appleFM: boolean }
): OrganizingStyleProvider[] {
  const order: OrganizingStyleProvider[] =
    preferred === 'appleFM' ? ['appleFM'] : ['gemini', 'appleFM']
  return order.filter((provider) => ready[provider])
}

/** The model library chat starts on; null when the user has to pick one first. */
export function initialChatModel(
  saved: string,
  ready: { gemini: boolean; appleFM: boolean }
): OrganizingStyleProvider | null {
  if (saved === 'appleFM') return ready.appleFM ? 'appleFM' : null
  if (saved === 'gemini' && ready.gemini) return 'gemini'
  return ready.appleFM ? 'appleFM' : ready.gemini ? 'gemini' : null
}
