import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import type {
  AiStatus,
  AppSettings,
  OrganizeProvider,
  OrganizingStyleProvider,
  Workspace
} from '../../../shared/types'
import { OPENAI_COMPAT_DEFAULTS } from '../../../shared/types'
import { clearLibraryView } from '../../../shared/libraryView'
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
  AppleLogo,
  ArrowLeftIcon,
  CheckIcon,
  Cross2Icon,
  FolderIcon,
  GeminiLogo,
  OpenAILogo,
  type IconProps
} from '../design/Icons'
import {
  clampSidebarWidth,
  getCachedSidebarWidth,
  setCachedSidebarWidth
} from '../librarySidebar'
import { KitchenSinkPage } from './KitchenSinkPage'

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
    setAi(await window.grabbit.aiStatus())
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
    const next: ShortcutMap = { ...mergeShortcuts(currentSettings.shortcuts), [action]: accel }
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
    setShortcutHint('Restored defaults.')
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
              <>
                <WorkspacesSection refresh={refresh} />
                <ScreenshotsSection folder={settings.destinationFolder} />
              </>
            ) : null}

            {section === 'ai' ? (
              <ConnectAiSection
                settings={settings}
                ai={ai}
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

function WorkspacesSection({ refresh }: { refresh: () => Promise<void> }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const load = () => void window.grabbit.workspacesList().then(setWorkspaces)
    load()
    // Folders can go missing or come back while Settings is open.
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])

  const run = async (action: () => Promise<Workspace[]>) => {
    if (busy) return
    setBusy(true)
    try {
      setWorkspaces(await action())
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const missing = workspaces.find((w) => w.active && !w.available)

  return (
    <section className="settings-section">
      <h2 className="section-heading">Workspaces</h2>
      <p className="settings-ai-hint">
        Grabbit works in one folder at a time. Each folder keeps its own chats and Tidy
        suggestions.
      </p>
      {missing ? (
        <p className="settings-ai-hint is-warn">
          Grabbit can’t find {missing.name}, so it’s using your Desktop until the folder is back.
        </p>
      ) : null}

      <div className="settings-provider-list">
        {workspaces.map((w) => (
          <div key={w.path} className="settings-provider" role="group" aria-label={w.name}>
            <FolderIcon size={20} />
            <div className="settings-provider__text">
              <span className="settings-provider__name">{w.name}</span>
              <span className="settings-provider__detail" title={w.path}>
                {w.displayPath}
              </span>
            </div>
            <div className="settings-provider__actions">
              {!w.available ? (
                <span className="settings-provider__state is-warn">Not found</span>
              ) : w.active ? (
                <span className="settings-provider__state">In use</span>
              ) : null}
              {!w.active ? (
                <button
                  className="btn ghost"
                  type="button"
                  title="Remove from this list. Your files stay where they are."
                  aria-label={`Remove ${w.name}`}
                  disabled={busy}
                  onClick={() => void run(() => window.grabbit.workspacesRemove(w.path))}
                >
                  Remove
                </button>
              ) : null}
              {!w.active && w.available ? (
                <button
                  className="btn"
                  type="button"
                  aria-label={`Switch to ${w.name}`}
                  disabled={busy}
                  onClick={() =>
                    void run(() => {
                      clearLibraryView()
                      return window.grabbit.workspacesSwitch(w.path)
                    })
                  }
                >
                  Switch
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <div className="settings-row">
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() => void run(() => window.grabbit.workspacesConnect())}
        >
          Connect folder…
        </button>
      </div>
    </section>
  )
}

/** Grabbit takes no screenshots itself: macOS does, and can save them into the folder in use. */
function ScreenshotsSection({ folder }: { folder: string | null }) {
  const [failed, setFailed] = useState(false)
  const name = folder?.split('/').filter(Boolean).pop()

  return (
    <section className="settings-section">
      <h2 className="section-heading">Screenshots and recordings</h2>
      <p className="settings-ai-hint">
        Take them with your Mac, and have macOS save them to your Grabbit folder.
      </p>
      <ol className="settings-steps">
        <li>
          Press <span className="kbd">⌘</span> <span className="kbd">⇧</span>{' '}
          <span className="kbd">5</span>, then click Options.
        </li>
        <li>Under Save to, choose Other Location…</li>
        <li>{name ? <>Pick your <strong>{name}</strong> folder.</> : 'Pick your Grabbit folder.'}</li>
      </ol>
      <p className="settings-ai-hint">
        macOS remembers this for every screenshot and recording. If you switch workspaces, change it
        there too.
      </p>
      {failed ? (
        <p className="settings-ai-hint is-warn">Couldn’t open it. Press ⌘⇧5 instead.</p>
      ) : null}
      <div className="settings-row">
        <button
          className="btn"
          type="button"
          onClick={() => void window.grabbit.systemScreenshotOpen().then((ok) => setFailed(!ok))}
        >
          Open macOS screenshot bar
        </button>
        {folder ? (
          <button
            className="btn ghost"
            type="button"
            onClick={() => void window.grabbit.historyRevealPath(folder)}
          >
            Show folder in Finder
          </button>
        ) : null}
      </div>
    </section>
  )
}

function PermissionsSection({
  ai,
  refresh
}: {
  ai: AiStatus
  refresh: () => Promise<void>
}) {
  const axOk = ai.helper.accessibilityTrusted
  const helperOk = ai.helper.available
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    const id = window.setInterval(() => void refreshRef.current(), 1500)
    return () => window.clearInterval(id)
  }, [])

  return (
    <section className="settings-section">
      <h2 className="section-heading">Permissions</h2>
      {!axOk ? (
        <p className="settings-ai-hint is-warn">
          Accessibility is still needed. Global shortcuts may not work until it’s granted.
        </p>
      ) : null}

      <div className="settings-ai-providers">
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
                  ? 'Trimming, text recognition and Apple FM available'
                  : 'Trimming, text recognition and Apple FM need it'}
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

type KeyProvider = Exclude<OrganizeProvider, 'appleFM'>

const KEY_PROVIDER_NAMES: Record<KeyProvider, string> = {
  gemini: 'Gemini',
  openAICompat: 'OpenAI-compatible'
}

/** Dots alone until the main process has the key in memory. */
function maskedKey(hint: string | null | undefined): string {
  return `••••••••${hint ?? ''}`
}

function ProviderRow({
  logo: Logo,
  name,
  detail,
  children
}: {
  logo: (props: IconProps) => ReactNode
  name: string
  detail: string
  children: ReactNode
}) {
  return (
    <div className="settings-provider" role="group" aria-label={name}>
      <Logo size={28} />
      <div className="settings-provider__text">
        <span className="settings-provider__name">{name}</span>
        <span className="settings-provider__detail">{detail}</span>
      </div>
      <div className="settings-provider__actions">{children}</div>
    </div>
  )
}

function ConnectDialog({
  provider,
  settings,
  onClose,
  onConnected
}: {
  provider: KeyProvider
  settings: AppSettings
  onClose: () => void
  onConnected: () => Promise<void>
}) {
  const [baseUrl, setBaseUrl] = useState(settings.openAICompatBaseUrl)
  const [model, setModel] = useState(settings.openAICompatModel)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const name = KEY_PROVIDER_NAMES[provider]

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!key.trim() || saving) return
    setSaving(true)
    setError('')
    try {
      let connected: boolean
      if (provider === 'gemini') {
        connected = (await window.grabbit.aiConnectGemini(key)).geminiConnected
      } else {
        await window.grabbit.settingsSet({
          openAICompatBaseUrl: baseUrl.trim() || OPENAI_COMPAT_DEFAULTS.baseUrl,
          openAICompatModel: model.trim() || OPENAI_COMPAT_DEFAULTS.model
        })
        connected = (await window.grabbit.aiConnectOpenAICompat(key)).openAICompatConnected
      }
      if (!connected) throw new Error('Key was not saved')
      await onConnected()
    } catch {
      setError('Couldn’t save the key. Try again.')
      setSaving(false)
    }
  }

  return createPortal(
    <div className="modal-backdrop titlebar-no-drag" onMouseDown={onClose} role="presentation">
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-provider-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="modal-close"
          title="Close"
          aria-label="Close"
          onClick={onClose}
        >
          <Cross2Icon />
        </button>
        <h3 id="connect-provider-title">Connect {name}</h3>
        <form className="settings-connect-form" onSubmit={(e) => void submit(e)}>
          {provider === 'openAICompat' ? (
            <>
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">Base URL</span>
                <input
                  className="field"
                  type="url"
                  autoFocus
                  placeholder={OPENAI_COMPAT_DEFAULTS.baseUrl}
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
                <span className="settings-ai-field-hint">
                  Works with OpenRouter, Groq, Together, Fireworks, Ollama, LM Studio and other
                  Chat Completions endpoints with vision.
                </span>
              </label>
              <label className="settings-ai-field">
                <span className="settings-ai-field-label">Model</span>
                <input
                  className="field"
                  type="text"
                  placeholder={OPENAI_COMPAT_DEFAULTS.model}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              </label>
            </>
          ) : null}
          <label className="settings-ai-field">
            <span className="settings-ai-field-label">API key</span>
            <input
              className="field"
              type="password"
              autoComplete="off"
              autoFocus={provider === 'gemini'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <span className="settings-ai-field-hint">
              {provider === 'gemini'
                ? 'Create a key in Google AI Studio.'
                : 'Use the key from your provider’s dashboard.'}
            </span>
          </label>
          {error ? (
            <p className="modal-error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn solid" type="submit" disabled={!key.trim() || saving}>
            {saving ? 'Connecting…' : 'Connect'}
          </button>
          <p className="settings-connect-form__note">Your key is encrypted and stored on this Mac.</p>
        </form>
      </div>
    </div>,
    document.body
  )
}

function ConnectAiSection({
  settings,
  ai,
  refresh
}: {
  settings: AppSettings
  ai: AiStatus
  refresh: () => Promise<void>
}) {
  const [connecting, setConnecting] = useState<KeyProvider | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const active = settings.organizeProvider
  const ready: Record<OrganizeProvider, boolean> = {
    appleFM: ai.appleFMAvailable,
    gemini: ai.geminiConnected,
    openAICompat: ai.openAICompatConnected
  }

  const closeDialog = () => {
    setConnecting(null)
    openerRef.current?.focus()
  }

  const setProvider = async (id: OrganizeProvider) => {
    await window.grabbit.aiSetProvider(id)
    await refresh()
  }

  const disconnect = async (id: KeyProvider) => {
    if (id === 'gemini') await window.grabbit.aiDisconnectGemini()
    else await window.grabbit.aiDisconnectOpenAICompat()
    await refresh()
  }

  const usage = (id: OrganizeProvider) => {
    if (active === id) {
      return ready[id] ? (
        <span className="settings-provider__state">In use</span>
      ) : (
        <span className="settings-provider__state is-warn">Not ready</span>
      )
    }
    if (!ready[id]) return null
    return (
      <button className="btn ghost" type="button" onClick={() => void setProvider(id)}>
        Use for organize
      </button>
    )
  }

  const keyActions = (id: KeyProvider) => (
    <>
      {usage(id)}
      <button
        className="btn"
        type="button"
        aria-label={`${ready[id] ? 'Disconnect' : 'Connect'} ${KEY_PROVIDER_NAMES[id]}`}
        onClick={(e) => {
          if (ready[id]) {
            void disconnect(id)
            return
          }
          openerRef.current = e.currentTarget
          setConnecting(id)
        }}
      >
        {ready[id] ? 'Disconnect' : 'Connect'}
      </button>
    </>
  )

  return (
    <section className="settings-section">
      <h2 className="section-heading">Connections</h2>
      {!ready[active] ? (
        <p className="settings-ai-hint is-warn">
          Active provider isn’t ready — connect it, or switch to one that is.
        </p>
      ) : null}

      <div className="settings-provider-list">
        <ProviderRow
          logo={AppleLogo}
          name="Apple FM"
          detail={ai.appleFMAvailable ? 'On-device' : 'Unavailable on this Mac'}
        >
          {usage('appleFM')}
        </ProviderRow>
        <ProviderRow
          logo={GeminiLogo}
          name={KEY_PROVIDER_NAMES.gemini}
          detail={ai.geminiConnected ? maskedKey(ai.geminiKeyHint) : 'No API key'}
        >
          {keyActions('gemini')}
        </ProviderRow>
        <ProviderRow
          logo={OpenAILogo}
          name={KEY_PROVIDER_NAMES.openAICompat}
          detail={
            ai.openAICompatConnected
              ? `${maskedKey(ai.openAICompatKeyHint)} · ${settings.openAICompatModel || OPENAI_COMPAT_DEFAULTS.model}`
              : 'No API key'
          }
        >
          {keyActions('openAICompat')}
        </ProviderRow>
      </div>

      {connecting ? (
        <ConnectDialog
          provider={connecting}
          settings={settings}
          onClose={closeDialog}
          onConnected={async () => {
            await refresh()
            closeDialog()
          }}
        />
      ) : null}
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
      <p className="muted" style={{ margin: 0, fontSize: 'var(--type-body)', fontWeight: 500, lineHeight: 1.45 }}>
        {settings.organizingStyle?.trim() ? settings.organizingStyle : 'Not analyzed yet.'}
      </p>
      {settings.organizingStyleUpdatedAt ? (
        <p className="muted" style={{ margin: 0, fontSize: 'var(--type-small)', fontWeight: 500 }}>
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
  return (
    <section className="settings-section">
      <h2 className="section-heading">Shortcuts</h2>
      <p className="muted" style={{ margin: 0, fontSize: 'var(--type-caption)', fontWeight: 500, lineHeight: 1.4 }}>
        Click a shortcut to rebind. Backspace clears it (gives the keys back to macOS). Esc cancels.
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
                  <span className="muted" style={{ marginLeft: 'var(--space-sm)', fontSize: 'var(--type-small)' }}>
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
                  <span style={{ display: 'inline-flex', gap: 'var(--space-xs)' }}>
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
        <p className="muted" style={{ margin: 0, fontSize: 'var(--type-caption)', fontWeight: 500 }}>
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
