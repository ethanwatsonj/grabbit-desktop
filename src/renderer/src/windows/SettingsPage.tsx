import { useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../../shared/types'
import type { ShortcutAction, ShortcutMap } from '../../../shared/shortcuts'
import {
  SHORTCUT_ACTIONS,
  SHORTCUT_META,
  SYSTEM_SCREENSHOT_ACCELS,
  acceleratorFromKeyboardEvent,
  acceleratorTokens,
  mergeShortcuts,
  normalizeAccelerator
} from '../../../shared/shortcuts'

export function SettingsPage() {
  const [settings, setLocal] = useState<AppSettings | null>(null)
  const [ai, setAi] = useState<{
    geminiConnected: boolean
    appleFMAvailable: boolean
    provider: string
    helper: { available: boolean; screenTrusted: boolean; accessibilityTrusted: boolean }
  } | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [status, setStatus] = useState('')
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [shortcutHint, setShortcutHint] = useState('')
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const refresh = async () => {
    setLocal(await window.grabbit.settingsGet())
    setAi(await window.grabbit.aiStatus())
  }

  useEffect(() => {
    void refresh()
  }, [])

  const saveShortcut = async (action: ShortcutAction, accel: string | null) => {
    const currentSettings = settingsRef.current
    if (!currentSettings) return
    const current = mergeShortcuts(currentSettings.shortcuts)
    const next: ShortcutMap = { ...current, [action]: accel }

    if (accel) {
      const norm = normalizeAccelerator(accel)
      for (const other of SHORTCUT_ACTIONS) {
        if (other === action) continue
        if (next[other] && normalizeAccelerator(next[other]!) === norm) {
          next[other] = null
        }
      }
    }

    const updated = await window.grabbit.settingsSet({ shortcuts: next })
    setLocal(updated)
    setRecording(null)
    setShortcutHint(
      accel && SYSTEM_SCREENSHOT_ACCELS.has(normalizeAccelerator(accel))
        ? 'Replaces the macOS screenshot shortcut while Grabbit is running.'
        : ''
    )
  }

  useEffect(() => {
    if (!recording) return

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()

      if (e.key === 'Escape') {
        setRecording(null)
        setShortcutHint('')
        return
      }

      // Backspace / Delete clears the binding (restores macOS for system chords).
      if (e.key === 'Backspace' || e.key === 'Delete') {
        void saveShortcut(recording, null)
        return
      }

      const accel = acceleratorFromKeyboardEvent(e)
      if (!accel) return

      // Require a modifier so we don't steal bare letter keys.
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        setShortcutHint('Include ⌘, ⌃, or ⌥')
        return
      }

      void saveShortcut(recording, accel)
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recording])

  const resetShortcuts = async () => {
    const updated = await window.grabbit.settingsSet({
      shortcuts: mergeShortcuts(null)
    })
    setLocal(updated)
    setRecording(null)
    setShortcutHint('Restored defaults (replace macOS ⌘⇧3 / ⌘⇧4 / ⌘⇧5).')
  }

  if (!settings || !ai) {
    return (
      <div className="app-surface settings-page">
        <div className="titlebar-drag" style={{ height: 18 }} />
        <p className="muted">Loading…</p>
      </div>
    )
  }

  const shortcuts = mergeShortcuts(settings.shortcuts)
  const replacingSystem = SHORTCUT_ACTIONS.some((action) => {
    const accel = shortcuts[action]
    return accel && SYSTEM_SCREENSHOT_ACCELS.has(normalizeAccelerator(accel))
  })

  return (
    <div className="app-surface settings-page">
      <div className="titlebar-drag" style={{ height: 18 }} />

      {import.meta.env.DEV ? (
        <section className="settings-section">
          <h2 className="section-label">Debug</h2>
          <hr className="divider" />
          <div className="settings-row" style={{ flexWrap: 'wrap' }}>
            <button className="btn" type="button" onClick={() => window.grabbit.kitchenSinkShow()}>
              Kitchen Sink
            </button>
          </div>
        </section>
      ) : null}

      <section className="settings-section">
        <h2 className="section-label">Save Location</h2>
        <hr className="divider" />
        <div className="settings-row">
          <span>Save to</span>
          <span className="path" title={settings.destinationFolder || undefined}>
            {settings.destinationFolder || 'Desktop (default)'}
          </span>
          <button
            className="btn"
            onClick={async () => {
              const next = await window.grabbit.settingsPickFolder()
              setLocal(next)
            }}
          >
            Change…
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-label">Connect AI</h2>
        <hr className="divider" />
        <p className="muted" style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>
          Apple FM: {ai.appleFMAvailable ? 'available via helper' : 'unavailable'} · Gemini:{' '}
          {ai.geminiConnected ? 'connected' : 'not connected'}
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={`btn ${settings.organizeProvider === 'appleFM' ? 'primary' : ''}`}
            onClick={async () => {
              await window.grabbit.aiSetProvider('appleFM')
              await refresh()
            }}
          >
            Apple FM
          </button>
          <button
            className={`btn ${settings.organizeProvider === 'gemini' ? 'primary' : ''}`}
            onClick={async () => {
              await window.grabbit.aiSetProvider('gemini')
              await refresh()
            }}
          >
            Gemini
          </button>
        </div>
        {!ai.geminiConnected ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="field"
              type="password"
              placeholder="Gemini API key"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <button
              className="btn primary"
              onClick={async () => {
                await window.grabbit.aiConnectGemini(apiKey)
                setApiKey('')
                setStatus('Gemini key saved in encrypted local storage.')
                await refresh()
              }}
            >
              Connect
            </button>
          </div>
        ) : (
          <button
            className="btn"
            onClick={async () => {
              await window.grabbit.aiDisconnectGemini()
              setStatus('Disconnected Gemini.')
              await refresh()
            }}
          >
            Disconnect Gemini
          </button>
        )}
        {status && <p className="muted">{status}</p>}
      </section>

      <section className="settings-section">
        <h2 className="section-label">Shortcuts</h2>
        <hr className="divider" />
        <p className="muted" style={{ margin: 0, fontSize: 13, fontWeight: 500, lineHeight: 1.4 }}>
          Click a shortcut to rebind. Backspace clears it (gives the keys back to macOS). Esc cancels.
          {replacingSystem
            ? ' Defaults replace macOS screenshot shortcuts (⌘⇧3 / ⌘⇧4 / ⌘⇧5) while Grabbit is running.'
            : null}
        </p>
        {SHORTCUT_ACTIONS.map((action) => {
          const accel = shortcuts[action]
          const tokens = acceleratorTokens(accel)
          const isRecording = recording === action
          const replaces =
            !!accel && SYSTEM_SCREENSHOT_ACCELS.has(normalizeAccelerator(accel))

          return (
            <div key={action}>
              <div className="settings-row">
                <span>
                  {SHORTCUT_META[action].label}
                  {replaces ? (
                    <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                      replaces macOS
                    </span>
                  ) : null}
                </span>
                <span style={{ flex: 1 }} />
                <button
                  type="button"
                  className={`shortcut-bind${isRecording ? ' is-recording' : ''}${!accel ? ' is-empty' : ''}`}
                  onClick={() => {
                    setShortcutHint('')
                    setRecording(isRecording ? null : action)
                  }}
                  aria-label={`Rebind ${SHORTCUT_META[action].label}`}
                >
                  {isRecording ? (
                    <span className="muted">Press keys…</span>
                  ) : tokens.length ? (
                    <span style={{ display: 'inline-flex', gap: 3 }}>
                      {tokens.map((k) => (
                        <span key={k} className="kbd">
                          {k}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="muted">None</span>
                  )}
                </button>
              </div>
              <hr className="divider" />
            </div>
          )
        })}
        {shortcutHint ? (
          <p className="muted" style={{ margin: 0, fontSize: 13, fontWeight: 500 }}>
            {shortcutHint}
          </p>
        ) : null}
        <div className="settings-row">
          <button className="btn" type="button" onClick={() => void resetShortcuts()}>
            Reset to defaults
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="section-label">Permissions</h2>
        <hr className="divider" />
        <p className="muted" style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>
          Screen: {ai.helper.screenTrusted ? 'granted' : 'needed'} · Accessibility:{' '}
          {ai.helper.accessibilityTrusted ? 'granted' : 'needed'} · Helper:{' '}
          {ai.helper.available ? 'found' : 'using Chromium fallbacks'}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => window.grabbit.permissionsOpenScreen()}>
            Screen Recording…
          </button>
          <button className="btn" onClick={() => window.grabbit.permissionsOpenAccessibility()}>
            Accessibility…
          </button>
        </div>
      </section>
    </div>
  )
}
