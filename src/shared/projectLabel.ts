/** Drop a leading list marker (`• Getting Started` → `Getting Started`). */
export function stripLeadingListMarker(raw: string): string {
  return raw.replace(/^(?:[•·‣▪◦●○*]|\d+[.)]|[-–—])\s*/, '').trim()
}
