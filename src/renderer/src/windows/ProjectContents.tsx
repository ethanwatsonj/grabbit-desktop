import { insideLabel } from '../../../shared/projectContents'
import type { ProjectContents } from '../../../shared/types'
import { DotsHorizontalIcon } from '../design/Icons'
import { ConfirmDialog } from '../design/ModalDialog'
import { SoftDropdown, SoftDropdownRow } from '../design/SoftDropdown'

/** Says what a project's folder holds that Grabbit leaves alone and does not show. */
export function ProjectMenu({ contents }: { contents: ProjectContents | undefined }) {
  const inside = contents && insideLabel(contents)
  // Both are in the project folder, so that is the folder Finder opens.
  const path = contents?.subfolderPath ?? contents?.otherFilePath
  if (!inside || !path) return null
  return (
    <SoftDropdown iconOnly value={<DotsHorizontalIcon />} title="More" align="trailing">
      <SoftDropdownRow
        title="Show in Finder"
        onSelect={() => void window.grabbit.historyRevealPath(path)}
      />
      <p className="library-project__inside">{inside}</p>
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
  return (
    <ConfirmDialog
      title="Move project to Trash?"
      description={`“${name}” and its captures will be moved to the Trash. ${note}`}
      confirmLabel="Move to Trash"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
