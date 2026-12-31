import { useEffect } from 'react'
import { insideLabel } from '../../../shared/projectContents'
import type { ProjectContents } from '../../../shared/types'
import { DotsHorizontalIcon } from '../design/Icons'
import { SoftDropdown, SoftDropdownRow } from '../design/SoftDropdown'

/** Says what a project's folder holds that Grabbit leaves alone and does not show. */
export function ProjectMenu({ contents }: { contents: ProjectContents | undefined }) {
  const inside = contents && insideLabel(contents)
  // Both are in the project folder, so that is the folder Finder opens.
  const path = contents?.subfolderPath ?? contents?.otherFilePath
  if (!inside || !path) return null
  return (
    <SoftDropdown iconOnly value={<DotsHorizontalIcon />} title="More" align="trailing">
      {({ close }) => (
        <>
          <SoftDropdownRow
            title="Show in Finder"
            onSelect={() => void window.grabbit.historyRevealPath(path)}
            onRequestClose={close}
          />
          <p className="library-project__inside">{inside}</p>
        </>
      )}
    </SoftDropdown>
  )
}

/** Asked only when the project holds more than what it shows. */
export function TrashProjectDialog({
  name,
  note,
  onCancel,
  onConfirm
}: {
  name: string
  note: string
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="modal-backdrop" onMouseDown={onCancel} role="presentation">
      <div
        className="modal-card"
        role="alertdialog"
        aria-labelledby="trash-project-title"
        aria-describedby="trash-project-desc"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 id="trash-project-title">Move project to Trash?</h3>
        <p id="trash-project-desc">
          “{name}” and its captures will be moved to the Trash. {note}
        </p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn solid" autoFocus onClick={onConfirm}>
            Move to Trash
          </button>
        </div>
      </div>
    </div>
  )
}
