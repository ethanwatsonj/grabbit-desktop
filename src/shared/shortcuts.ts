/** Actions that can be bound to a global Electron accelerator. */
export const SHORTCUT_ACTIONS = [
  'grabScreen',
  'grabRegion',
  'captureBar',
  'showLibrary'
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]

export type ShortcutMap = Record<ShortcutAction, string | null>

/** Defaults mirror macOS screenshot chords so Grabbit can replace them. */
export const DEFAULT_SHORTCUTS: ShortcutMap = {
  grabScreen: 'Command+Shift+3',
  grabRegion: 'Command+Shift+4',
  captureBar: 'Command+Shift+5',
  showLibrary: 'Command+7'
}

export const SHORTCUT_META: Record<
  ShortcutAction,
  { label: string; replacesSystem?: boolean }
> = {
  grabScreen: { label: 'Grab Screen', replacesSystem: true },
  grabRegion: { label: 'Grab Region', replacesSystem: true },
  captureBar: { label: 'Capture Bar', replacesSystem: true },
  showLibrary: { label: 'Show All' }
}

/** macOS screenshot chords — registering these steals the system shortcuts. */
export const SYSTEM_SCREENSHOT_ACCELS = new Set([
  'Command+Shift+3',
  'Command+Shift+4',
  'Command+Shift+5'
])

export function mergeShortcuts(partial?: Partial<ShortcutMap> | null): ShortcutMap {
  return {
    ...DEFAULT_SHORTCUTS,
    ...(partial ?? {})
  }
}

/** Display tokens for a badge row, e.g. Command+Shift+3 → ['⌘','⇧','3']. */
export function acceleratorTokens(accel: string | null | undefined): string[] {
  if (!accel) return []
  const map: Record<string, string> = {
    Command: '⌘',
    Cmd: '⌘',
    Super: '⌘',
    Control: '⌃',
    Ctrl: '⌃',
    Alt: '⌥',
    Option: '⌥',
    Shift: '⇧',
    Plus: '+',
    Return: '↩',
    Enter: '↩',
    Escape: '⎋',
    Esc: '⎋',
    Space: '␣',
    Tab: '⇥',
    Backspace: '⌫',
    Delete: '⌦',
    Up: '↑',
    Down: '↓',
    Left: '←',
    Right: '→'
  }
  return accel.split('+').map((part) => map[part] ?? part)
}

/** Normalize Electron accelerator string for comparisons. */
export function normalizeAccelerator(accel: string): string {
  const order = ['Command', 'Control', 'Alt', 'Shift'] as const
  const parts = accel.split('+').filter(Boolean)
  const mods = order.filter((m) =>
    parts.some((p) => p.toLowerCase() === m.toLowerCase() || (m === 'Command' && p === 'Cmd'))
  )
  const key = parts.find(
    (p) =>
      !['Command', 'Cmd', 'Super', 'Control', 'Ctrl', 'Alt', 'Option', 'Shift'].includes(p)
  )
  return key ? [...mods, key].join('+') : mods.join('+')
}

/**
 * Build an Electron accelerator from a keyboard event.
 * Returns null while only modifiers are held, or for Escape (cancel).
 */
export function acceleratorFromKeyboardEvent(e: {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  if (e.key === 'Escape') return null

  const parts: string[] = []
  if (e.metaKey) parts.push('Command')
  if (e.ctrlKey) parts.push('Control')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')

  let key: string | null = null
  if (e.code.startsWith('Digit')) key = e.code.slice(5)
  else if (e.code.startsWith('Key')) key = e.code.slice(3)
  else {
    const special: Record<string, string> = {
      Comma: ',',
      Period: '.',
      Slash: '/',
      Backslash: '\\',
      BracketLeft: '[',
      BracketRight: ']',
      Semicolon: ';',
      Quote: "'",
      Minus: '-',
      Equal: '=',
      Backquote: '`',
      Space: 'Space',
      Enter: 'Return',
      Tab: 'Tab',
      Backspace: 'Backspace',
      Delete: 'Delete',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right'
    }
    key = special[e.code] ?? (e.key.length === 1 ? e.key.toUpperCase() : null)
  }

  if (!key) return null
  // Global shortcuts need a real key; modifiers alone aren't a binding.
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return null
  parts.push(key)
  return parts.join('+')
}
