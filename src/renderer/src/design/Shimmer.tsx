import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * Cursor-style generating sheen — matches CursorStyleShimmerText.swift:
 * sweeping gradient clipped directly to glyph ink via background-clip: text
 * (cycle 1.7s, center = phase * 1.6 - 0.3).
 */
export function ShimmerText({
  active,
  children,
  className = '',
  style,
  baseColor = 'var(--color-subtle-foreground)',
  highlightColor = 'var(--color-muted-foreground)'
}: {
  active: boolean
  children: ReactNode
  className?: string
  style?: CSSProperties
  baseColor?: string
  highlightColor?: string
}) {
  const [phase, setPhase] = useState(0)

  useEffect(() => {
    if (!active) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = ((now - start) / 1000) % 1.7
      setPhase(t / 1.7)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active])

  if (!active) {
    return (
      <span className={`shimmer-text ${className}`.trim()} style={{ color: highlightColor, ...style }}>
        {children}
      </span>
    )
  }

  // Swift: center = phase * 1.6 - 0.3; band ±0.45
  const center = phase * 1.6 - 0.3
  const start = center - 0.45
  const end = center + 0.45
  const mid = (start + end) / 2
  const edge = `color-mix(in srgb, ${highlightColor} 35%, ${baseColor})`
  const gradient = `linear-gradient(90deg,
    ${baseColor} 0%,
    ${baseColor} ${pct(start)},
    ${edge} ${pct(lerp(start, mid, 0.35))},
    ${highlightColor} ${pct(mid)},
    ${edge} ${pct(lerp(mid, end, 0.65))},
    ${baseColor} ${pct(end)},
    ${baseColor} 100%)`

  return (
    <span
      className={`shimmer-text is-active ${className}`.trim()}
      style={{
        display: 'inline-block',
        maxWidth: '100%',
        ...style,
        backgroundImage: gradient,
        backgroundRepeat: 'no-repeat',
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
        color: 'transparent',
        WebkitTextFillColor: 'transparent'
      }}
      aria-label={typeof children === 'string' ? `${children}, tidying` : undefined}
    >
      {children}
    </span>
  )
}

function pct(v: number): string {
  return `${Math.max(0, Math.min(1, v)) * 100}%`
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
