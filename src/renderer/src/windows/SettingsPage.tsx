import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import type { AppSettings, OrganizeProvider, OrganizingStyleProvider } from '../../../shared/types'
import { OPENAI_COMPAT_DEFAULTS } from '../../../shared/types'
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
import {
  AppleFMIcon,
  ArrowLeftIcon,
  CheckIcon,
  GeminiIcon,
  OpenAICompatIcon,
  type IconProps
} from '../design/Icons'
import {
  clampSidebarWidth,
  getCachedSidebarWidth,
  setCachedSidebarWidth
} from '../librarySidebar'
import { KitchenSinkPage } from './KitchenSinkPage'

type AiStatus = {
  geminiConnected: boolean
  openAICompatConnected: boolean
  appleFMAvailable: boolean
  provider: string
  helper: { available: boolean; screenTrusted: boolean; accessibilityTrusted: boolean }
}

type SettingsSection = 'general' | 'ai' | 'analytics' | 'shortcuts' | 'permissions' | 'kitchen-sink'

type ConnectionTone = 'ok' | 'off' | 'warn' | 'active-use'

function ConnectionStatus({
  tone,
  label,
  showCheck
}: {
  tone: ConnectionTone
  label: string
  showCheck?: boolean
}) {
  return (
    <span className={`settings-status is-${tone}`}>
      {showCheck ? <CheckIcon size={12} /> : <span className="settings-status__dot" aria-hidden />}
      {label}
    </span>
  )
}

const NAV_ITEMS: { id: SettingsSection; label: string; devOnly?: boolean }[] = [
  { id: 'general', label: 'General' },
  { id: 'ai', label: 'Connections' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'kitchen-sink', label: 'Kitchen Sink', devOnly: true }
]

function exitSettings() {
  window.location.hash = '#/library'
}

function styleProviderLabel(provider: OrganizingStyleProvider): string {
  return provider === 'appleFM' ? 'Apple FM' : 'Gemini'
}

function formatStyleUpdatedAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

export function SettingsPage() {
  const [section, setSection] = useState<SettingsSection>('general')
  const [settings, setLocal] = useState<AppSettings | null>(null)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [openAIKey, setOpenAIKey] = useState('')
  const [status, setStatus] = useState('')
  const [describingStyle, setDescribingStyle] = useState(false)
  const [recording, setRecording] = useState<ShortcutAction | null>(null)
  const [shortcutHint, setShortcutHint] = useState('')
  const [sidebarWidth, setSidebarWidth] = useState(getCachedSidebarWidth)
  const [resizing, setResizing] = useState(false)
  const [resizeHover, setResizeHover] = useState(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const refresh = async () => {
    const next = await window.grabbit.settingsGet()
    setLocal(next)
    const w = Number(next.librarySidebarWidth)
    if (Number.isFinite(w) && w > 0) {
      setSidebarWidth(setCachedSidebarWidth(w))
    }
    setAi((await window.grabbit.aiStatus()) as AiStatus)
  }

  useEffect(() => {
    void refresh()
  }, [])

  const onResizeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = sidebarWidth
    let latest = startWidth
    setResizing(true)
    const move = (ev: PointerEvent) => {
      latest = clampSidebarWidth(startWidth + (ev.clientX - startX))
      setSidebarWidth(latest)
      setCachedSidebarWidth(latest)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setResizing(false)
      void window.grabbit
        .settingsSet({ librarySidebarWidth: Math.round(setCachedSidebarWidth(latest)) })
        .then(setLocal)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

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

      if (e.key === 'Backspace' || e.key === 'Delete') {
        void saveShortcut(recording, null)
        return
      }

      const accel = acceleratorFromKeyboardEvent(e)
      if (!accel) return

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

  const navItems = NAV_ITEMS.filter((item) => !item.devOnly || import.meta.env.DEV)
  const loading = !settings || !ai
  const clampedSidebar = clampSidebarWidth(sidebarWidth)

  return (
    <div className="app-surface settings-shell">
      <div className="library-drag titlebar-drag" />

      <aside className="settings-sidebar" style={{ width: clampedSidebar }}>
        <div className="settings-sidebar__chrome">
          <button
            type="button"
            className="settings-sidebar__back titlebar-no-drag"
            onClick={exitSettings}
          >
            <ArrowLeftIcon size={14} />
            Back to Grabbit
          </button>
        </div>

        <nav className="settings-sidebar__nav" aria-label="Settings">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-nav-item ${section === item.id ? 'is-active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              <span className="settings-nav-item__label">{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <div
        className={`library-resize ${resizing || resizeHover ? 'is-active' : ''}`}
        onPointerDown={onResizeDown}
        onPointerEnter={() => setResizeHover(true)}
        onPointerLeave={() => setResizeHover(false)}
        title="Drag to resize"
      >
        <div className="library-resize__rule" />
      </div>

      <main className="settings-detail">
        {section === 'kitchen-sink' ? (
          <KitchenSinkPage embedded />
        ) : loading ? (
          <div className="settings-detail__scroll">
            <p className="muted">Loading…</p>
          </div>
        ) : (
          <div className="settings-detail__scroll">
            {section === 'general' ? (
              <section className="settings-section">
                <h2 className="section-heading">Save Location</h2>
                <hr className="divider" />
                <div className="settings-row">
                  <span>Save to</span>
                  <span className="path" title={settings.destinationFolder || undefined}>
                    {settings.destinationFolder || 'Desktop (default)'}
                  </span>
                  <button
                    className="btn"
                    type="button"
                    onClick={async () => {
                      const next = await window.grabbit.settingsPickFolder()
                      setLocal(next)
                    }}
                  >
                    Change…
                  </button>
                </div>
              </section>
            ) : null}

            {section === 'ai' ? (
              <ConnectAiSection
                settings={settings}
                ai={ai}
                apiKey={apiKey}
                openAIKey={openAIKey}
                status={status}
                setApiKey={setApiKey}
                setOpenAIKey={setOpenAIKey}
                setLocal={setLocal}
                setStatus={setStatus}
                refresh={refresh}
              />
            ) : null}

            {section === 'analytics' ? (
              <AnalyticsSection
                settings={settings}
                ai={ai}
                describingStyle={describingStyle}
                setLocal={setLocal}
                setDescribingStyle={setDescribingStyle}
              />
            ) : null}

            {section === 'shortcuts' ? (
              <ShortcutsSection
                settings={settings}
                recording={recording}
                shortcutHint={shortcutHint}
                onStartRecording={(action) => {
                  setShortcutHint('')
                  setRecording(action)
                }}
                onStopRecording={() => setRecording(null)}
                onReset={() => void resetShortcuts()}
              />
            ) : null}

            {section === 'permissions' ? (
              <PermissionsSection ai={ai} refresh={refresh} />
            ) : null}
          </div>
        )}
      </main>
    </div>
  )
}

function PermissionsSection({
  ai,
  refresh
}: {
  ai: AiStatus
  refresh: () => Promise<void>
}) {
  const screenOk = ai.helper.screenTrusted
  const axOk = ai.helper.accessibilityTrusted
  const helperOk = ai.helper.available
  const needsAttention = !screenOk || !axOk
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    const id = window.setInterval(() => void refreshRef.current(), 1500)
    return () => window.clearInterval(id)
  }, [])

  return (
    <section className="settings-section">
      <h2 className="section-heading">Permissions</h2>
      <hr className="divider" />
      {needsAttention ? (
        <p className="settings-ai-hint is-warn">
          Some permissions are still needed — capture and shortcuts may not work until they’re granted.
        </p>
      ) : null}

      <div className="settings-ai-providers">
        <div className={`settings-ai-card ${screenOk ? 'is-connected' : 'is-disconnected'}`}>
          <div className="settings-ai-card-head">
            <div className="settings-ai-card-title">
              <span>Screen Recording</span>
              <span className="muted">
                {screenOk
                  ? 'Grabbit can capture screenshots and recordings'
                  : 'Needed for screenshots and recordings'}
              </span>
            </div>
            <ConnectionStatus
              tone={screenOk ? 'ok' : 'warn'}
              label={screenOk ? 'Granted' : 'Needed'}
              showCheck={screenOk}
            />
          </div>
          <div className="settings-ai-card-actions">
            <button
              className={`btn${screenOk ? '' : ' primary'}`}
              type="button"
              onClick={() => window.grabbit.permissionsOpenScreen()}
            >
              {screenOk ? 'Manage…' : 'Open System Settings…'}
            </button>
          </div>
        </div>

        <div className={`settings-ai-card ${axOk ? 'is-connected' : 'is-disconnected'}`}>
          <div className="settings-ai-card-head">
            <div className="settings-ai-card-title">
              <span>Accessibility</span>
              <span className="muted">
                {axOk
                  ? 'Global shortcuts work from any app'
                  : 'Enable Grabbit in System Settings → Accessibility for global shortcuts'}
              </span>
            </div>
            <ConnectionStatus
              tone={axOk ? 'ok' : 'warn'}
              label={axOk ? 'Granted' : 'Needed'}
              showCheck={axOk}
            />
          </div>
          <div className="settings-ai-card-actions">
            <button
              className={`btn${axOk ? '' : ' primary'}`}
              type="button"
              onClick={() => window.grabbit.permissionsOpenAccessibility()}
            >
              {axOk ? 'Manage…' : 'Open System Settings…'}
            </button>
          </div>
        </div>

        <div className={`settings-ai-card ${helperOk ? 'is-connected' : 'is-disconnected'}`}>
          <div className="settings-ai-card-head">
            <div className="settings-ai-card-title">
              <span>Native helper</span>
              <span className="muted">
                {helperOk
                  ? 'On-device capture and Apple FM available'
                  : 'Using Chromium fallbacks — helper not found'}
              </span>
            </div>
            <ConnectionStatus
              tone={helperOk ? 'ok' : 'off'}
              label={helperOk ? 'Found' : 'Unavailable'}
              showCheck={helperOk}
            />
          </div>
        </div>
      </div>

      <p className="settings-ai-hint">
        After granting a permission in System Settings, return here — status updates automatically.
        For Accessibility, enable <strong>Grabbit</strong> (not node or Electron).
      </p>
    </section>
  )
}

function ProviderRow({
  icon: Icon,
  title,
  subtitle,
  status
}: {
  icon: (props: IconProps) => ReactNode
  title: string
  subtitle: string
  status: ReactNode
}) {
  return (
    <div className="settings-ai-card-row">
      <div className="settings-ai-card-identity">
        <span className="settings-ai-card-icon" aria-hidden>
          <Icon size={18} />
        </span>
        <div className="settings-ai-card-title">
          <span>{title}</span>
          <span className="muted">{subtitle}</span>
        </div>
      </div>
      {status}
    </div>
  )
}

function ConnectAiSection({
  settings,
  ai,
  apiKey,
  openAIKey,
  status,
  setApiKey,
  setOpenAIKey,
  setLocal,
  setStatus,
  refresh
}: {
  settings: AppSettings
  ai: AiStatus
  apiKey: string
  openAIKey: string
  status: string
  setApiKey: (value: string) => void
  setOpenAIKey: (value: string) => void
  setLocal: (value: AppSettings) => void
  setStatus: (value: string) => void
  refresh: () => Promise<void>
}) {
  const active = settings.organizeProvider
  const activeReady =
    (active === 'appleFM' && ai.appleFMAvailable) ||
    (active === 'gemini' && ai.geminiConnected) ||
    (active === 'openAICompat' && ai.openAICompatConnected)

  const setProvider = async (id: OrganizeProvider) => {
    await window.grabbit.aiSetProvider(id)
    await refresh()
  }

  const organizeActions = (id: OrganizeProvider, ready: boolean) => (
    <div className="settings-ai-card-actions">
      {active === id ? (
        <ConnectionStatus tone="active-use" label="In use" />
      ) : (
        <button
          className="btn"
          type="button"
          disabled={!ready}
          onClick={() => void setProvider(id)}
        >
          Use for organize
        </button>
      )}
    </div>
  )

  return (
    <section className="settings-section">
      <h2 className="section-heading">Connections</h2>
      <hr className="divider" />
      {!activeReady ? (
        <p className="settings-ai-hint is-warn">
          Active provider isn’t ready — connect it, or switch to one that is.
        </p>
      ) : null}

      <div className="settings-ai-providers">
        <div className="settings-ai-card">
          <ProviderRow
            icon={AppleFMIcon}
            title="Apple FM"
            subtitle="On-device via the Grabbit helper"
            status={
              <ConnectionStatus
                tone={ai.appleFMAvailable ? 'ok' : 'warn'}
                label={ai.appleFMAvailable ? 'Available' : 'Unavailable'}
                showCheck={ai.appleFMAvailable}
              />
            }
          />
          <div className="settings-ai-card-body">{organizeActions('appleFM', ai.appleFMAvailable)}</div>
        </div>

        <div className="settings-ai-card">
          <ProviderRow
            icon={GeminiIcon}
            title="Gemini"
            subtitle={ai.geminiConnected ? 'API key saved on this Mac' : 'Bring your own API key'}
            status={
              <ConnectionStatus
                tone={ai.geminiConnected ? 'ok' : 'off'}
                label={ai.geminiConnected ? 'Connected' : 'Not connected'}
                showCheck={ai.geminiConnected}
              />
            }
          />
          {!ai.geminiConnected ? (
            <div className="settings-ai-card-body">
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">API key</span>
                <div className="settings-ai-key-row">
                  <input
                    className="field"
                    type="password"
                    placeholder="Your provider API key"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  <button
                    className="btn primary"
                    type="button"
                    disabled={!apiKey.trim()}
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
                <span className="settings-ai-field-hint">Stored only on this Mac.</span>
              </label>
            </div>
          ) : (
            <div className="settings-ai-card-body">
              <div className="settings-ai-card-actions">
                {active === 'gemini' ? (
                  <ConnectionStatus tone="active-use" label="In use" />
                ) : (
                  <button
                    className="btn primary"
                    type="button"
                    onClick={() => void setProvider('gemini')}
                  >
                    Use for organize
                  </button>
                )}
                <button
                  className="btn"
                  type="button"
                  onClick={async () => {
                    await window.grabbit.aiDisconnectGemini()
                    setStatus('Disconnected Gemini.')
                    await refresh()
                  }}
                >
                  Disconnect
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="settings-ai-card">
          <ProviderRow
            icon={OpenAICompatIcon}
            title="OpenAI-compatible"
            subtitle={
              ai.openAICompatConnected
                ? settings.openAICompatModel || OPENAI_COMPAT_DEFAULTS.model
                : 'Any OpenAI-compatible URL'
            }
            status={
              <ConnectionStatus
                tone={ai.openAICompatConnected ? 'ok' : 'off'}
                label={ai.openAICompatConnected ? 'Connected' : 'Not connected'}
                showCheck={ai.openAICompatConnected}
              />
            }
          />
          {!ai.openAICompatConnected ? (
            <div className="settings-ai-card-body">
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">Base URL</span>
                <input
                  className="field"
                  type="url"
                  placeholder={OPENAI_COMPAT_DEFAULTS.baseUrl}
                  value={settings.openAICompatBaseUrl}
                  onChange={(e) => setLocal({ ...settings, openAICompatBaseUrl: e.target.value })}
                  onBlur={async () => {
                    const next = await window.grabbit.settingsSet({
                      openAICompatBaseUrl:
                        settings.openAICompatBaseUrl.trim() || OPENAI_COMPAT_DEFAULTS.baseUrl
                    })
                    setLocal(next)
                  }}
                />
              </label>
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">Model</span>
                <input
                  className="field"
                  type="text"
                  placeholder={OPENAI_COMPAT_DEFAULTS.model}
                  value={settings.openAICompatModel}
                  onChange={(e) => setLocal({ ...settings, openAICompatModel: e.target.value })}
                  onBlur={async () => {
                    const next = await window.grabbit.settingsSet({
                      openAICompatModel:
                        settings.openAICompatModel.trim() || OPENAI_COMPAT_DEFAULTS.model
                    })
                    setLocal(next)
                  }}
                />
              </label>
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">API key</span>
                <div className="settings-ai-key-row">
                  <input
                    className="field"
                    type="password"
                    placeholder="Your provider API key"
                    value={openAIKey}
                    onChange={(e) => setOpenAIKey(e.target.value)}
                  />
                  <button
                    className="btn primary"
                    type="button"
                    disabled={!openAIKey.trim()}
                    onClick={async () => {
                      const next = await window.grabbit.settingsSet({
                        openAICompatBaseUrl:
                          settings.openAICompatBaseUrl.trim() || OPENAI_COMPAT_DEFAULTS.baseUrl,
                        openAICompatModel:
                          settings.openAICompatModel.trim() || OPENAI_COMPAT_DEFAULTS.model
                      })
                      setLocal(next)
                      await window.grabbit.aiConnectOpenAICompat(openAIKey)
                      setOpenAIKey('')
                      setStatus('OpenAI-compatible key saved in encrypted local storage.')
                      await refresh()
                    }}
                  >
                    Connect
                  </button>
                </div>
                <span className="settings-ai-field-hint">Stored only on this Mac.</span>
              </label>
            </div>
          ) : (
            <div className="settings-ai-card-body">
              <div className="settings-ai-card-actions">
                {active === 'openAICompat' ? (
                  <ConnectionStatus tone="active-use" label="In use" />
                ) : (
                  <button
                    className="btn primary"
                    type="button"
                    onClick={() => void setProvider('openAICompat')}
                  >
                    Use for organize
                  </button>
                )}
                <button
                  className="btn"
                  type="button"
                  onClick={async () => {
                    await window.grabbit.aiDisconnectOpenAICompat()
                    setStatus('Disconnected OpenAI-compatible provider.')
                    await refresh()
                  }}
                >
                  Disconnect
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="settings-ai-hint">
        Keys stay on this Mac (encrypted). OpenAI-compatible works with OpenRouter, Groq, Together,
        Fireworks, Ollama, LM Studio, and other vision endpoints that speak the Chat Completions API.
      </p>

      {status ? <p className="muted">{status}</p> : null}
    </section>
  )
}

function AnalyticsSection({
  settings,
  ai,
  describingStyle,
  setLocal,
  setDescribingStyle
}: {
  settings: AppSettings
  ai: AiStatus
  describingStyle: boolean
  setLocal: (value: AppSettings) => void
  setDescribingStyle: (value: boolean) => void
}) {
  const [status, setStatus] = useState('')

  return (
    <section className="settings-section">
      <h2 className="section-heading">Your organize style</h2>
      <hr className="divider" />
      <p className="muted" style={{ margin: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.45 }}>
        {settings.organizingStyle?.trim() ? settings.organizingStyle : 'Not analyzed yet.'}
      </p>
      {settings.organizingStyleUpdatedAt ? (
        <p className="muted" style={{ margin: 0, fontSize: 12, fontWeight: 500 }}>
          Updated {formatStyleUpdatedAt(settings.organizingStyleUpdatedAt)}
          {settings.organizingStyleProvider
            ? ` · ${styleProviderLabel(settings.organizingStyleProvider)}`
            : ''}
        </p>
      ) : null}
      <button
        className="btn"
        type="button"
        disabled={describingStyle || !(ai.geminiConnected || ai.appleFMAvailable)}
        onClick={async () => {
          setDescribingStyle(true)
          setStatus('')
          try {
            const result = (await window.grabbit.organizeDescribeStyle()) as
              | {
                  ok: true
                  settings: AppSettings
                }
              | { ok: false; error: string }
            if (result.ok) {
              setLocal(result.settings)
              setStatus('Organize style updated.')
            } else {
              setStatus(result.error)
            }
          } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not describe organize style.')
          } finally {
            setDescribingStyle(false)
          }
        }}
      >
        {describingStyle ? 'Describing…' : settings.organizingStyle ? 'Refresh' : 'Describe…'}
      </button>

      {status ? <p className="muted">{status}</p> : null}
    </section>
  )
}

function ShortcutsSection({
  settings,
  recording,
  shortcutHint,
  onStartRecording,
  onStopRecording,
  onReset
}: {
  settings: AppSettings
  recording: ShortcutAction | null
  shortcutHint: string
  onStartRecording: (action: ShortcutAction) => void
  onStopRecording: () => void
  onReset: () => void
}) {
  const shortcuts = mergeShortcuts(settings.shortcuts)
  const replacingSystem = SHORTCUT_ACTIONS.some((action) => {
    const accel = shortcuts[action]
    return accel && SYSTEM_SCREENSHOT_ACCELS.has(normalizeAccelerator(accel))
  })

  return (
    <section className="settings-section">
      <h2 className="section-heading">Shortcuts</h2>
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
        const replaces = !!accel && SYSTEM_SCREENSHOT_ACCELS.has(normalizeAccelerator(accel))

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
                  if (isRecording) onStopRecording()
                  else onStartRecording(action)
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
        <button className="btn" type="button" onClick={onReset}>
          Reset to defaults
        </button>
      </div>
    </section>
  )
}
