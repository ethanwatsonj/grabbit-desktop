import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** Matches `--sidebar-reveal-duration` so unmount waits for the close motion. */
const SIDEBAR_REVEAL_MS = 240

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Cursor-style sidebar pulldown: the row grows open, content slides down,
 * then fades in. Collapse reverses that motion before unmounting.
 */
export function SidebarReveal({
  open,
  children
}: {
  open: boolean
  children: ReactNode
}) {
  const reducedRef = useRef(prefersReducedMotion())
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(open)
  const unmountTimer = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (open) setMounted(true)
  }, [open])

  useEffect(() => {
    const clearUnmount = () => {
      if (unmountTimer.current != null) {
        window.clearTimeout(unmountTimer.current)
        unmountTimer.current = null
      }
    }

    if (open) {
      clearUnmount()
      if (reducedRef.current) {
        setVisible(true)
        return
      }
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true))
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }

    setVisible(false)
    if (reducedRef.current) {
      setMounted(false)
      return
    }
    unmountTimer.current = window.setTimeout(() => {
      setMounted(false)
      unmountTimer.current = null
    }, SIDEBAR_REVEAL_MS)
    return clearUnmount
  }, [open])

  if (!mounted) return null

  return (
    <div
      className={`library-group__reveal${visible ? ' is-open' : ''}`}
      aria-hidden={!open}
    >
      <div className="library-group__reveal-inner">{children}</div>
    </div>
  )
}
