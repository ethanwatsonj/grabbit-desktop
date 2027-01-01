import { useRef, type ReactNode, type RefObject } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Cross2Icon } from './Icons'

/**
 * Grabbit's modal card. Base UI keeps Tab inside it, closes it on Escape or a click outside,
 * and gives focus back afterwards. Mount it to open it; `onClose` should unmount it.
 */
export function ModalDialog({
  title,
  description,
  role = 'dialog',
  className = '',
  showsClose = false,
  initialFocus,
  finalFocus,
  onClose,
  children
}: {
  title: ReactNode
  description?: ReactNode
  /** `alertdialog` for a question that has to be answered. */
  role?: 'dialog' | 'alertdialog'
  className?: string
  /** Adds the × in the corner. */
  showsClose?: boolean
  initialFocus?: RefObject<HTMLElement | null>
  /** Where focus goes on close. By default, back to where it was. */
  finalFocus?: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        {/* A dialog can cover the draggable title bar, where clicks wouldn't reach it. */}
        <Dialog.Backdrop
          className="modal-backdrop titlebar-no-drag"
          // Also when it opens from another dialog, such as Settings.
          forceRender
        />
        <Dialog.Viewport className="modal-viewport titlebar-no-drag">
          <Dialog.Popup
            className={`modal-card ${className}`.trim()}
            role={role}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
          >
            {showsClose ? (
              <Dialog.Close className="modal-close" title="Close" aria-label="Close">
                <Cross2Icon />
              </Dialog.Close>
            ) : null}
            <Dialog.Title render={<h3 />}>{title}</Dialog.Title>
            {description ? <Dialog.Description>{description}</Dialog.Description> : null}
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** A yes-or-no question. The confirm button starts focused, so Return accepts. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm
}: {
  title: string
  description: ReactNode
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const confirmRef = useRef<HTMLButtonElement>(null)
  return (
    <ModalDialog
      role="alertdialog"
      title={title}
      description={description}
      initialFocus={confirmRef}
      onClose={onCancel}
    >
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button ref={confirmRef} type="button" className="btn solid" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </ModalDialog>
  )
}
