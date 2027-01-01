import { useEffect, useState } from 'react'
import { LibraryPage } from './windows/LibraryPage'
import { SettingsDialog } from './windows/SettingsPage'
import { OnboardingPage } from './windows/OnboardingPage'
import { ToastPage } from './windows/ToastPage'
import { KitchenSinkPage } from './windows/KitchenSinkPage'

function currentRoute(): string {
  const hash = window.location.hash.replace(/^#\/?/, '')
  return hash || 'library'
}

export function App() {
  const [route, setRoute] = useState(currentRoute)
  /** Another workspace has other captures and chats, so the library starts over there. */
  const [workspaceSwitches, setWorkspaceSwitches] = useState(0)

  useEffect(() => {
    const onHash = () => setRoute(currentRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    return window.grabbit.onRouteNavigate((next) => {
      const hash = `#/${next}`
      if (window.location.hash === hash) {
        setRoute(next)
        return
      }
      window.location.hash = hash
    })
  }, [])

  switch (route) {
    case 'onboarding':
      return <OnboardingPage />
    case 'toast':
      return <ToastPage />
    case 'kitchen-sink':
      return <KitchenSinkPage />
    case 'library':
    case 'settings':
    default:
      return (
        <>
          <LibraryPage key={workspaceSwitches} isSettingsOpen={route === 'settings'} />
          {route === 'settings' ? (
            <SettingsDialog
              onWorkspaceSwitched={() => setWorkspaceSwitches((n) => n + 1)}
              onClose={() => {
                window.location.hash = '#/library'
              }}
            />
          ) : null}
        </>
      )
  }
}
