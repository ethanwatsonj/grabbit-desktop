/** What the library had open, kept while Settings replaces it in the same window. */

export interface LibraryView {
  selection: string[]
  anchor: string | null
  navFocusGroup: string | null
  expandedGroups: string[]
  chatOpen: boolean
  activeChatId: string | null
  reviewIds: string[] | null
  reviewFromQueue: boolean
  previewFromToTidyId: string | null
  searchQuery: string
}

interface RowOutcome {
  acceptedSnapshot: unknown
  trashed: unknown
}

let savedView: LibraryView | null = null

export function getLibraryView(): LibraryView | null {
  return savedView
}

/**
 * Undo rows for trashed and tidied captures don't outlive the library page, so
 * trashed captures are left out, and so are ones already tidied from To Tidy.
 */
export function saveLibraryView(view: LibraryView, rows: Record<string, RowOutcome>): void {
  const isOpen = (id: string) => !rows[id]?.trashed
  const reviewIds =
    view.reviewIds?.filter(
      (id) => isOpen(id) && !(view.reviewFromQueue && rows[id]?.acceptedSnapshot)
    ) ?? null
  const hasReview = reviewIds !== null && reviewIds.length > 0
  const selection = view.reviewIds ? (reviewIds ?? []) : view.selection.filter(isOpen)
  savedView = {
    ...view,
    selection,
    anchor: view.anchor && selection.includes(view.anchor) ? view.anchor : (selection[0] ?? null),
    reviewIds: hasReview ? reviewIds : null,
    reviewFromQueue: hasReview && view.reviewFromQueue
  }
}

/** Another workspace has other captures and chats, so start fresh there. */
export function clearLibraryView(): void {
  savedView = null
}
