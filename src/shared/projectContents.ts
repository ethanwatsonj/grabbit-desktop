import type { ProjectContents } from './types'

const count = (n: number, one: string, many: string): string => (n === 1 ? one : `${n} ${many}`)

export function otherFilesLabel(n: number): string {
  return count(n, '1 other file', 'other files')
}

export function subfolderCapturesLabel(n: number): string {
  return count(n, '1 capture in a subfolder', 'captures in subfolders')
}

/**
 * What goes along with a project without showing in it, said before the project is moved,
 * merged or trashed. Null when everything in it is already on screen.
 */
export function alsoMovesNote(...projects: Array<ProjectContents | undefined>): string | null {
  const sum = (key: 'otherFiles' | 'subfolderCaptures'): number =>
    projects.reduce((total, p) => total + (p?.[key] ?? 0), 0)
  const parts = [
    sum('otherFiles') ? otherFilesLabel(sum('otherFiles')) : '',
    sum('subfolderCaptures') ? subfolderCapturesLabel(sum('subfolderCaptures')) : ''
  ].filter(Boolean)
  return parts.length ? `This also moves ${parts.join(' and ')}.` : null
}
