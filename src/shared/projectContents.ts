import type { ProjectContents } from './types'

const count = (n: number, one: string, many: string): string => (n === 1 ? one : `${n} ${many}`)

export function otherFilesLabel(n: number): string {
  return count(n, '1 other file', 'other files')
}

export function subfolderCapturesLabel(n: number): string {
  return count(n, '1 capture in a subfolder', 'captures in subfolders')
}

/** What is in the project folder besides its captures. Null when there is nothing else. */
export function insideLabel({ subfolders, otherFiles }: ProjectContents): string | null {
  const parts = [
    subfolders ? count(subfolders, '1 subfolder', 'subfolders') : '',
    otherFiles ? otherFilesLabel(otherFiles) : ''
  ].filter(Boolean)
  return parts.length ? `${parts.join(' and ')} inside` : null
}

/** Where a merged project's old folder is now: in the Trash, still in the library, or there was none. */
export type MergedFolder = 'trashed' | 'kept' | 'none'

/** Said in the chat after a merge, so that nobody has to wonder where the project went. */
export function mergedMessage(merge: {
  from: string
  into: string
  filesMoved: number
  folder: MergedFolder
}): string {
  const { from, into, filesMoved, folder } = merge
  return [
    `Merged “${from}” into “${into}”.`,
    filesMoved ? `${count(filesMoved, 'Its 1 file is', 'files are')} now in “${into}”.` : '',
    folder === 'trashed' ? `The empty “${from}” folder is in the Trash.` : '',
    folder === 'kept' ? `The “${from}” folder could not be moved to the Trash, so it is still there.` : ''
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * What goes along with a project without showing in it, said before the project is moved,
 * merged or trashed. Null when everything in it is already on screen.
 */
export function alsoMovesNote(
  ...projects: Array<Pick<ProjectContents, 'otherFiles' | 'subfolderCaptures'> | undefined>
): string | null {
  const sum = (key: 'otherFiles' | 'subfolderCaptures'): number =>
    projects.reduce((total, p) => total + (p?.[key] ?? 0), 0)
  const parts = [
    sum('otherFiles') ? otherFilesLabel(sum('otherFiles')) : '',
    sum('subfolderCaptures') ? subfolderCapturesLabel(sum('subfolderCaptures')) : ''
  ].filter(Boolean)
  return parts.length ? `This also moves ${parts.join(' and ')}.` : null
}
