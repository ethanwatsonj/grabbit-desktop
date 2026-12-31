import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { ChevronDownIcon } from './Icons'

export function SoftDropdownDivider() {
  return <Menu.Separator className="soft-dropdown__divider" />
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
  isSelected,
  shortcut,
  badge,
  dismissesMenu = true,
  onSelect
}: {
  title: string
  icon?: ReactNode
  /** Set it, true or false, on rows that are choices. Leave it out for actions. */
  isSelected?: boolean
  shortcut?: string
  badge?: string
  dismissesMenu?: boolean
  onSelect: () => void
}) {
  // Context menus omit icons, so skip the leading column and let the label
  // sit at the normal left inset. Selected rows keep their icon and show a
  // trailing check instead of replacing it.
  const showLeading = Boolean(icon)

  const row = {
    nativeButton: true,
    render: <button type="button" />,
    className: `soft-dropdown__row${showLeading ? '' : ' soft-dropdown__row--plain'}${isSelected ? ' is-selected' : ''}`,
    label: title,
    closeOnClick: dismissesMenu,
    onClick: onSelect
  }
  const content = (
    <>
      {showLeading ? <span className="soft-dropdown__leading">{icon}</span> : null}
      <span className="soft-dropdown__title">{title}</span>
      {badge ? <span className="soft-dropdown__badge">{badge}</span> : null}
      {shortcut ? <span className="soft-dropdown__shortcut">{shortcut}</span> : null}
      {isSelected ? (
        <span className="soft-dropdown__check" aria-hidden>
          ✓
        </span>
      ) : null}
    </>
  )

  return isSelected === undefined ? (
    <Menu.Item {...row}>{content}</Menu.Item>
  ) : (
    <Menu.CheckboxItem {...row} checked={isSelected}>
      {content}
    </Menu.CheckboxItem>
  )
}

/** The floating panel. It goes inside a Base UI `Menu.Root`, which handles keys and focus. */
export function SoftDropdownPanel({
  children,
  className = '',
  ...position
}: {
  children: ReactNode
  className?: string
} & Pick<ComponentProps<typeof Menu.Positioner>, 'anchor' | 'align' | 'sideOffset'>) {
  return (
    <Menu.Portal>
      <Menu.Positioner
        className="soft-dropdown__positioner titlebar-no-drag"
        collisionPadding={4}
        {...position}
      >
        <Menu.Popup className={`soft-dropdown__panel ${className}`.trim()}>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}

/** Right-click menu at a point in the window. Mount it to open it. */
export function SoftContextMenu({
  x,
  y,
  onClose,
  children
}: {
  x: number
  y: number
  onClose: () => void
  children: ReactNode
}) {
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }), [x, y])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const close = () => onCloseRef.current()
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [])

  return (
    <Menu.Root
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SoftDropdownPanel className="is-context" anchor={anchor} align="start">
        <div>{children}</div>
      </SoftDropdownPanel>
    </Menu.Root>
  )
}

/** Soft control + floating menu (SoftDropdownAnchor). */
export function SoftDropdown({
  label,
  value,
  align = 'trailing',
  children,
  className = '',
  iconOnly = false,
  active = false,
  size = 'md',
  title
}: {
  label?: string
  value?: ReactNode
  align?: 'leading' | 'trailing'
  children: ReactNode
  className?: string
  iconOnly?: boolean
  active?: boolean
  /** `sm` shares one control height with small icon buttons. */
  size?: 'sm' | 'md'
  title?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <Menu.Root open={open} onOpenChange={setOpen} modal={false}>
      <div
        className={`soft-dropdown titlebar-no-drag ${size === 'sm' ? 'soft-dropdown--sm' : ''} ${className}`.trim()}
      >
        <Menu.Trigger
          className={
            iconOnly
              ? `btn-icon ${size === 'sm' ? 'btn-icon--sm' : ''} ${active ? 'is-active' : ''} ${open ? 'is-open' : ''}`
              : `soft-control ${size === 'sm' ? 'soft-control--sm' : ''} ${open ? 'is-open' : ''}`
          }
          title={title}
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
        </Menu.Trigger>
      </div>
      <SoftDropdownPanel align={align === 'trailing' ? 'end' : 'start'} sideOffset={4}>
        <div>{children}</div>
      </SoftDropdownPanel>
    </Menu.Root>
  )
}
