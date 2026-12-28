/**
 * Follow a capture to its new id. The queue can announce the new id before the
 * rename / move reply arrives, so it may already be listed — keep one copy, in
 * the old id's place.
 */
export function remapReviewIds(ids: string[], oldId: string, newId: string): string[] {
  if (oldId === newId || !ids.includes(oldId)) return ids
  return ids.filter((id) => id !== newId).map((id) => (id === oldId ? newId : id))
}
