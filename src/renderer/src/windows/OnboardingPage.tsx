import { useEffect, useState } from 'react'

type Step = 'accessibility' | 'folder' | 'done'

export function OnboardingPage() {
  const [step, setStep] = useState<Step>('accessibility')
  const [axOk, setAxOk] = useState(false)
  const [folder, setFolder] = useState<string | null>(null)

  const refreshPerms = async () => {
    setAxOk(Boolean(await window.grabbit.permissionsAccessibility()))
    const settings = await window.grabbit.settingsGet()
    setFolder(settings.destinationFolder)
  }

  useEffect(() => {
    void refreshPerms()
    const id = setInterval(() => void refreshPerms(), 1500)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="app-surface onboarding-page">
      <div className="titlebar-drag" style={{ height: 16 }} />
      <h1>Welcome to Grabbit</h1>
      <p className="muted" style={{ margin: 0, font: 'var(--body-base)' }}>
        One permission for the global shortcut, and the folder Grabbit organizes.
      </p>

      {step === 'accessibility' && (
        <section className="onboarding-step">
          <h2 className="section-label">1. Accessibility</h2>
          <hr className="divider" />
          <p className="muted" style={{ margin: 0 }}>
            Enable <strong>Grabbit</strong> in System Settings → Accessibility for global
            keyboard shortcuts from any app (not node or Electron).
          </p>
          <p style={{ margin: 0, font: 'var(--label-base)' }}>{axOk ? 'Granted' : 'Not granted yet'}</p>
          <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
            <button className="btn" onClick={() => window.grabbit.permissionsOpenAccessibility()}>
              Open System Settings
            </button>
            <button className="btn primary" onClick={() => setStep('folder')}>
              {axOk ? 'Continue' : 'Continue anyway'}
            </button>
          </div>
        </section>
      )}

      {step === 'folder' && (
        <section className="onboarding-step">
          <h2 className="section-label">2. Your folder</h2>
          <hr className="divider" />
          <p className="muted" style={{ margin: 0 }}>
            The folder Grabbit organizes. You can change it later in Settings, which also shows how to
            have macOS save screenshots there.
          </p>
          <p style={{ margin: 0, font: 'var(--label-base)' }}>{folder || 'Desktop (default until you choose)'}</p>
          <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
            <button
              className="btn"
              onClick={async () => {
                const next = await window.grabbit.settingsPickFolder()
                setFolder(next.destinationFolder)
              }}
            >
              Choose folder…
            </button>
            <button className="btn" onClick={() => setStep('accessibility')}>
              Back
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                await window.grabbit.onboardingComplete()
                setStep('done')
              }}
            >
              Finish
            </button>
          </div>
        </section>
      )}

      {step === 'done' && (
        <p style={{ font: 'var(--body-base)', margin: 0 }}>You are set. Look for the rabbit in the menu bar.</p>
      )}
    </div>
  )
}
