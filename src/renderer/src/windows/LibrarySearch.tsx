/** Search over the library: by name, project, and what is in a capture. */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { searchFolders } from '../../../shared/librarySearch'
import type { CaptureRecord, LibrarySearchResult } from '../../../shared/types'
import { FolderIcon, MagnifyingGlassIcon } from '../design/Icons'
import { LazyBlocks } from '../design/LazyBlocks'
import { ModalDialog } from '../design/ModalDialog'

const TYPING_PAUSE_MS = 120
/** How soon to look again while captures are still being read. */
const REFRESH_MS = 2000
const COLUMNS = 4
/** Captures to offer before anything is typed. */
const RECENT_COUNT = 12
/** About how tall a row of thumbnails is. */
const ROW_HEIGHT = 184

interface ProjectGroup {
  name: string
  entries: CaptureRecord[]
}

interface Hit {
  entry: CaptureRecord
  /** Under the name: the project, or why it matched when that isn't clear from the name. */
  detail?: string
}

/** Searches as the user types, and again when `entries` changes or more captures were read. */
function useLibrarySearch(query: string, entries: CaptureRecord[]): LibrarySearchResult | null {
  const [result, setResult] = useState<LibrarySearchResult | null>(null)

  useEffect(() => {
    if (!query) {
      setResult(null)
      return
    }
    let isCurrent = true
    let timer = 0
    const run = async () => {
      const next = await window.grabbit.librarySearch(query)
      if (!isCurrent) return
      setResult(next)
      if (next.unread > 0) timer = window.setTimeout(() => void run(), REFRESH_MS)
    }
    timer = window.setTimeout(() => void run(), TYPING_PAUSE_MS)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [query, entries])

  return query ? result : null
}

/** Mount it to open it. Focus stays in the field; the arrow keys move through the results. */
export function LibrarySearchDialog({
  entries,
  projects,
  finalFocus,
  renderCover,
  onOpenCapture,
  onOpenProject,
  onClose
}: {
  /** Newest first. */
  entries: CaptureRecord[]
  projects: ProjectGroup[]
  /** Not simply where focus was: a project in the sidebar opens when it gets focus. */
  finalFocus: RefObject<HTMLElement | null>
  renderCover: (entry: CaptureRecord) => ReactNode
  onOpenCapture: (entry: CaptureRecord) => void
  onOpenProject: (name: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  /** Left and right move the text cursor until the up or down arrow goes to the results. */
  const [isInResults, setIsInResults] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const trimmed = query.trim()
  const result = useLibrarySearch(trimmed, entries)

  const folders = useMemo(() => {
    const names = new Set(searchFolders(trimmed, projects.map((p) => p.name)))
    return projects.filter((p) => names.has(p.name))
  }, [trimmed, projects])

  const hits = useMemo((): Hit[] => {
    if (!trimmed) {
      return entries.slice(0, RECENT_COUNT).map((entry) => ({ entry, detail: entry.projectTag }))
    }
    const byId = new Map(entries.map((e) => [e.id, e]))
    return (result?.matches ?? []).flatMap(({ id, snippet }) => {
      const entry = byId.get(id)
      return entry ? [{ entry, detail: snippet ?? entry.projectTag }] : []
    })
  }, [trimmed, entries, result])

  const rows = useMemo(() => {
    const list: Array<{ id: string; from: number; hits: Hit[] }> = []
    for (let from = 0; from < hits.length; from += COLUMNS) {
      list.push({ id: hits[from].entry.id, from, hits: hits.slice(from, from + COLUMNS) })
    }
    return list
  }, [hits])

  const count = folders.length + hits.length
  // Results can shrink under the highlight while captures are still being read.
  const current = Math.min(active, count - 1)
  const currentHit = current - folders.length

  useLayoutEffect(() => {
    if (current === 0) listRef.current?.scrollTo({ top: 0 })
    else document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const open = (index: number) => {
    const hit = hits[index - folders.length]
    if (index < 0 || index >= count) return
    onClose()
    if (hit) onOpenCapture(hit.entry)
    else onOpenProject(folders[index].name)
  }

  /** One step up or down, which is a whole row between thumbnails. */
  const vertical = (dir: 1 | -1): number => {
    if (currentHit < 0) return current + dir
    const next = currentHit + dir * COLUMNS
    if (next < 0) return folders.length > 0 ? folders.length - 1 : current
    if (next < hits.length) return folders.length + next
    const isLastRow = Math.floor(currentHit / COLUMNS) === Math.floor((hits.length - 1) / COLUMNS)
    return isLastRow ? current : count - 1
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Return can also confirm a word in a Japanese or Chinese keyboard.
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    let next: number
    if (e.key === 'Enter') {
      // Focus leaves the field on close, and the same key press would click what gets it.
      e.preventDefault()
      open(current)
      return
    } else if (e.key === 'ArrowDown') next = vertical(1)
    else if (e.key === 'ArrowUp') next = vertical(-1)
    else if (e.key === 'ArrowRight' && isInResults && currentHit >= 0) next = current + 1
    else if (e.key === 'ArrowLeft' && isInResults && currentHit > 0) next = current - 1
    else return
    e.preventDefault()
    setIsInResults(true)
    setActive(Math.max(0, Math.min(next, count - 1)))
  }

  return (
    <ModalDialog
      title="Search"
      className="search-dialog"
      showsClose
      initialFocus={inputRef}
      finalFocus={finalFocus}
      onClose={onClose}
    >
      <div className="search-dialog__bar">
        <MagnifyingGlassIcon size={16} />
        <input
          ref={inputRef}
          className="search-dialog__input"
          type="text"
          role="combobox"
          aria-label="Search captures"
          aria-expanded={count > 0}
          aria-controls="library-search-results"
          aria-activedescendant={count > 0 ? optionId(current) : undefined}
          value={query}
          placeholder="Search names, projects, and what’s in your captures"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setIsInResults(false)
          }}
          onKeyDown={onKeyDown}
        />
      </div>

      <div ref={listRef} className="search-dialog__results" id="library-search-results" role="listbox">
        {folders.length > 0 ? (
          <div className="search-dialog__section" role="group" aria-label="Projects">
            <div className="search-dialog__label">Projects</div>
            {folders.map((project, index) => (
              <div
                key={project.name}
                id={optionId(index)}
                role="option"
                aria-selected={index === current}
                className="search-dialog__project"
                onClick={() => open(index)}
              >
                <FolderIcon size={16} />
                <span className="search-dialog__name">{project.name}</span>
                <span className="search-dialog__detail">{project.entries.length}</span>
              </div>
            ))}
          </div>
        ) : null}

        {hits.length > 0 ? (
          <div
            className="search-dialog__section"
            role="group"
            aria-label={trimmed ? 'Captures' : 'Recent'}
          >
            <div className="search-dialog__label">{trimmed ? 'Captures' : 'Recent'}</div>
            <LazyBlocks
              items={rows}
              rowHeight={ROW_HEIGHT}
              pinnedId={rows[Math.floor(currentHit / COLUMNS)]?.id}
            >
              {(row) => (
                <div
                  className="search-dialog__row"
                  role="presentation"
                  style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
                >
                  {row.hits.map(({ entry, detail }, column) => {
                    const index = folders.length + row.from + column
                    const name = entry.displayName || 'Untitled'
                    return (
                      <div
                        key={entry.id}
                        id={optionId(index)}
                        role="option"
                        aria-selected={index === current}
                        className="search-dialog__capture"
                        title={name}
                        onClick={() => open(index)}
                      >
                        {renderCover(entry)}
                        <span className="search-dialog__name">{name}</span>
                        {detail ? (
                          <span className="search-dialog__detail" title={detail}>
                            {detail}
                          </span>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </LazyBlocks>
          </div>
        ) : null}

        {result ? <SearchNote query={trimmed} result={result} shownCount={count} /> : null}
      </div>
    </ModalDialog>
  )
}

function optionId(index: number): string {
  return `library-search-option-${index}`
}

/** Under the results: nothing found, or captures that can't be found by their contents yet. */
function SearchNote({
  query,
  result,
  shownCount
}: {
  query: string
  result: LibrarySearchResult
  shownCount: number
}) {
  const { unread, matches } = result
  return (
    <>
      {shownCount === 0 ? (
        <p className="search-dialog__note">
          {matches.length > 0
            ? 'Matches are hidden by the media filter.'
            : `Nothing matches “${query}”.`}
        </p>
      ) : null}
      {unread > 0 ? (
        <p className="search-dialog__note" role="status">
          Still reading {unread === 1 ? '1 capture' : `${unread} captures`}. More may turn up.
        </p>
      ) : null}
    </>
  )
}
