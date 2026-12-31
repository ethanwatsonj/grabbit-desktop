import { useEffect, useState } from 'react'
import type { ToastPayload } from '../../../shared/types'

export function ToastPage() {
  const [payload, setPayload] = useState<ToastPayload | null>(null)

  useEffect(() => {
    ;(async () => {
      const p = (await window.grabbit.getRoutePayload()) as ToastPayload | null
      setPayload(p)
      const t = setTimeout(() => window.grabbit.toastDismiss(), 6000)
      return () => clearTimeout(t)
    })()
  }, [])

  if (!payload) return null

  return (
    <div
      className="panel"
      style={{
        margin: 'var(--space-sm)',
        width: 'calc(100% - 16px)',
        height: 'calc(100% - 16px)',
        padding: 'var(--space-md)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 'var(--space-sm)',
        background: 'var(--panel-surface)',
        boxShadow: 'var(--elevation-panel)'
      }}
    >
      <div style={{ fontSize: 'var(--type-body)', fontWeight: 500 }}>{payload.message}</div>
      {payload.actionTitle ? (
        <button type="button" className="btn compact" onClick={() => window.grabbit.toastDismiss()}>
          {payload.actionTitle}
        </button>
      ) : null}
    </div>
  )
}
