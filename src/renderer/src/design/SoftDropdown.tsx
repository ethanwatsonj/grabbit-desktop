import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { ChevronDownIcon } from './Icons'

export function SoftDropdownDivider() {
  return <div className="soft-dropdown__divider" role="separator" />
}

/** Non-interactive label at the top of a context menu (e.g. file type). */
export function SoftDropdownHeader({ title }: { title: string }) {
  return (
    <div className="soft-dropdown__header" role="presentation">
      {title}
    </div>
  )
}

export function SoftDropdownRow({
  title,
  icon,
  isSelected = false,
  shortcut,
  badge,
  dismissesMenu = true,
  onSelect,
  onRequestClose
}: {
  title: string
  icon?: ReactNode
  isSelected?: boolean
  shortcut?: string
  badge?: string
  dismissesMenu?: boolean
  onSelect: () => void
  onRequestClose?: () => void
}) {
  // Context menus omit icons, so skip the leading column and let the label
  // sit at the normal left inset. Selected rows keep their icon and show a
  // trailing check instead of replacing it.
  const showLeading = Boolean(icon)

  return (
    <button
      type="button"
      className={`soft-dropdown__row${showLeading ? '' : ' soft-dropdown__row--plain'}${isSelected ? ' is-selected' : ''}`}
      onClick={() => {
        onSelect()
        if (dismissesMenu) onRequestClose?.()
      }}
    >
      {showLeading ? <span className="soft-dropdown__leading">{icon}</span> : null}
      <span className="soft-dropdown__title">{title}</span>
      {badge ? <span className="soft-dropdown__badge">{badge}</span> : null}
      {shortcut ? <span className="soft-dropdown__shortcut">{shortcut}</span> : null}
      {isSelected ? (
        <span className="soft-dropdown__check" aria-hidden>
          ✓
        </span>
      ) : null}
    </button>
  )
}

export const SoftDropdownPanel = forwardRef<
  HTMLDivElement,
  {
    children: ReactNode
    style?: CSSProperties
    className?: string
  }
>(function SoftDropdownPanel({ children, style, className = '' }, ref) {
  return (
    <div
      ref={ref}
      className={`soft-dropdown__panel titlebar-no-drag ${className}`.trim()}
      style={style}
      role="menu"
    >
      {children}
    </div>
  )
})

type Align = 'leading' | 'trailing'

/** Soft control + floating menu (SoftDropdownAnchor). */
export function SoftDropdown({
  label,
  value,
  align = 'trailing',
  open: controlledOpen,
  onOpenChange,
  children,
  className = '',
  iconOnly = false,
  active = false,
  size = 'md',
  title
}: {
  label?: string
  value?: ReactNode
  align?: Align
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: (api: { close: () => void }) => ReactNode
  className?: string
  iconOnly?: boolean
  active?: boolean
  /** `sm` shares one control height with small icon buttons. */
  size?: 'sm' | 'md'
  title?: string
}) {
  const [uncontrolled, setUncontrolled] = useState(false)
  const open = controlledOpen ?? uncontrolled
  const setOpen = (next: boolean) => {
    onOpenChange?.(next)
    if (controlledOpen === undefined) setUncontrolled(next)
  }
  const rootRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <div
      className={`soft-dropdown titlebar-no-drag ${size === 'sm' ? 'soft-dropdown--sm' : ''} ${className}`.trim()}
      ref={rootRef}
    >
      <button
        type="button"
        className={
          iconOnly
            ? `btn-icon ${size === 'sm' ? 'btn-icon--sm' : ''} ${active ? 'is-active' : ''} ${open ? 'is-open' : ''}`
            : `soft-control ${size === 'sm' ? 'soft-control--sm' : ''} ${open ? 'is-open' : ''}`
        }
        aria-expanded={open}
        aria-controls={menuId}
        title={title}
        onClick={() => setOpen(!open)}
      >
        {iconOnly ? (
          value
        ) : (
          <>
            {label ? <span className="soft-control__label">{label}</span> : null}
            {value ? <span className="soft-control__value">{value}</span> : null}
            <span className="soft-control__chevron" aria-hidden>
              <ChevronDownIcon padding="none" />
            </span>
          </>
        )}
      </button>
      {open ? (
        <SoftDropdownPanel
          className={align === 'trailing' ? 'align-end' : 'align-start'}
          style={{ position: 'absolute', top: 'calc(100% + 4px)', zIndex: 50 }}
        >
          <div id={menuId}>{children({ close })}</div>
        </SoftDropdownPanel>
      ) : null}
    </div>
  )
}
