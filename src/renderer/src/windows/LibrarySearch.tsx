/** Search at the top of the library sidebar: by name, project, and what is in a capture. */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { keepTrashed } from '../../../shared/librarySearch'
import type { LibrarySearchResult } from '../../../shared/types'
import { Cross2Icon, FolderIcon, MagnifyingGlassIcon } from '../design/Icons'

const PLACEHOLDER = 'Search files, folders, etc'
const SHORT_PLACEHOLDER = 'Search files, folders, …'
const TYPING_PAUSE_MS = 120
/** How soon to look again while captures are still being read. */
const REFRESH_MS = 2000

export interface LibrarySearch {
  query: string
  setQuery: (query: string) => void
  isSearching: boolean
  /** Null until the first results for a search arrive. */
  result: LibrarySearchResult | null
}

/** Searches as the user types, and again when `entries` changes or more captures were read. */
export function useLibrarySearch(
  initialQuery: string,
  entries: unknown,
  isTrashed: (id: string) => boolean
): LibrarySearch {
  const [query, setQuery] = useState(initialQuery)
  const [found, setFound] = useState<{ query: string; result: LibrarySearchResult } | null>(null)
  const isTrashedRef = useRef(isTrashed)
  isTrashedRef.current = isTrashed
  const trimmed = query.trim()

  useEffect(() => {
    if (!trimmed) {
      setFound(null)
      return
    }
    let isCurrent = true
    let timer = 0
    const run = async () => {
      const next = await window.grabbit.librarySearch(trimmed)
      if (!isCurrent) return
      setFound((prev) => ({
        query: trimmed,
        result:
          prev?.query === trimmed
            ? { ...next, matches: keepTrashed(prev.result.matches, next.matches, isTrashedRef.current) }
            : next
      }))
      if (next.unread > 0) timer = window.setTimeout(() => void run(), REFRESH_MS)
    }
    timer = window.setTimeout(() => void run(), TYPING_PAUSE_MS)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [trimmed, entries])

  return { query, setQuery, isSearching: trimmed !== '', result: trimmed ? (found?.result ?? null) : null }
}

/** The full placeholder when the field has room for it, otherwise the short one. */
function useFittingPlaceholder(inputRef: RefObject<HTMLInputElement | null>): string {
  const [fits, setFits] = useState(false)

  useLayoutEffect(() => {
    const input = inputRef.current
    const context = document.createElement('canvas').getContext('2d')
    if (!input || !context) return
    const measure = () => {
      const style = getComputedStyle(input)
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
      setFits(Math.ceil(context.measureText(PLACEHOLDER).width) <= input.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(input)
    // The app's font can arrive after the first measurement.
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [inputRef])

  return fits ? PLACEHOLDER : SHORT_PLACEHOLDER
}

export function LibrarySearchField({
  inputRef,
  query,
  onChange,
  onOpenFirst
}: {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  onChange: (query: string) => void
  /** Return or the down arrow: go to the results. */
  onOpenFirst: () => void
}) {
  const placeholder = useFittingPlaceholder(inputRef)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inputRef])

  return (
    <div
      className={`library-search titlebar-no-drag${query ? ' has-query' : ''}`}
      onMouseDown={(e) => {
        // The icon and the edges belong to the field too.
        if (e.target instanceof HTMLElement && e.target.closest('input, button')) return
        e.preventDefault()
        inputRef.current?.focus()
      }}
    >
      <span className="library-search__icon" aria-hidden>
        <MagnifyingGlassIcon size={14} />
      </span>
      <input
        ref={inputRef}
        className="library-search__input"
        type="text"
        value={query}
        placeholder={placeholder}
        aria-label="Search captures"
        title="Search names, projects, and what’s in your captures (⌘F)"
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Return can also confirm a word in a Japanese or Chinese keyboard.
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (query) onChange('')
            else e.currentTarget.blur()
          } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault()
            e.stopPropagation()
            onOpenFirst()
          }
        }}
      />
      {query ? (
        <button
          type="button"
          className="library-search__clear"
          title="Clear search"
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <Cross2Icon size={12} />
        </button>
      ) : null}
    </div>
  )
}

/** A project folder in the results. Opens the project's page. */
export function LibrarySearchFolder({
  name,
  count,
  isSelected,
  onOpen
}: {
  name: string
  count: number
  isSelected: boolean
  onOpen: () => void
}) {
  return (
    <div className={`library-group__header is-result${isSelected ? ' is-selected' : ''}`}>
      <button type="button" className="library-group__name-btn" data-group-name={name} onClick={onOpen}>
        <span className="library-search__folder-icon" aria-hidden>
          <FolderIcon size={14} />
        </span>
        <span className="library-group__name">{name}</span>
        <span className="library-search__folder-count">{count}</span>
      </button>
    </div>
  )
}

/** Under the results: nothing found, or captures that can't be found by their contents yet. */
export function LibrarySearchNote({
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
        <p className="library-search__note">
          {matches.length > 0
            ? 'Matches are hidden by the media filter.'
            : `Nothing matches “${query.trim()}”.`}
        </p>
      ) : null}
      {unread > 0 ? (
        <p className="library-search__note" role="status">
          Still reading {unread === 1 ? '1 capture' : `${unread} captures`}. More may turn up.
        </p>
      ) : null}
    </>
  )
}
