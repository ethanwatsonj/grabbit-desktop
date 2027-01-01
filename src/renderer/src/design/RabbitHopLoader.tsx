import { useMemo } from 'react'
import hop0 from '../../assets/rabbit/RabbitHop0.png'
import hop1 from '../../assets/rabbit/RabbitHop1.png'
import hop2 from '../../assets/rabbit/RabbitHop2.png'
import hop3 from '../../assets/rabbit/RabbitHop3.png'
import hop4 from '../../assets/rabbit/RabbitHop4.png'
import menuBar from '../../assets/rabbit/MenuBarIcon.png'
import trayRabbit from '../../../../resources/trayTemplate.png'

const FRAME_SRCS = [hop4, hop3, hop2, hop1, hop0] as const
const FRAME_WEIGHTS = [1.2, 1.0, 1.4, 1.0, 1.2] as const
const TICK_MS = 100
const CYCLE_MS = FRAME_WEIGHTS.reduce((a, b) => a + b, 0) * TICK_MS
const HOP_CLOCK_START = typeof performance !== 'undefined' ? performance.now() : 0

type HopSize = 'button' | 'compact' | 'preview'
type HopTone = 'primary' | 'secondary'

const SIZE_PX: Record<HopSize, { w: number; h: number }> = {
  button: { w: 28, h: 24 },
  compact: { w: 22, h: 19 },
  preview: { w: 44, h: 38 }
}

function preload(src: string) {
  const img = new Image()
  img.src = src
  void img.decode?.().catch(() => undefined)
}

FRAME_SRCS.forEach(preload)
preload(menuBar)

function hopAnimationDelay(): string {
  const elapsed = ((performance.now() - HOP_CLOCK_START) % CYCLE_MS + CYCLE_MS) % CYCLE_MS
  return `-${elapsed}ms`
}

function maskStyle(src: string, w: number, h: number) {
  return {
    width: w,
    height: h,
    WebkitMaskImage: `url("${src}")`,
    maskImage: `url("${src}")`
  } as const
}

export function RabbitIcon({ width = 18 }: { width?: number }) {
  const aspect = 30 / 14
  return (
    <img
      src={menuBar}
      alt=""
      width={width}
      height={width / aspect}
      style={{
        display: 'block',
        imageRendering: 'pixelated'
      }}
      className="rabbit-icon"
    />
  )
}

/** The rabbit in the macOS menu bar, from the same file the tray uses. Faces right. */
export function TrayRabbitIcon({ width = 16 }: { width?: number }) {
  return (
    <img
      src={trayRabbit}
      alt=""
      width={width}
      height={(width * 44) / 52}
      style={{ display: 'block' }}
      className="rabbit-icon"
    />
  )
}

/** Loops hop frames; when not animating shows MenuBarIcon (matches Swift RabbitHopLoader). */
export function RabbitHopLoader({
  size = 'button',
  isAnimating = true,
  width,
  height,
  label,
  tone = 'primary'
}: {
  size?: HopSize
  isAnimating?: boolean
  width?: number
  height?: number
  label?: string
  tone?: HopTone
}) {
  const dims = SIZE_PX[size]
  const w = width ?? dims.w
  const h = height ?? dims.h
  const delay = useMemo(() => (isAnimating ? hopAnimationDelay() : undefined), [isAnimating])
  const accessibleName = label ?? (isAnimating ? 'Tidying' : 'Tidy')

  return (
    <span
      className={[
        'rabbit-hop',
        isAnimating ? 'is-animating' : '',
        tone === 'secondary' ? 'is-secondary' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      role="img"
      aria-label={accessibleName}
      style={{ width: w, height: h }}
    >
      {isAnimating ? (
        <span className="rabbit-hop__strip" style={{ animationDelay: delay }}>
          {FRAME_SRCS.map((src) => (
            <span key={src} className="rabbit-hop__frame" style={maskStyle(src, w, h)} />
          ))}
        </span>
      ) : (
        <span className="rabbit-hop__frame" style={maskStyle(menuBar, w, h)} />
      )}
    </span>
  )
}
