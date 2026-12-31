/** Matching for the sidebar search: names, projects, and what is in each capture. */
import type { ImageContents, LibrarySearchMatch } from './types'

export interface SearchableCapture {
  id: string
  name: string
  project?: string
  contents?: ImageContents
}

const MAX_SNIPPET = 48
/** How much of the line to show before the word that matched. */
const SNIPPET_LEAD = 12

/** Lower case, without accents, and with every kind of space the same. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
}

/** Where a word starting with `word` is, or -1. "art" is in "art deco", not in "start". */
function wordStart(text: string, word: string): number {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    // Languages without spaces have no word starts to look for.
    const isMidWord = /[a-z0-9]/.test(word[0]) && at > 0 && /[a-z0-9]/.test(text[at - 1])
    if (!isMidWord) return at
  }
  return -1
}

function snippetAround(line: string, at: number): string {
  const text = line.trim().replace(/\s+/g, ' ')
  if (text.length <= MAX_SNIPPET) return text
  const earliest = Math.max(0, at - SNIPPET_LEAD)
  const space = text.indexOf(' ', earliest)
  const from = earliest > 0 && space >= 0 && space < at ? space + 1 : earliest
  const part = text.slice(from, from + MAX_SNIPPET).trim()
  return `${from > 0 ? '…' : ''}${part}${from + MAX_SNIPPET < text.length ? '…' : ''}`
}

type Field = 'name' | 'project' | 'contents'
const RANK: Record<Field, number> = { name: 0, project: 1, contents: 2 }

/**
 * Captures that have every word of `query` somewhere, best first: found by name, then with
 * help of the project, then by what is in them. Equal ones keep the order they came in.
 */
export function searchCaptures(query: string, captures: SearchableCapture[]): LibrarySearchMatch[] {
  const words = fold(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  const found: Array<{ rank: number; match: LibrarySearchMatch }> = []

  for (const { id, name, project, contents } of captures) {
    const foldedName = fold(name)
    const foldedProject = fold(project ?? '')
    const lines = contents?.text.split('\n') ?? []
    let rank = 0
    let snippet: string | undefined

    const isMatch = words.every((word) => {
      let field: Field
      if (foldedName.includes(word)) field = 'name'
      else if (foldedProject.includes(word)) field = 'project'
      else {
        const label = contents?.labels.find((l) => wordStart(fold(l), word) >= 0)
        const line = lines.find((l) => wordStart(fold(l), word) >= 0)
        if (line !== undefined) snippet ??= snippetAround(line, wordStart(fold(line), word))
        else if (label !== undefined) snippet ??= `Looks like ${label.replace(/_/g, ' ')}`
        else return false
        field = 'contents'
      }
      rank = Math.max(rank, RANK[field])
      return true
    })
    if (isMatch) found.push({ rank, match: snippet ? { id, snippet } : { id } })
  }
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.match)
}

/** Project folders that have every word of `query` in their name. */
export function searchFolders(query: string, names: string[]): string[] {
  const words = fold(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  return names.filter((name) => words.every((word) => fold(name).includes(word)))
}

/**
 * New results for the same search, with captures the user just trashed kept in their place,
 * so that Undo stays within reach.
 */
export function keepTrashed(
  previous: LibrarySearchMatch[],
  next: LibrarySearchMatch[],
  isTrashed: (id: string) => boolean
): LibrarySearchMatch[] {
  const result = next.slice()
  previous.forEach((match, index) => {
    if (isTrashed(match.id) && !next.some((m) => m.id === match.id)) result.splice(index, 0, match)
  })
  return result
}
