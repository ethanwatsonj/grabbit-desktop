import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type {
  CaptureRecord,
  LibraryChatSuggestionStatus,
  MergeProjectSuggestion,
  MoveFileSuggestion,
  RenameFileSuggestion,
  TrashFileSuggestion
} from '../../../shared/types'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Cross2Icon,
  CursorTextIcon,
  FolderIcon,
  FolderMoveIcon,
  LayersIcon,
  TrashIcon
} from '../design/Icons'
import { SidebarReveal } from '../design/SidebarReveal'
import { TagKindDropdown } from '../design/TagControls'

export type WithStatus<T> = T & { status: LibraryChatSuggestionStatus }
export type SuggestionKind = 'merge' | 'rename' | 'move' | 'trash'

const PREVIEW_CAP = 4
const FILE_GONE = 'This file was moved, renamed or deleted.'

export function sameProjectName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0
}

/** One icon per kind of suggestion, so a list of cards can be scanned. */
export function SuggestionKindIcon({ kind }: { kind: SuggestionKind }) {
  switch (kind) {
    case 'merge':
      return <LayersIcon />
    case 'rename':
      return <CursorTextIcon />
    case 'move':
      return <FolderMoveIcon />
    case 'trash':
      return <TrashIcon />
  }
}

function PreviewThumb({ entry }: { entry: CaptureRecord }) {
  const path = entry.thumbnailPath ?? entry.path
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      let next: unknown = null
      try {
        next = await window.grabbit.readFileDataUrl(path, { allowDownload: false, asCover: true })
      } catch {
        /* show the empty tile */
      }
      if (!cancelled) setUrl(typeof next === 'string' && next ? next : null)
    })()
    return () => {
      cancelled = true
    }
  }, [path])

  return (
    <span className="chat-card__thumb">
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </span>
  )
}

/** Folder icon plus name. `plain` drops the box, for a project the file is leaving. */
function ProjectChip({ name, plain = false }: { name: string; plain?: boolean }) {
  return (
    <span className={`chat-card__project${plain ? ' is-plain' : ''}`} title={name}>
      <FolderIcon />
      <span>{name}</span>
    </span>
  )
}

/** One project going into a merge. */
function MergeSource({ name, entries }: { name: string; entries: CaptureRecord[] }) {
  return (
    <div className="chat-card__source">
      <span className="chat-card__label" title={name}>
        {name}
      </span>
      <div className="chat-card__thumbs">
        {entries.length > 0 ? (
          entries.map((e) => <PreviewThumb key={e.id} entry={e} />)
        ) : (
          <span className="chat-card__empty">No previews</span>
        )}
      </div>
    </div>
  )
}

function fileCount(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}

/** Shared frame: type icon and title, reason, content, then the action and Dismiss. */
function SuggestionCard({
  kind,
  title,
  status,
  reason,
  children,
  blocked,
  acceptLabel = 'Accept',
  acceptedLabel = 'Accepted',
  onAccept,
  onDismiss
}: {
  kind: SuggestionKind
  title: string
  status: LibraryChatSuggestionStatus
  reason: string
  children?: ReactNode
  /** Why this can't be accepted right now. */
  blocked?: string | null
  acceptLabel?: string
  acceptedLabel?: string
  /** Resolves false when the change could not be made. */
  onAccept: () => Promise<boolean> | void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(status === 'pending')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const bodyId = useId()

  // Adjusted while rendering, so an accepted card starts closing right away.
  const [shownStatus, setShownStatus] = useState(status)
  if (status !== shownStatus) {
    setShownStatus(status)
    setOpen(status === 'pending')
  }

  const accept = async () => {
    setBusy(true)
    setFailed(false)
    let ok = true
    try {
      ok = (await onAccept()) !== false
    } catch {
      ok = false
    }
    setBusy(false)
    setFailed(!ok)
  }

  const statusLabel = status === 'accepted' ? acceptedLabel : 'Dismissed'

  const body = (
    <div id={bodyId} className="chat-card__body">
      {reason ? <p className="chat-card__reason">{reason}</p> : null}
      {children}
      {status === 'pending' ? (
        <>
          {blocked || failed ? (
            <p className="chat-card__note" role="status">
              {blocked || 'That did not work. The file may be in use or still in iCloud.'}
            </p>
          ) : null}
          <div className="chat-card__actions">
            <button
              type="button"
              className="btn chat-card__accept"
              disabled={busy || Boolean(blocked)}
              onClick={() => void accept()}
            >
              {acceptLabel}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        </>
      ) : (
        <p className={`chat-card__outcome is-${status}`}>
          {status === 'accepted' ? <CheckIcon /> : <Cross2Icon />}
          {statusLabel}
        </p>
      )}
    </div>
  )
  // Accepting changes the content. Hold the old content until the card has closed,
  // so its height doesn't jump at the start of the motion.
  const openBody = useRef<ReactNode>(null)
  if (open && status === shownStatus) openBody.current = body

  return (
    <div className={`chat-card is-${kind} is-${status}`}>
      <button
        type="button"
        className="chat-card__header"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="chat-card__kind">
          <SuggestionKindIcon kind={kind} />
        </span>
        <span className="chat-card__title" title={title}>
          {title}
        </span>
        {status !== 'pending' && !open ? (
          <span className={`chat-card__status is-${status}`} role="img" aria-label={statusLabel}>
            {status === 'accepted' ? <CheckIcon /> : <Cross2Icon />}
          </span>
        ) : null}
        <span className="chat-card__chevron">{open ? <ChevronUpIcon /> : <ChevronDownIcon />}</span>
      </button>

      <SidebarReveal open={open}>{openBody.current}</SidebarReveal>
    </div>
  )
}

function mergeTitle(s: { from: string; into: string; name: string }, done: boolean): string {
  const verb = done ? 'Merged' : 'Merge'
  const name = s.name || s.into
  if (sameProjectName(name, s.into)) return `${verb} ${s.from} into ${s.into}`
  if (sameProjectName(name, s.from)) return `${verb} ${s.into} into ${s.from}`
  return `${verb} ${s.from} and ${s.into} into ${name}`
}

export function MergeSuggestionCard({
  suggestion,
  entries,
  entriesById,
  projects,
  onAccept,
  onDismiss,
  onRename
}: {
  suggestion: WithStatus<MergeProjectSuggestion>
  entries: CaptureRecord[]
  entriesById: Map<string, CaptureRecord>
  projects: string[]
  onAccept: () => void
  onDismiss: () => void
  /** Changes what the merged project will be called. */
  onRename: (name: string) => void
}) {
  const { from, into, status } = suggestion
  const name = suggestion.name || into
  const resultRef = useRef<HTMLDivElement>(null)

  const thumbs = (ids: string[]): CaptureRecord[] =>
    ids
      .map((id) => entriesById.get(id))
      .filter((e): e is CaptureRecord => Boolean(e))
      .slice(0, PREVIEW_CAP)

  const exists = (p: string): boolean => projects.some((x) => sameProjectName(x, p))
  const missing = [from, into].find((p) => !exists(p))
  const isOneOfPair = sameProjectName(name, from) || sameProjectName(name, into)
  const blocked = missing
    ? `“${missing}” no longer exists.`
    : name.startsWith('.')
      ? 'A project name can’t start with a period.'
      : !isOneOfPair && exists(name)
        ? `“${name}” is already another project.`
        : null

  const rename = (raw: string) => {
    const next = raw.replace(/[\\/:]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)
    if (next) onRename([from, into].find((p) => sameProjectName(p, next)) ?? next)
  }

  const total = entries.filter(
    (e) =>
      e.projectTag && (sameProjectName(e.projectTag, from) || sameProjectName(e.projectTag, into))
  ).length

  return (
    <SuggestionCard
      kind="merge"
      title={mergeTitle(suggestion, status === 'accepted')}
      status={status}
      reason={suggestion.reason}
      blocked={blocked}
      acceptLabel="Merge"
      acceptedLabel="Merged"
      onAccept={onAccept}
      onDismiss={onDismiss}
    >
      {status === 'accepted' ? null : (
        <div className="chat-card__merge">
          <div className="chat-card__sources">
            <MergeSource name={from} entries={thumbs(suggestion.previewFromIds)} />
            <MergeSource name={into} entries={thumbs(suggestion.previewIntoIds)} />
          </div>
          <span className="chat-card__bracket" aria-hidden />
          <div className="chat-card__result" ref={resultRef}>
            <TagKindDropdown
              selected={name}
              options={[from, into]}
              isReadOnly={status !== 'pending'}
              onSelect={rename}
              onCreateNew={() => resultRef.current?.querySelector('input')?.focus()}
            />
            <span className="chat-card__count">{fileCount(total)}</span>
          </div>
        </div>
      )}
    </SuggestionCard>
  )
}

export function RenameSuggestionCard({
  suggestion,
  entry,
  onAccept,
  onDismiss
}: {
  suggestion: WithStatus<RenameFileSuggestion>
  entry: CaptureRecord | undefined
  onAccept: () => Promise<boolean>
  onDismiss: () => void
}) {
  const { currentName, name, status } = suggestion

  return (
    <SuggestionCard
      kind="rename"
      title={status === 'accepted' ? `Renamed to ${name}` : `Rename ${currentName}`}
      status={status}
      reason={suggestion.reason}
      blocked={entry ? null : FILE_GONE}
      onAccept={onAccept}
      onDismiss={onDismiss}
    >
      <div className="chat-card__file">
        {entry ? <PreviewThumb entry={entry} /> : null}
        <dl className="chat-card__rename">
          <div>
            <dt>{status === 'accepted' ? 'Before' : 'Current'}</dt>
            <dd title={currentName}>{currentName}</dd>
          </div>
          <div>
            <dt>{status === 'accepted' ? 'Now' : 'Suggested'}</dt>
            <dd title={name}>
              <span className="chat-card__chip">{name}</span>
            </dd>
          </div>
        </dl>
      </div>
    </SuggestionCard>
  )
}

export function MoveSuggestionCard({
  suggestion,
  entry,
  projects,
  onAccept,
  onDismiss
}: {
  suggestion: WithStatus<MoveFileSuggestion>
  entry: CaptureRecord | undefined
  projects: string[]
  onAccept: () => Promise<boolean>
  onDismiss: () => void
}) {
  const { from, to, fileName, status } = suggestion

  const targetExists = projects.some((p) => sameProjectName(p, to))
  const inTarget = Boolean(entry?.projectTag && sameProjectName(entry.projectTag, to))

  const blocked = !entry
    ? FILE_GONE
    : !targetExists
      ? `“${to}” no longer exists.`
      : inTarget
        ? `This file is already in “${to}”.`
        : null

  return (
    <SuggestionCard
      kind="move"
      title={`${status === 'accepted' ? 'Moved' : 'Move'} ${fileName} to ${to}`}
      status={status}
      reason={suggestion.reason}
      blocked={blocked}
      onAccept={onAccept}
      onDismiss={onDismiss}
    >
      <div className="chat-card__file">
        {entry ? <PreviewThumb entry={entry} /> : null}
        <div className="chat-card__names">
          <span className="chat-card__new-name">{fileName}</span>
          <div className="chat-card__route">
            {from ? (
              <ProjectChip name={from} plain />
            ) : (
              <span className="chat-card__old-name">Not in a project</span>
            )}
            <span className="chat-card__arrow" aria-label="to">
              →
            </span>
            <ProjectChip name={to} />
          </div>
        </div>
      </div>
    </SuggestionCard>
  )
}

export function TrashSuggestionCard({
  suggestion,
  entry,
  onAccept,
  onDismiss
}: {
  suggestion: WithStatus<TrashFileSuggestion>
  entry: CaptureRecord | undefined
  onAccept: () => Promise<boolean>
  onDismiss: () => void
}) {
  const { fileName, status } = suggestion

  return (
    <SuggestionCard
      kind="trash"
      title={`${status === 'accepted' ? 'Moved' : 'Move'} ${fileName} to Trash`}
      status={status}
      reason={suggestion.reason}
      blocked={entry ? null : FILE_GONE}
      acceptLabel="Move to Trash"
      acceptedLabel="Moved to Trash"
      onAccept={onAccept}
      onDismiss={onDismiss}
    >
      {entry ? (
        <div className="chat-card__file">
          <PreviewThumb entry={entry} />
          <div className="chat-card__names">
            <span className="chat-card__new-name">{fileName}</span>
            <span className="chat-card__old-name">{entry.projectTag || 'Not in a project'}</span>
          </div>
        </div>
      ) : null}
    </SuggestionCard>
  )
}
