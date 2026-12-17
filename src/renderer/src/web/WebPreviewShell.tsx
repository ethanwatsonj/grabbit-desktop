import { useEffect, useState, type CSSProperties } from 'react'
import type { RendererRoute } from '../../../shared/types'
import { App } from '../App'
import { onMockNotice, resetMockGrabbit } from './mockGrabbit'

type ThemeMode = 'system' | 'light' | 'dark'

interface RouteSpec {
  id: RendererRoute
  label: string
  width?: number
  height?: number
  background: string
  backdrop?: boolean
}

const ROUTES: RouteSpec[] = [
  { id: 'library', label: 'Library', background: 'var(--bg)' },
  { id: 'settings', label: 'Settings', background: 'var(--bg)' },
  { id: 'annotate', label: 'Annotate', background: '#0b0b0c' },
  { id: 'video-annotate', label: 'Video Annotate', background: '#0b0b0c' },
  { id: 'onboarding', label: 'Onboarding', width: 480, height: 560, background: '#121214', backdrop: true },
  { id: 'capture-bar', label: 'Capture Bar', width: 533, height: 168, background: 'transparent', backdrop: true },
  { id: 'toast', label: 'Toast', width: 280, height: 160, background: 'transparent', backdrop: true },
  { id: 'window-pick', label: 'Window Picker', width: 640, height: 480, background: 'transparent', backdrop: true },
  { id: 'region', label: 'Region Overlay', background: 'transparent', backdrop: true },
  { id: 'kitchen-sink', label: 'Kitchen Sink', background: 'var(--bg)' }
]

function readRoute(): RendererRoute {
  const hash = window.location.hash.replace(/^#\/?/, '') || 'library'
  return ROUTES.some((r) => r.id === hash) ? (hash as RendererRoute) : 'library'
}

export function WebPreviewShell() {
  const [route, setRoute] = useState<RendererRoute>(readRoute)
  const [collapsed, setCollapsed] = useState(false)
  const [framed, setFramed] = useState(true)
  const [theme, setTheme] = useState<ThemeMode>('system')
  const [notice, setNotice] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)

  useEffect(() => {
    const sync = () => setRoute(readRoute())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
  }, [theme])

  useEffect(() => {
    let timer: number | undefined
    return onMockNotice((msg) => {
      setNotice(msg)
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => setNotice(null), 2600)
    })
  }, [])

  const spec = ROUTES.find((r) => r.id === route) ?? ROUTES[0]
  const isFrameable = Boolean(spec.width && spec.height)
  const useFrame = isFrameable && framed

  const stageStyle: CSSProperties = {
    background: spec.backdrop ? undefined : spec.background
  }

  const frameStyle: CSSProperties = useFrame
    ? {
        width: spec.width,
        height: spec.height,
        background: spec.background
      }
    : {
        width: '100%',
        height: '100%',
        background: spec.background
      }

  const selectRoute = (next: RendererRoute) => {
    setRoute(next)
    const hash = `#/${next}`
    if (window.location.hash !== hash) {
      window.location.hash = hash
    }
  }

  const handleReset = () => {
    resetMockGrabbit()
    setResetKey((k) => k + 1)
  }

  return (
    <div
      className={`web-preview-stage${spec.backdrop ? ' has-backdrop' : ''}${useFrame ? ' is-framed' : ''}`}
      style={stageStyle}
    >
      <div
        className={`web-preview-frame${useFrame ? ' is-window' : ''}${spec.background === 'transparent' ? ' is-transparent' : ''}`}
        style={frameStyle}
      >
        <App key={resetKey} />
      </div>

      <div className="web-preview-dock" role="region" aria-label="Browser preview controls">
        {notice ? <div className="web-preview-notice">{notice}</div> : null}
        {collapsed ? (
          <button
            type="button"
            className="web-preview-chip"
            onClick={() => setCollapsed(false)}
            title="Expand preview controls"
          >
            Preview · {spec.label}
          </button>
        ) : (
          <div className="web-preview-bar">
            <label className="web-preview-field">
              <span className="web-preview-sr">Route</span>
              <select
                className="web-preview-select"
                value={route}
                onChange={(e) => selectRoute(e.target.value as RendererRoute)}
              >
                {ROUTES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="web-preview-seg" role="group" aria-label="Theme">
              {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={theme === mode ? 'is-active' : ''}
                  onClick={() => setTheme(mode)}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>

            {isFrameable ? (
              <button
                type="button"
                className="web-preview-btn"
                onClick={() => setFramed((v) => !v)}
                title="Toggle Electron window size vs full viewport"
              >
                {framed ? `${spec.width}×${spec.height}` : 'Full'}
              </button>
            ) : null}

            <button
              type="button"
              className="web-preview-btn"
              onClick={handleReset}
              title="Reset mock library data"
            >
              Reset
            </button>

            <button
              type="button"
              className="web-preview-btn web-preview-collapse"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse preview controls"
              title="Collapse"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
