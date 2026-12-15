import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDownIcon, CircleBackslashIcon, FolderIcon, PlusIcon } from './Icons'
import { ShimmerText } from './Shimmer'
import { SlideUpReplace } from './SlideUpReplace'
import { SoftDropdownDivider, SoftDropdownPanel, SoftDropdownRow } from './SoftDropdown'
import { stripLeadingListMarker } from '../../../shared/projectLabel'

function isEmptyProject(value: string): boolean {
  const t = value.trim()
  return t === '' || t.toLowerCase() === 'none'
}

function sameLabel(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * TagKindDropdown (kind: project) — folder icon + editable name | divider | chevron menu.
 * Read-only / loading keep the chrome but block editing and the menu.
 */
export function TagKindDropdown({
  selected,
  options,
  suggestedProjects = [],
  isReadOnly = false,
  isLoading = false,
  slidesSelectionChanges = false,
  fillsAvailableWidth = false,
  onRemove,
  onSelect,
  onCreateNew
}: {
  selected: string
  options: string[]
  /** Tidy project fits, shown at the top of the menu with a Suggested badge. */
  suggestedProjects?: string[]
  isReadOnly?: boolean
  isLoading?: boolean
  slidesSelectionChanges?: boolean
  fillsAvailableWidth?: boolean
  onRemove?: () => void
  onSelect: (name: string) => void
  onCreateNew: () => void
}) {
  const blocksEditing = isReadOnly || isLoading
  const emptySelection = isEmptyProject(selected)
  const displayText = emptySelection ? 'None' : selected
  const [draft, setDraft] = useState(emptySelection ? '' : selected)
  const [focused, setFocused] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const chevronRef = useRef<HTMLButtonElement>(null)
  const skipCommitRef = useRef(false)

  useEffect(() => {
    if (!focused) setDraft(emptySelection ? '' : selected)
  }, [selected, emptySelection, focused])

  useEffect(() => {
    if (blocksEditing) {
      setFocused(false)
      setMenuOpen(false)
    }
  }, [blocksEditing])

  useLayoutEffect(() => {
    if (!menuOpen) return
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (rect) setMenuPos({ top: rect.bottom + 4, left: rect.left })
    }
    place()
    // Capture scroll so overflow containers (e.g. To Tidy list) keep the menu anchored.
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [menuOpen])

  const applySelection = (name: string) => {
    const normalized = name.trim()
    if (!normalized) return
    setDraft(normalized)
    onSelect(normalized)
  }

  const commitDraft = () => {
    if (blocksEditing) {
      setDraft(emptySelection ? '' : selected)
      return
    }
    const trimmed = draft.trim()
    if (trimmed === '' || trimmed.toLowerCase() === 'none') {
      if (onRemove && !emptySelection) onRemove()
      else setDraft(emptySelection ? '' : selected)
      return
    }
    if (!emptySelection && trimmed.toLowerCase() === selected.toLowerCase()) {
      setDraft(selected)
      return
    }
    applySelection(trimmed)
  }

  const suggested = suggestedProjects
    .map((name) => stripLeadingListMarker(name))
    .filter((name, i, all) => name && all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === i)
  const suggestedKeys = new Set(suggested.map((name) => name.toLowerCase()))
  const restOptions = options.filter((name) => !suggestedKeys.has(name.toLowerCase()))

  const usesSlide = slidesSelectionChanges && blocksEditing && !isLoading && !focused
  const textTone = emptySelection
    ? 'is-empty'
    : blocksEditing
      ? 'is-secondary'
      : 'is-primary'

  const fieldWidth = fillsAvailableWidth
    ? undefined
    : { width: `clamp(88px, ${Math.max(displayText.length, draft.length) + 1}ch, 200px)` }

  return (
    <div
      ref={rootRef}
      className={[
        'tag-dd',
        'titlebar-no-drag',
        focused ? 'is-focused' : '',
        menuOpen ? 'is-menu-open' : '',
        blocksEditing ? 'is-blocked' : '',
        fillsAvailableWidth ? 'is-fill' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      title={isLoading ? 'Tidying…' : undefined}
    >
      <div className="tag-dd__field">
        <span className="tag-dd__icon">
          <FolderIcon />
        </span>
        {isLoading ? (
          <ShimmerText active className={`tag-dd__text ${textTone}`} style={fieldWidth}>
            {displayText}
          </ShimmerText>
        ) : usesSlide ? (
          <SlideUpReplace value={displayText} className="tag-dd__slide">
            <span className={`tag-dd__text ${textTone}`}>{displayText}</span>
          </SlideUpReplace>
        ) : (
          <input
            className={`tag-dd__input ${textTone}`}
            style={fieldWidth}
            value={draft}
            placeholder="None"
            readOnly={blocksEditing}
            tabIndex={blocksEditing ? -1 : 0}
            spellCheck={false}
            onFocus={(e) => {
              if (blocksEditing) return
              setFocused(true)
              setDraft(emptySelection ? '' : selected)
              requestAnimationFrame(() => e.target.select())
            }}
            onBlur={() => {
              setFocused(false)
              if (skipCommitRef.current) {
                skipCommitRef.current = false
                setDraft(emptySelection ? '' : selected)
                return
              }
              commitDraft()
            }}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.target as HTMLInputElement).blur()
              } else if (e.key === 'Escape') {
                skipCommitRef.current = true
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
        )}
      </div>
      <span className="tag-dd__divider" />
      {blocksEditing ? (
        <span className="tag-dd__chevron" aria-hidden>
          <ChevronDownIcon />
        </span>
      ) : (
        <button
          ref={chevronRef}
          type="button"
          className="tag-dd__chevron"
          aria-expanded={menuOpen}
          title="Choose project folder"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <ChevronDownIcon />
        </button>
      )}
      {menuOpen && menuPos
        ? createPortal(
            <SoftDropdownPanel
              // Portal escapes transform/filter ancestors that break position:fixed.
              ref={menuRef}
              style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, zIndex: 80 }}
            >
              {suggested.map((name) => (
                <SoftDropdownRow
                  key={`suggested-${name}`}
                  title={name}
                  icon={<FolderIcon />}
                  badge="Suggested"
                  isSelected={name.toLowerCase() === selected.toLowerCase()}
                  onSelect={() => applySelection(name)}
                  onRequestClose={() => setMenuOpen(false)}
                />
              ))}
              {suggested.length > 0 && restOptions.length > 0 ? <SoftDropdownDivider /> : null}
              {restOptions.map((name) => (
                <SoftDropdownRow
                  key={name}
                  title={name}
                  icon={<FolderIcon />}
                  isSelected={name.toLowerCase() === selected.toLowerCase()}
                  onSelect={() => applySelection(name)}
                  onRequestClose={() => setMenuOpen(false)}
                />
              ))}
              {restOptions.length > 0 || suggested.length > 0 ? <SoftDropdownDivider /> : null}
              {onRemove && !emptySelection ? (
                <SoftDropdownRow
                  title="None"
                  icon={<CircleBackslashIcon />}
                  onSelect={() => onRemove()}
                  onRequestClose={() => setMenuOpen(false)}
                />
              ) : null}
              <SoftDropdownRow
                title="Custom…"
                icon={<PlusIcon />}
                onSelect={() => onCreateNew()}
                onRequestClose={() => setMenuOpen(false)}
              />
            </SoftDropdownPanel>,
            document.body
          )
        : null}
    </div>
  )
}

/** To Tidy filename: input + suggested name in one box, with a quiet Accept. */
export function TidyNameField({
  value,
  suggestedName,
  fillsAvailableWidth = true,
  onCommit,
  onAccept
}: {
  value: string
  suggestedName?: string | null
  fillsAvailableWidth?: boolean
  onCommit: (name: string) => void
  onAccept: (name: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  const skipCommitRef = useRef(false)
  const suggestion = suggestedName?.trim() ? stripLeadingListMarker(suggestedName) : ''
  const showsSuggestion = Boolean(suggestion) && !sameLabel(suggestion, draft)
  const customDraft = Boolean(draft.trim()) && !sameLabel(draft, value) && !sameLabel(draft, suggestion)
  const showsInputAccept = !showsSuggestion || customDraft

  useEffect(() => {
    if (!focused) setDraft(value)
  }, [value, focused])

  const commit = (raw = draft) => {
    const trimmed = raw.trim()
    if (!trimmed || sameLabel(trimmed, value)) {
      setDraft(value)
      return trimmed || value
    }
    setDraft(trimmed)
    onCommit(trimmed)
    return trimmed
  }

  const accept = (nextName: string) => {
    const next = nextName.trim() || value
    skipCommitRef.current = true
    setDraft(next)
    setFocused(false)
    onAccept(next)
  }

  return (
    <div
      className={[
        'tidy-name',
        'titlebar-no-drag',
        focused ? 'is-focused' : '',
        showsSuggestion ? 'has-suggest' : '',
        fillsAvailableWidth ? 'is-fill' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="tidy-name__row">
        <input
          className="tidy-name__input"
          value={draft}
          placeholder="Name"
          spellCheck={false}
          title="Edit file name"
          aria-label="File name"
          onFocus={(e) => {
            setFocused(true)
            requestAnimationFrame(() => e.target.select())
          }}
          onBlur={() => {
            setFocused(false)
            if (skipCommitRef.current) {
              skipCommitRef.current = false
              return
            }
            commit()
          }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              ;(e.target as HTMLInputElement).blur()
            } else if (e.key === 'Escape') {
              skipCommitRef.current = true
              setDraft(value)
              ;(e.target as HTMLInputElement).blur()
            }
          }}
        />
        {showsInputAccept ? (
          <button
            type="button"
            className="tidy-name__accept"
            title="Accept file name"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => accept(draft)}
          >
            Accept
          </button>
        ) : null}
      </div>
      {showsSuggestion ? (
        <div className="tidy-name__suggest">
          <button
            type="button"
            className="tidy-name__suggest-name"
            title={suggestion}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => accept(suggestion)}
          >
            {suggestion}
          </button>
          <button
            type="button"
            className="tidy-name__accept"
            title="Accept suggested file name"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => accept(suggestion)}
          >
            Accept
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** Tidy rename suggestion: neutral soft-control name field. */
export function SuggestedNameField({
  name,
  onCommit,
  fillsAvailableWidth = false
}: {
  name: string
  onCommit: (name: string) => void
  fillsAvailableWidth?: boolean
}) {
  const [draft, setDraft] = useState(name)
  const [focused, setFocused] = useState(false)
  const skipCommitRef = useRef(false)

  useEffect(() => {
    if (!focused) setDraft(name)
  }, [name, focused])

  const commit = () => {
    const trimmed = draft.trim()
    if (!trimmed || trimmed.toLowerCase() === name.toLowerCase()) {
      setDraft(name)
      return
    }
    setDraft(trimmed)
    onCommit(trimmed)
  }

  return (
    <div
      className={`suggest-name titlebar-no-drag ${focused ? 'is-focused' : ''} ${fillsAvailableWidth ? 'is-fill' : ''}`}
    >
      <input
        className="suggest-name__input"
        style={
          fillsAvailableWidth
            ? undefined
            : { width: `clamp(128px, ${Math.max(draft.length, name.length) + 2}ch, 440px)` }
        }
        value={draft}
        placeholder="Name"
        spellCheck={false}
        title="Edit suggested name"
        onFocus={(e) => {
          setFocused(true)
          requestAnimationFrame(() => e.target.select())
        }}
        onBlur={() => {
          setFocused(false)
          if (skipCommitRef.current) {
            skipCommitRef.current = false
            setDraft(name)
            return
          }
          commit()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            ;(e.target as HTMLInputElement).blur()
          } else if (e.key === 'Escape') {
            skipCommitRef.current = true
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
    </div>
  )
}
