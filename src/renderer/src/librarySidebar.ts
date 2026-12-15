/** Shared library/settings sidebar width so hash navigation doesn’t jump. */

export const SIDEBAR_MIN = 260
export const SIDEBAR_MAX = 420
export const SIDEBAR_DEFAULT = 268

let cachedWidth = SIDEBAR_DEFAULT

export function clampSidebarWidth(width: number): number {
  return Math.min(Math.max(width, SIDEBAR_MIN), SIDEBAR_MAX)
}

export function getCachedSidebarWidth(): number {
  return cachedWidth
}

export function setCachedSidebarWidth(width: number): number {
  cachedWidth = clampSidebarWidth(width)
  return cachedWidth
}
