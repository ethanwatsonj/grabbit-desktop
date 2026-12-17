import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { CaptureRecord } from '../../../shared/types'
import { MixerHorizontalIcon, ToolIcon } from '../design/Icons'
import { RabbitHopLoader } from '../design/RabbitHopLoader'
import { ANNOTATION_PALETTE, Palette, RecordingGradients } from '../design/tokens'

/**
 * Screenshot annotation canvas + Swift-native tool pill.
 * Last Swift `screenshotTools`: select, spotlight, crop, text, sticker.
 */

type Tool = 'select' | 'spotlight' | 'crop' | 'text' | 'emoji'
type StickerSizeId = 'small' | 'medium' | 'large'
type Background = 'none' | 'warm' | 'cool' | 'midnight'
type SideBySideOrder = 'currentFirst' | 'previousFirst'
type ResizeHandle =
  | 'topLeft'
  | 'top'
  | 'topRight'
  | 'right'
  | 'bottomRight'
  | 'bottom'
  | 'bottomLeft'
  | 'left'

interface Point {
  x: number
  y: number
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Coordinates are in natural content pixels (image space), independent of zoom. */
interface Stroke {
  tool: Tool
  color: string
  /** text: font size · emoji: glyph box (natural px) */
  width: number
  points: Point[]
  text?: string
  emoji?: string
  maxWidth?: number
  dim?: number
  blur?: number
}

interface Doc {
  imageUrl: string | null
  strokes: Stroke[]
  crop: Rect | null
}

interface SideChoice {
  id: string
  name: string
  url: string
}

const PILL_TOOLS: { id: Tool; label: string; shortcut: string }[] = [
  { id: 'select', label: 'Select', shortcut: 'S' },
  { id: 'spotlight', label: 'Spotlight', shortcut: 'F' },
  { id: 'crop', label: 'Crop', shortcut: 'C' },
  { id: 'text', label: 'Text', shortcut: 'T' },
  { id: 'emoji', label: 'Sticker', shortcut: 'E' }
]

const COLORS = [...ANNOTATION_PALETTE]
const STICKERS = [
  '🔥', '👀', '👍', '👎', '❤️', '⭐️',
  '✅', '❌', '💡', '😂', '😍', '🤔',
  '🙌', '💯', '🚀', '⚠️', '🎉', '😅'
]
const DEFAULT_STICKER = '⭐️'
const STICKER_SIZES: { id: StickerSizeId; label: string; pointSize: number; glyph: number }[] = [
  { id: 'small', label: 'Small', pointSize: 28, glyph: 10 },
  { id: 'medium', label: 'Medium', pointSize: 40, glyph: 14 },
  { id: 'large', label: 'Large', pointSize: 64, glyph: 18 }
]

const DIM_NOTCHES = [0, 0.05, 0.15, 0.3, 0.6]
const BLUR_NOTCHES = [0, 1, 2, 5, 10]
const DEFAULT_DIM = 0.3
const DEFAULT_BLUR = 5

const BACKGROUNDS: { id: Background; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'midnight', label: 'Midnight' }
]

const GRADIENT_STOPS: Record<Exclude<Background, 'none'>, readonly [string, string]> = {
  warm: RecordingGradients.warm,
  cool: RecordingGradients.cool,
  midnight: RecordingGradients.midnight
}

const SIDE_GAP = 16
const SPOTLIGHT_RADIUS = 8
const TEXT_H_PAD = 10
const TEXT_V_PAD = 4
const TEXT_FONT = 18
const MIN_DRAG = 2
const RECT_MIN = 20
const HANDLE_R = 5
const CORNER_HIT = 10
const EDGE_HIT = 6
const SELECT_ACCENT = Palette.blue[700]

/* ───────────────────────────── Layout + painting ───────────────────────────── */

interface Tile {
  img: HTMLImageElement
  x: number
  y: number
  w: number
  h: number
}

interface Layout {
  cw: number
  ch: number
  pad: number
  radius: number
  w: number
  h: number
  tiles: Tile[]
}

function computeLayout(
  img: HTMLImageElement,
  prev: HTMLImageElement | null,
  order: SideBySideOrder,
  bg: Background
): Layout {
  const ch = img.naturalHeight
  const tiles: Tile[] = []
  let cw = img.naturalWidth
  if (prev) {
    const prevW = Math.round(prev.naturalWidth * (ch / prev.naturalHeight))
    cw = img.naturalWidth + SIDE_GAP + prevW
    const cur: Tile = { img, x: 0, y: 0, w: img.naturalWidth, h: ch }
    const other: Tile = { img: prev, x: 0, y: 0, w: prevW, h: ch }
    if (order === 'currentFirst') {
      other.x = img.naturalWidth + SIDE_GAP
      tiles.push(cur, other)
    } else {
      cur.x = prevW + SIDE_GAP
      tiles.push(other, cur)
    }
  } else {
    tiles.push({ img, x: 0, y: 0, w: cw, h: ch })
  }
  const pad = bg === 'none' ? 0 : Math.round(Math.max(cw, ch) * 0.06)
  return { cw, ch, pad, radius: 0, w: cw + pad * 2, h: ch + pad * 2, tiles }
}

function rrectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function rectOf(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

function asRect(r: Rect): Rect {
  return r
}

function fullBounds(layout: Layout): Rect {
  return { x: 0, y: 0, w: layout.cw, h: layout.ch }
}

function isFullBounds(rect: Rect, layout: Layout) {
  return (
    Math.abs(rect.x) < 1 &&
    Math.abs(rect.y) < 1 &&
    Math.abs(rect.w - layout.cw) < 1 &&
    Math.abs(rect.h - layout.ch) < 1
  )
}

function clampRect(rect: Rect, layout: Layout, minSize: number): Rect {
  let x = Math.max(0, rect.x)
  let y = Math.max(0, rect.y)
  let r = Math.min(layout.cw, rect.x + rect.w)
  let b = Math.min(layout.ch, rect.y + rect.h)
  if (r - x < minSize) {
    if ((x + r) / 2 < layout.cw / 2) r = Math.min(layout.cw, x + minSize)
    else x = Math.max(0, r - minSize)
  }
  if (b - y < minSize) {
    if ((y + b) / 2 < layout.ch / 2) b = Math.min(layout.ch, y + minSize)
    else y = Math.max(0, b - minSize)
  }
  return { x, y, w: Math.max(1, r - x), h: Math.max(1, b - y) }
}

function textFont(size: number) {
  return `600 ${size}px Geist, -apple-system, BlinkMacSystemFont, sans-serif`
}

function emojiFont(size: number) {
  return `${size}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
}

let measureCtx: CanvasRenderingContext2D | null = null
function getMeasureCtx() {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  return measureCtx!
}

function wrapLines(text: string, maxWidth: number | undefined, fontSize: number): string[] {
  const ctx = getMeasureCtx()
  ctx.font = textFont(fontSize)
  const paragraphs = text.split('\n')
  if (!maxWidth) return paragraphs
  const lines: string[] = []
  for (const para of paragraphs) {
    if (!para) {
      lines.push('')
      continue
    }
    const words = para.split(/(\s+)/)
    let current = ''
    for (const word of words) {
      const next = current + word
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current)
        current = word.trimStart()
      } else {
        current = next
      }
    }
    lines.push(current)
  }
  return lines
}

function textMetrics(stroke: Stroke) {
  const origin = stroke.points[0]
  const fontSize = stroke.width
  const ctx = getMeasureCtx()
  ctx.font = textFont(fontSize)
  const intrinsic = Math.max(
    1,
    ...wrapLines(stroke.text || '', undefined, fontSize).map((l) => ctx.measureText(l).width)
  )
  const contentWidth = Math.max(stroke.maxWidth ?? intrinsic, 1)
  const lines = wrapLines(stroke.text || '', stroke.maxWidth, fontSize)
  const contentHeight = Math.max(fontSize * 1.2, lines.length * fontSize * 1.25)
  const pill: Rect = {
    x: origin.x - TEXT_H_PAD,
    y: origin.y - TEXT_V_PAD,
    w: contentWidth + TEXT_H_PAD * 2,
    h: contentHeight + TEXT_V_PAD * 2
  }
  return { origin, contentWidth, contentHeight, lines, pill }
}

function strokeBounds(stroke: Stroke): Rect {
  const pts = stroke.points
  const a = pts[0]
  if (stroke.tool === 'text' && stroke.text) return textMetrics(stroke).pill
  if (stroke.tool === 'emoji') {
    const pad = stroke.width * 0.28
    return { x: a.x - stroke.width / 2 - pad, y: a.y - stroke.width / 2 - pad, w: stroke.width + pad * 2, h: stroke.width + pad * 2 }
  }
  return rectOf(a, pts[pts.length - 1])
}

const stickerCache = new Map<string, HTMLCanvasElement>()

function stickerImage(emoji: string, size: number): HTMLCanvasElement {
  const key = `${emoji}:${Math.round(size * 4)}`
  const hit = stickerCache.get(key)
  if (hit) return hit
  const outline = Math.max(3, size * (5 / 40))
  const pad = outline + 8
  const box = Math.ceil(size + pad * 2)
  const c = document.createElement('canvas')
  c.width = box
  c.height = box
  const ctx = c.getContext('2d')!
  const cx = box / 2
  const cy = box / 2
  ctx.font = emojiFont(size * 0.72)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(emoji, cx, cy)
  const sil = document.createElement('canvas')
  sil.width = box
  sil.height = box
  const sctx = sil.getContext('2d')!
  sctx.drawImage(c, 0, 0)
  sctx.globalCompositeOperation = 'source-in'
  sctx.fillStyle = '#fff'
  sctx.fillRect(0, 0, box, box)
  const dilated = document.createElement('canvas')
  dilated.width = box
  dilated.height = box
  const dctx = dilated.getContext('2d')!
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2
    dctx.drawImage(sil, Math.cos(a) * outline, Math.sin(a) * outline)
  }
  dctx.drawImage(sil, 0, 0)
  const out = document.createElement('canvas')
  out.width = box
  out.height = box
  const octx = out.getContext('2d')!
  octx.shadowColor = 'rgba(0,0,0,0.28)'
  octx.shadowBlur = 3.5
  octx.shadowOffsetX = 0.5
  octx.shadowOffsetY = 1.5
  octx.drawImage(dilated, 0, 0)
  octx.shadowColor = 'transparent'
  octx.drawImage(dilated, 0, 0)
  octx.drawImage(c, 0, 0)
  stickerCache.set(key, out)
  return out
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  const pts = stroke.points
  if (!pts.length) return

  if (stroke.tool === 'text' && stroke.text) {
    const m = textMetrics(stroke)
    ctx.save()
    ctx.fillStyle = hexAlpha(stroke.color, 0.12)
    ctx.strokeStyle = hexAlpha(stroke.color, 0.18)
    ctx.lineWidth = 1
    rrectPath(ctx, m.pill.x, m.pill.y, m.pill.w, m.pill.h, 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = stroke.color
    ctx.font = textFont(stroke.width)
    ctx.textBaseline = 'top'
    ctx.textAlign = 'left'
    m.lines.forEach((line, i) => {
      ctx.fillText(line, m.origin.x, m.origin.y + i * stroke.width * 1.25)
    })
    ctx.restore()
    return
  }

  if (stroke.tool === 'emoji' && stroke.emoji) {
    const img = stickerImage(stroke.emoji, stroke.width)
    const half = img.width / 2
    ctx.drawImage(img, pts[0].x - half, pts[0].y - half)
  }
}

function hexAlpha(hex: string, alpha: number) {
  const h = hex.replace('#', '')
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const r = parseInt(n.slice(0, 2), 16)
  const g = parseInt(n.slice(2, 4), 16)
  const b = parseInt(n.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const h = hex.replace('#', '')
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0')
  const r = parseInt(n.slice(0, 2), 16) / 255
  const g = parseInt(n.slice(2, 4), 16) / 255
  const b = parseInt(n.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let hue = 0
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6
    else if (max === g) hue = (b - r) / d + 2
    else hue = (r - g) / d + 4
    hue *= 60
    if (hue < 0) hue += 360
  }
  return { h: hue / 360, s: max === 0 ? 0 : d / max, v: max }
}

function hsvToHex(h: number, s: number, v: number) {
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  const table = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q]
  ][i % 6]
  return (
    '#' +
    table
      .map((c) => Math.round(c * 255).toString(16).padStart(2, '0'))
      .join('')
  )
}

function nearestIndex(values: number[], value: number) {
  let best = 0
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i] - value) < Math.abs(values[best] - value)) best = i
  }
  return best
}

function handlePoints(rect: Rect): { handle: ResizeHandle; x: number; y: number }[] {
  const mx = rect.x + rect.w / 2
  const my = rect.y + rect.h / 2
  const r = rect.x + rect.w
  const b = rect.y + rect.h
  return [
    { handle: 'topLeft', x: rect.x, y: rect.y },
    { handle: 'top', x: mx, y: rect.y },
    { handle: 'topRight', x: r, y: rect.y },
    { handle: 'right', x: r, y: my },
    { handle: 'bottomRight', x: r, y: b },
    { handle: 'bottom', x: mx, y: b },
    { handle: 'bottomLeft', x: rect.x, y: b },
    { handle: 'left', x: rect.x, y: my }
  ]
}

function hitHandle(p: Point, rect: Rect, corner: number, edge: number): ResizeHandle | null {
  for (const h of handlePoints(rect)) {
    if (h.handle.endsWith('Left') || h.handle.endsWith('Right') || h.handle === 'topLeft' || h.handle === 'bottomRight') {
      if (Math.hypot(p.x - h.x, p.y - h.y) <= corner) return h.handle
    }
  }
  for (const h of handlePoints(rect)) {
    if (h.handle === 'topLeft' || h.handle === 'topRight' || h.handle === 'bottomLeft' || h.handle === 'bottomRight') continue
    if (Math.hypot(p.x - h.x, p.y - h.y) <= corner) return h.handle
  }
  const t = edge / 2
  if (p.y >= rect.y - t && p.y <= rect.y + t && p.x >= rect.x + corner && p.x <= rect.x + rect.w - corner) return 'top'
  if (p.y >= rect.y + rect.h - t && p.y <= rect.y + rect.h + t && p.x >= rect.x + corner && p.x <= rect.x + rect.w - corner)
    return 'bottom'
  if (p.x >= rect.x - t && p.x <= rect.x + t && p.y >= rect.y + corner && p.y <= rect.y + rect.h - corner) return 'left'
  if (p.x >= rect.x + rect.w - t && p.x <= rect.x + rect.w + t && p.y >= rect.y + corner && p.y <= rect.y + rect.h - corner)
    return 'right'
  return null
}

function resizeRect(anchor: Rect, handle: ResizeHandle, p: Point, minSize: number): Rect {
  let x = anchor.x
  let y = anchor.y
  let r = anchor.x + anchor.w
  let b = anchor.y + anchor.h
  if (handle.includes('Left') || handle === 'left') x = Math.min(p.x, r - minSize)
  if (handle.includes('Right') || handle === 'right') r = Math.max(p.x, x + minSize)
  if (handle.includes('top') || handle === 'top') y = Math.min(p.y, b - minSize)
  if (handle.includes('bottom') || handle === 'bottom') b = Math.max(p.y, y + minSize)
  return { x, y, w: r - x, h: b - y }
}

function drawHandleDot(ctx: CanvasRenderingContext2D, x: number, y: number, zoom: number) {
  const radius = HANDLE_R / zoom
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.strokeStyle = SELECT_ACCENT
  ctx.lineWidth = 1.5 / zoom
  ctx.stroke()
}

interface PaintOpts {
  layout: Layout
  strokes: Stroke[]
  background: Background
  k: number
  dpr: number
  ui: boolean
  draft?: Stroke | null
  selected?: number | null
  cropRect?: Rect | null
  cropEditing?: boolean
  committedCrop?: Rect | null
  scratch?: HTMLCanvasElement
  zoom?: number
}

function paintTiles(ctx: CanvasRenderingContext2D, layout: Layout, k: number) {
  for (const t of layout.tiles) {
    if (layout.pad > 0) {
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.38)'
      ctx.shadowBlur = layout.pad * 0.45 * k
      ctx.shadowOffsetY = layout.pad * 0.12 * k
      ctx.fillStyle = '#000'
      rrectPath(ctx, t.x, t.y, t.w, t.h, layout.radius)
      ctx.fill()
      ctx.restore()
    }
    ctx.save()
    rrectPath(ctx, t.x, t.y, t.w, t.h, layout.radius)
    ctx.clip()
    ctx.drawImage(t.img, t.x, t.y, t.w, t.h)
    ctx.restore()
  }
}

function paintSpotlights(
  ctx: CanvasRenderingContext2D,
  o: PaintOpts,
  spots: Stroke[]
) {
  if (!spots.length || !o.scratch) return
  const { layout, k } = o
  const canvas = ctx.canvas
  const dim = Math.max(...spots.map((s) => s.dim ?? DEFAULT_DIM))
  const blur = Math.max(...spots.map((s) => s.blur ?? DEFAULT_BLUR))
  if (dim <= 0 && blur <= 0) return

  const off = o.scratch
  if (off.width !== canvas.width || off.height !== canvas.height) {
    off.width = canvas.width
    off.height = canvas.height
  }
  const octx = off.getContext('2d')!
  octx.setTransform(1, 0, 0, 1, 0, 0)
  octx.clearRect(0, 0, off.width, off.height)
  octx.drawImage(canvas, 0, 0)

  const mask = document.createElement('canvas')
  mask.width = canvas.width
  mask.height = canvas.height
  const mctx = mask.getContext('2d')
  if (!mctx) return
  mctx.setTransform(k, 0, 0, k, layout.pad * k, layout.pad * k)
  mctx.fillStyle = '#fff'
  mctx.fillRect(0, 0, layout.cw, layout.ch)
  mctx.globalCompositeOperation = 'destination-out'
  mctx.fillStyle = '#000'
  for (const s of spots) {
    const r = rectOf(s.points[0], s.points[s.points.length - 1])
    const radius = Math.min(SPOTLIGHT_RADIUS / (o.zoom ?? 1), r.w / 2, r.h / 2)
    rrectPath(mctx, r.x, r.y, r.w, r.h, radius)
    mctx.fill()
  }

  const layer = document.createElement('canvas')
  layer.width = canvas.width
  layer.height = canvas.height
  const lctx = layer.getContext('2d')
  if (!lctx) return
  if (blur > 0) {
    lctx.filter = `blur(${Math.max(0.5, blur * o.dpr)}px)`
    lctx.drawImage(off, 0, 0)
    lctx.filter = 'none'
  }
  if (dim > 0) {
    lctx.fillStyle = `rgba(0,0,0,${dim})`
    lctx.fillRect(0, 0, layer.width, layer.height)
  }
  lctx.globalCompositeOperation = 'destination-in'
  lctx.drawImage(mask, 0, 0)

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(layer, 0, 0)
  ctx.restore()
}

function paintScene(ctx: CanvasRenderingContext2D, o: PaintOpts) {
  const { layout, k, background } = o
  const canvas = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(k, 0, 0, k, 0, 0)

  if (background !== 'none') {
    const [from, to] = GRADIENT_STOPS[background]
    const g = ctx.createLinearGradient(0, 0, layout.w, layout.h)
    g.addColorStop(0, from)
    g.addColorStop(1, to)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, layout.w, layout.h)
  }

  ctx.save()
  ctx.translate(layout.pad, layout.pad)
  paintTiles(ctx, layout, k)

  const all = o.draft ? [...o.strokes, o.draft] : o.strokes
  const spots = all.filter((s) => s.tool === 'spotlight' && s.points.length >= 2)
  paintSpotlights(ctx, o, spots)

  for (const s of all) {
    if (s.tool === 'spotlight') continue
    drawStroke(ctx, s)
  }

  if (o.ui) {
    const zoom = o.zoom ?? 1
    if (o.cropEditing && o.cropRect) {
      const r = o.cropRect
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, layout.cw, layout.ch)
      ctx.rect(r.x, r.y, r.w, r.h)
      ctx.fillStyle = 'rgba(0,0,0,0.35)'
      ctx.fill('evenodd')
      ctx.strokeStyle = SELECT_ACCENT
      ctx.lineWidth = 1.5 / zoom
      ctx.strokeRect(r.x, r.y, r.w, r.h)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 3 / zoom
      ctx.lineCap = 'square'
      const arm = 14 / zoom
      ctx.beginPath()
      ctx.moveTo(r.x, r.y + arm)
      ctx.lineTo(r.x, r.y)
      ctx.lineTo(r.x + arm, r.y)
      ctx.moveTo(r.x + r.w - arm, r.y)
      ctx.lineTo(r.x + r.w, r.y)
      ctx.lineTo(r.x + r.w, r.y + arm)
      ctx.moveTo(r.x + r.w, r.y + r.h - arm)
      ctx.lineTo(r.x + r.w, r.y + r.h)
      ctx.lineTo(r.x + r.w - arm, r.y + r.h)
      ctx.moveTo(r.x + arm, r.y + r.h)
      ctx.lineTo(r.x, r.y + r.h)
      ctx.lineTo(r.x, r.y + r.h - arm)
      ctx.stroke()
      ctx.restore()
    }

    if (o.selected != null && o.strokes[o.selected]) {
      const s = o.strokes[o.selected]
      if (s.tool === 'spotlight') {
        const r = rectOf(s.points[0], s.points[s.points.length - 1])
        ctx.save()
        ctx.strokeStyle = SELECT_ACCENT
        ctx.lineWidth = 1.5 / zoom
        ctx.strokeRect(r.x, r.y, r.w, r.h)
        for (const h of handlePoints(r)) drawHandleDot(ctx, h.x, h.y, zoom)
        ctx.restore()
      } else if (s.tool === 'text' && s.text) {
        const m = textMetrics(s)
        ctx.save()
        ctx.strokeStyle = SELECT_ACCENT
        ctx.lineWidth = 1.5 / zoom
        rrectPath(ctx, m.pill.x, m.pill.y, m.pill.w, m.pill.h, 2)
        ctx.stroke()
        drawHandleDot(ctx, m.pill.x, m.pill.y + m.pill.h / 2, zoom)
        drawHandleDot(ctx, m.pill.x + m.pill.w, m.pill.y + m.pill.h / 2, zoom)
        ctx.restore()
      } else {
        const b = strokeBounds(s)
        ctx.save()
        ctx.strokeStyle = SELECT_ACCENT
        ctx.lineWidth = 1.5 / zoom
        rrectPath(ctx, b.x - 4 / zoom, b.y - 4 / zoom, b.w + 8 / zoom, b.h + 8 / zoom, 4 / zoom)
        ctx.stroke()
        ctx.restore()
      }
    }
  }
  ctx.restore()
}

function hitTest(strokes: Stroke[], p: Point, tolerance: number): number | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const b = strokeBounds(strokes[i])
    if (
      p.x >= b.x - tolerance &&
      p.x <= b.x + b.w + tolerance &&
      p.y >= b.y - tolerance &&
      p.y <= b.y + b.h + tolerance
    ) {
      return i
    }
  }
  return null
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })
}

function baseName(p: string) {
  const file = p.split(/[\\/]/).pop() || ''
  const dot = file.lastIndexOf('.')
  return dot > 0 ? file.slice(0, dot) : file
}

function sameColor(a: string, b: string) {
  return a.replace('#', '').toLowerCase() === b.replace('#', '').toLowerCase()
}

export interface ScreenshotAnnotatorHandle {
  save: (opts?: { copy?: boolean }) => Promise<boolean>
  hasPendingEdits: () => boolean
}

export interface ScreenshotAnnotatorProps {
  captureId: string
  imageUrl: string | null
  /** Library preview keeps edits local until Save. Window chrome owns Copy / Ship It. */
  variant?: 'window' | 'preview'
  copyOnSave?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onSaved?: (dataUrl: string) => void
  onEscape?: () => void | Promise<void>
}

type Popover = 'color' | 'custom' | 'stickers' | 'size' | 'spotlight' | null

/** Matches CSS `--annotate-pill-accessory-collapse` / Swift collapse 0.22s. */
const PILL_ACCESSORY_COLLAPSE_MS = 220

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Trailing pill settings (color / spotlight / sticker) — width slides open/closed
 * instead of mounting abruptly. Keeps last content visible while collapsing.
 */
function AnnotatePillAccessory({ open, children }: { open: boolean; children: ReactNode }) {
  const reducedRef = useRef(prefersReducedMotion())
  const innerRef = useRef<HTMLDivElement>(null)
  const frozenRef = useRef<ReactNode>(children)
  const [mounted, setMounted] = useState(open)
  const [width, setWidth] = useState(0)
  // Always start closed so the open effect can paint 0→target.
  const [visible, setVisible] = useState(false)
  const [collapsing, setCollapsing] = useState(false)
  const unmountTimer = useRef<number | null>(null)

  if (open) frozenRef.current = children

  useLayoutEffect(() => {
    if (open) setMounted(true)
  }, [open])

  // Keep width in sync while open (e.g. sticker 2-btn ↔ color 1-btn). Skip until
  // `visible` so the initial 0→target paint can transition.
  useLayoutEffect(() => {
    if (!mounted || !open || !visible) return
    const el = innerRef.current
    if (!el) return

    const measure = () => setWidth(el.scrollWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [mounted, open, visible, children])

  useEffect(() => {
    const clearUnmount = () => {
      if (unmountTimer.current != null) {
        window.clearTimeout(unmountTimer.current)
        unmountTimer.current = null
      }
    }

    if (open) {
      clearUnmount()
      setCollapsing(false)
      if (reducedRef.current) {
        const w = innerRef.current?.scrollWidth ?? 0
        setWidth(w)
        setVisible(true)
        return
      }
      // Start at width 0, then expand after paint so the slide runs.
      setWidth(0)
      setVisible(false)
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          const w = innerRef.current?.scrollWidth ?? 0
          setWidth(w)
          setVisible(true)
        })
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }

    setVisible(false)
    setCollapsing(true)
    setWidth(0)
    if (reducedRef.current) {
      setMounted(false)
      setCollapsing(false)
      return
    }
    unmountTimer.current = window.setTimeout(() => {
      setMounted(false)
      setCollapsing(false)
      unmountTimer.current = null
    }, PILL_ACCESSORY_COLLAPSE_MS)
    return clearUnmount
  }, [open])

  if (!mounted) return null

  return (
    <div
      className={`annotate-pill__accessory${visible ? ' is-open' : ''}${collapsing ? ' is-collapsing' : ''}`}
      style={{ width }}
      aria-hidden={!open}
    >
      <div className="annotate-pill__accessory-inner" ref={innerRef}>
        {open ? children : frozenRef.current}
      </div>
    </div>
  )
}

export const ScreenshotAnnotator = forwardRef<ScreenshotAnnotatorHandle, ScreenshotAnnotatorProps>(
  function ScreenshotAnnotator(
    {
      captureId,
      imageUrl,
      variant = 'window',
      copyOnSave = true,
      onDirtyChange,
      onSaved,
      onEscape
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const stageRef = useRef<HTMLDivElement>(null)
    const hostRef = useRef<HTMLDivElement>(null)
    const scratchRef = useRef<HTMLCanvasElement | null>(null)
    const pillRef = useRef<HTMLDivElement>(null)

    const [doc, setDoc] = useState<Doc>({ imageUrl: null, strokes: [], crop: null })
    const [past, setPast] = useState<Doc[]>([])
    const [future, setFuture] = useState<Doc[]>([])
    const docRef = useRef(doc)
    docRef.current = doc

    const [img, setImg] = useState<HTMLImageElement | null>(null)
    const [prevImg, setPrevImg] = useState<HTMLImageElement | null>(null)

    const [tool, setTool] = useState<Tool>('select')
    const [color, setColor] = useState<string>(COLORS[0])
    const [customColor, setCustomColor] = useState<string | null>(null)
    const [dim, setDim] = useState(DEFAULT_DIM)
    const [blur, setBlur] = useState(DEFAULT_BLUR)
    const [armedEmoji, setArmedEmoji] = useState<string>(DEFAULT_STICKER)
    const [stickerSize, setStickerSize] = useState<StickerSizeId>('medium')
    const [selected, setSelected] = useState<number | null>(null)
    const [draft, setDraftState] = useState<Stroke | null>(null)
    const draftRef = useRef<Stroke | null>(null)
    const setDraft = (next: Stroke | null | ((prev: Stroke | null) => Stroke | null)) => {
      const value = typeof next === 'function' ? next(draftRef.current) : next
      draftRef.current = value
      setDraftState(value)
    }
    const [cropRect, setCropRect] = useState<Rect | null>(null)
    const [textDraft, setTextDraftState] = useState<{ at: Point; value: string } | null>(null)
    const textDraftRef = useRef<{ at: Point; value: string } | null>(null)
    const setTextDraft = (next: { at: Point; value: string } | null) => {
      textDraftRef.current = next
      setTextDraftState(next)
    }

    const [bg, setBg] = useState<Background>('none')
    const [sideEnabled, setSideEnabled] = useState(false)
    const [sideOrder, setSideOrder] = useState<SideBySideOrder>('currentFirst')
    const [sideChoices, setSideChoices] = useState<SideChoice[] | null>(null)
    const [sideChoiceId, setSideChoiceId] = useState<string | null>(null)
    const [framePanelOpen, setFramePanelOpen] = useState(false)
    const [popover, setPopover] = useState<Popover>(null)
    const [tooltip, setTooltip] = useState<{ label: string; shortcut: string; x: number } | null>(null)
    const [hsv, setHsv] = useState(() => hexToHsv(COLORS[0]))

    const [stageSize, setStageSize] = useState({ w: 0, h: 0 })
    const [toast, setToast] = useState<string | null>(null)
    const toastTimer = useRef<number | null>(null)
    const dragRef = useRef<
      | { kind: 'move'; index: number; last: Point; pushed: boolean }
      | { kind: 'resize'; index: number; handle: ResizeHandle; anchor: Rect; pushed: boolean }
      | { kind: 'textWidth'; index: number; side: 'left' | 'right'; origin: Point; width: number; pushed: boolean }
      | { kind: 'cropMove'; origin: Rect; start: Point }
      | { kind: 'cropResize'; handle: ResizeHandle; anchor: Rect }
      | { kind: 'rect'; start: Point }
      | null
    >(null)

    const [baselineUrl, setBaselineUrl] = useState<string | null>(imageUrl)
    const imageUrlRef = useRef(imageUrl)
    imageUrlRef.current = imageUrl

    useEffect(() => {
      const next: Doc = { imageUrl: imageUrlRef.current, strokes: [], crop: null }
      docRef.current = next
      setDoc(next)
      setBaselineUrl(imageUrlRef.current)
      setPast([])
      setFuture([])
      setBg('none')
      setSideEnabled(false)
      setSideChoiceId(null)
      setSideChoices(null)
      setFramePanelOpen(false)
      setTool('select')
      setSelected(null)
      setDraft(null)
      setCropRect(null)
      setTextDraft(null)
      setPopover(null)
      dragRef.current = null
    }, [captureId])

    useEffect(() => {
      if (!imageUrl || docRef.current.imageUrl) return
      const next: Doc = { imageUrl, strokes: [], crop: null }
      docRef.current = next
      setDoc(next)
      setBaselineUrl(imageUrl)
    }, [imageUrl])

    useEffect(() => {
      let cancelled = false
      if (!doc.imageUrl) {
        setImg(null)
        return
      }
      loadImage(doc.imageUrl)
        .then((i) => {
          if (!cancelled) setImg(i)
        })
        .catch(() => undefined)
      return () => {
        cancelled = true
      }
    }, [doc.imageUrl])

    useEffect(() => {
      if (!framePanelOpen || sideChoices !== null || !captureId) return
      let cancelled = false
      ;(async () => {
        const list = ((await window.grabbit.historyList()) as CaptureRecord[]) ?? []
        const prev = list.filter((c) => c.kind === 'screenshot' && c.id !== captureId).slice(0, 6)
        const choices: SideChoice[] = []
        for (const c of prev) {
          const raw = await window.grabbit.readFileDataUrl(c.thumbnailPath || c.path, {
            allowDownload: false
          })
          const url = typeof raw === 'string' ? raw : null
          if (url) choices.push({ id: c.id, name: c.displayName || baseName(c.path), url })
        }
        if (!cancelled) setSideChoices(choices)
      })()
      return () => {
        cancelled = true
      }
    }, [framePanelOpen, sideChoices, captureId])

    useEffect(() => {
      const choice = sideChoices?.find((c) => c.id === sideChoiceId)
      if (!sideEnabled || !choice) {
        setPrevImg(null)
        return
      }
      let cancelled = false
      ;(async () => {
        const rec = (await window.grabbit.historyGet(choice.id)) as CaptureRecord | undefined
        const raw = rec?.path
          ? await window.grabbit.readFileDataUrl(rec.path, {
              allowDownload: true,
              fullResolution: true
            })
          : null
        const full = typeof raw === 'string' ? raw : null
        try {
          const i = await loadImage(full || choice.url)
          if (!cancelled) setPrevImg(i)
        } catch {
          if (!cancelled) setPrevImg(null)
        }
      })()
      return () => {
        cancelled = true
      }
    }, [sideEnabled, sideChoiceId, sideChoices])

    useEffect(() => {
      const el = stageRef.current
      if (!el) return
      const ro = new ResizeObserver(() => setStageSize({ w: el.clientWidth, h: el.clientHeight }))
      ro.observe(el)
      setStageSize({ w: el.clientWidth, h: el.clientHeight })
      return () => ro.disconnect()
    }, [])

    const layout = img ? computeLayout(img, sideEnabled ? prevImg : null, sideOrder, bg) : null
    const layoutRef = useRef<Layout | null>(null)
    layoutRef.current = layout

    const availW = Math.max(0, stageSize.w - 48)
    const availH = Math.max(0, stageSize.h - 16 - 88)
    const fit = layout && availW > 0 && availH > 0 ? Math.min(1, availW / layout.w, availH / layout.h) : 1
    const cssW = layout ? Math.round(layout.w * fit) : 0
    const cssH = layout ? Math.round(layout.h * fit) : 0
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1

    useLayoutEffect(() => {
      const canvas = canvasRef.current
      if (!canvas || !layout) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      if (!scratchRef.current) scratchRef.current = document.createElement('canvas')
      const k = fit * dpr
      const pw = Math.max(1, Math.round(layout.w * k))
      const ph = Math.max(1, Math.round(layout.h * k))
      if (canvas.width !== pw) canvas.width = pw
      if (canvas.height !== ph) canvas.height = ph
      try {
      paintScene(ctx, {
        layout,
        strokes: doc.strokes,
        background: bg,
        k: pw / layout.w,
        dpr,
        ui: true,
        draft,
        selected,
        cropRect: tool === 'crop' ? cropRect : null,
        cropEditing: tool === 'crop',
        committedCrop: tool !== 'crop' ? doc.crop : null,
        scratch: scratchRef.current,
        zoom: fit
      })
    } catch (err) {
      console.error('annotate paint failed', err)
    }
    }, [
      layout?.w,
      layout?.h,
      layout?.pad,
      img,
      prevImg,
      fit,
      dpr,
      doc.strokes,
      doc.crop,
      draft,
      selected,
      cropRect,
      bg,
      tool,
      sideEnabled,
      sideOrder
    ]) // eslint-disable-line react-hooks/exhaustive-deps

    const commit = useCallback((next: Doc) => {
      setPast((p) => [...p.slice(-49), docRef.current])
      setFuture([])
      docRef.current = next
      setDoc(next)
    }, [])

    const replaceLive = useCallback((next: Doc) => {
      docRef.current = next
      setDoc(next)
    }, [])

    const clearTransient = () => {
      setSelected(null)
      setDraft(null)
      setCropRect(null)
      setTextDraft(null)
      dragRef.current = null
    }

    const undo = () => {
      if (!past.length) return
      const prev = past[past.length - 1]
      setPast(past.slice(0, -1))
      setFuture((f) => [docRef.current, ...f])
      docRef.current = prev
      setDoc(prev)
      clearTransient()
    }

    const redo = () => {
      if (!future.length) return
      const next = future[0]
      setFuture(future.slice(1))
      setPast((p) => [...p, docRef.current])
      docRef.current = next
      setDoc(next)
      clearTransient()
    }

    const committedCrop = (current: Doc, editing: Rect | null, activeTool: Tool, l: Layout | null): Rect | null => {
      if (activeTool === 'crop' && editing && l && !isFullBounds(editing, l) && editing.w > 1 && editing.h > 1) {
        return editing
      }
      if (current.crop && l && !isFullBounds(current.crop, l) && current.crop.w > 1 && current.crop.h > 1) {
        return current.crop
      }
      return current.crop
    }

    const renderFlattened = (): string | null => {
      const l = layoutRef.current
      if (!l) return null
      const crop = committedCrop(docRef.current, cropRect, tool, l)
      const output = crop ?? { x: 0, y: 0, w: l.w, h: l.h }
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(output.w))
      c.height = Math.max(1, Math.round(output.h))
      const ctx = c.getContext('2d')
      if (!ctx) return null
      const full = document.createElement('canvas')
      full.width = l.w
      full.height = l.h
      const fctx = full.getContext('2d')
      if (!fctx) return null
      paintScene(fctx, {
        layout: l,
        strokes: docRef.current.strokes,
        background: bg,
        k: 1,
        dpr: 1,
        ui: false,
        scratch: document.createElement('canvas')
      })
      if (crop) {
        ctx.drawImage(full, crop.x + l.pad, crop.y + l.pad, crop.w, crop.h, 0, 0, c.width, c.height)
      } else {
        ctx.drawImage(full, 0, 0)
      }
      return c.toDataURL('image/png')
    }

    const showToast = (message: string) => {
      setToast(message)
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      toastTimer.current = window.setTimeout(() => setToast(null), 1600)
    }

    const hasPendingEdits =
      doc.strokes.length > 0 ||
      !!doc.crop ||
      (tool === 'crop' && !!cropRect && layout && !isFullBounds(cropRect, layout)) ||
      bg !== 'none' ||
      (sideEnabled && !!prevImg) ||
      Boolean(baselineUrl && doc.imageUrl && doc.imageUrl !== baselineUrl) ||
      Boolean(textDraft?.value.trim()) ||
      Boolean(draft)

    const flattenSave = async (opts?: { copy?: boolean }): Promise<boolean> => {
      if (!captureId) return false
      if (textDraftRef.current?.value.trim()) {
        const td = textDraftRef.current
        setTextDraft(null)
        const stroke: Stroke = {
          tool: 'text',
          color,
          width: TEXT_FONT / fit,
          points: [td.at],
          text: td.value
        }
        const nextDoc = { ...docRef.current, strokes: [...docRef.current.strokes, stroke] }
        docRef.current = nextDoc
        setDoc(nextDoc)
      }
      if (tool === 'crop') commitCropEditing()
      const dataUrl = renderFlattened()
      if (!dataUrl) return false
      const copy = opts?.copy ?? copyOnSave
      const ok = (await window.grabbit.annotateSave(captureId, dataUrl, { copy })) as boolean
      if (!ok) {
        if (variant === 'preview') showToast('Couldn’t save')
        return false
      }
      if (variant === 'preview') {
        const next: Doc = { imageUrl: dataUrl, strokes: [], crop: null }
        docRef.current = next
        setDoc(next)
        setBaselineUrl(dataUrl)
        setPast([])
        setFuture([])
        setBg('none')
        setSideEnabled(false)
        setSideChoiceId(null)
        setPrevImg(null)
        clearTransient()
        setTool('select')
        onSaved?.(dataUrl)
        showToast('Saved')
      }
      return true
    }

    const onPreviewSave = async () => {
      await flattenSave({ copy: false })
    }

    const commitCropEditing = () => {
      const l = layoutRef.current
      const rect = cropRect
      setCropRect(null)
      if (!rect || !l) return
      if (isFullBounds(rect, l)) {
        if (docRef.current.crop) commit({ ...docRef.current, crop: null })
        return
      }
      commit({ ...docRef.current, crop: asRect(rect) })
    }

    const handleEscape = async () => {
      if (popover) {
        setPopover(null)
        return
      }
      if (framePanelOpen) {
        setFramePanelOpen(false)
        return
      }
      if (variant === 'preview') {
        if (tool === 'crop') commitCropEditing()
        setTool('select')
        setDraft(null)
        setTextDraft(null)
        setSelected(null)
        return
      }
      await onEscape?.()
    }

    useImperativeHandle(ref, () => ({
      save: (opts) => flattenSave(opts),
      hasPendingEdits: () => hasPendingEdits
    }))

    useEffect(() => {
      onDirtyChange?.(hasPendingEdits)
    }, [hasPendingEdits, onDirtyChange])

    const toContent = (e: { clientX: number; clientY: number }): Point => {
      const canvas = canvasRef.current
      const l = layoutRef.current
      if (!canvas || !l) return { x: 0, y: 0 }
      const rect = canvas.getBoundingClientRect()
      return {
        x: ((e.clientX - rect.left) / rect.width) * l.w - l.pad,
        y: ((e.clientY - rect.top) / rect.height) * l.h - l.pad
      }
    }

    const selectedStroke = selected != null ? doc.strokes[selected] : undefined
    const showsSpotlight =
      tool === 'spotlight' || selectedStroke?.tool === 'spotlight' || !!draft && draft.tool === 'spotlight'
    const showsSticker = tool === 'emoji'
    const showsColor =
      !showsSpotlight &&
      !showsSticker &&
      (tool === 'text' || (tool === 'select' && (selectedStroke?.tool === 'text' || selectedStroke?.tool === 'emoji')))

    const applySpotlightSettings = (nextDim: number, nextBlur: number, region?: Rect) => {
      setDim(nextDim)
      setBlur(nextBlur)
      const spots = docRef.current.strokes.filter((s) => s.tool === 'spotlight')
      const applyAll = spots.length + (draft?.tool === 'spotlight' ? 1 : 0) > 1
      if (draft?.tool === 'spotlight') {
        setDraft({
          ...draft,
          dim: nextDim,
          blur: nextBlur,
          points: region ? [{ x: region.x, y: region.y }, { x: region.x + region.w, y: region.y + region.h }] : draft.points
        })
      }
      if (!spots.length && !region) return
      const strokes = docRef.current.strokes.map((s, i) => {
        if (s.tool !== 'spotlight') return s
        const editThis = applyAll || i === selected
        if (!editThis) return s
        const next = { ...s, dim: nextDim, blur: nextBlur }
        if (region && i === selected) {
          next.points = [
            { x: region.x, y: region.y },
            { x: region.x + region.w, y: region.y + region.h }
          ]
        }
        return next
      })
      replaceLive({ ...docRef.current, strokes })
    }

    const spotlightRegion = (): Rect | null => {
      if (draft?.tool === 'spotlight') return rectOf(draft.points[0], draft.points[1])
      if (selectedStroke?.tool === 'spotlight') {
        return rectOf(selectedStroke.points[0], selectedStroke.points[selectedStroke.points.length - 1])
      }
      return null
    }

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!layout) return
      const p = toContent(e)
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      setPopover(null)

      if (textDraftRef.current) commitText()

      if (tool === 'select') {
        if (selected != null && doc.strokes[selected]?.tool === 'spotlight') {
          const s = doc.strokes[selected]
          const r = rectOf(s.points[0], s.points[s.points.length - 1])
          const handle = hitHandle(p, r, CORNER_HIT / fit, EDGE_HIT / fit)
          if (handle) {
            dragRef.current = { kind: 'resize', index: selected, handle, anchor: r, pushed: false }
            return
          }
        }
        if (selected != null && doc.strokes[selected]?.tool === 'text') {
          const m = textMetrics(doc.strokes[selected])
          if (Math.hypot(p.x - m.pill.x, p.y - (m.pill.y + m.pill.h / 2)) <= CORNER_HIT / fit) {
            dragRef.current = {
              kind: 'textWidth',
              index: selected,
              side: 'left',
              origin: m.origin,
              width: m.contentWidth,
              pushed: false
            }
            return
          }
          if (Math.hypot(p.x - (m.pill.x + m.pill.w), p.y - (m.pill.y + m.pill.h / 2)) <= CORNER_HIT / fit) {
            dragRef.current = {
              kind: 'textWidth',
              index: selected,
              side: 'right',
              origin: m.origin,
              width: m.contentWidth,
              pushed: false
            }
            return
          }
        }
        const idx = hitTest(doc.strokes, p, 6 / fit)
        setSelected(idx)
        if (idx != null) {
          const s = doc.strokes[idx]
          if (s.tool === 'spotlight') {
            setDim(s.dim ?? DEFAULT_DIM)
            setBlur(s.blur ?? DEFAULT_BLUR)
          }
          if (s.tool === 'text' || s.tool === 'emoji') setColor(s.color)
          dragRef.current = { kind: 'move', index: idx, last: p, pushed: false }
        }
        return
      }

      if (tool === 'text') {
        setTextDraft({ at: p, value: '' })
        return
      }

      if (tool === 'emoji') {
        const size = STICKER_SIZES.find((s) => s.id === stickerSize)?.pointSize ?? 40
        const stroke: Stroke = {
          tool: 'emoji',
          color,
          width: size / fit,
          points: [p],
          emoji: armedEmoji
        }
        commit({ ...doc, strokes: [...doc.strokes, stroke] })
        return
      }

      if (tool === 'spotlight') {
        dragRef.current = { kind: 'rect', start: p }
        setDraft({
          tool: 'spotlight',
          color,
          width: 0,
          points: [p, p],
          dim,
          blur
        })
        return
      }

      if (tool === 'crop' && cropRect) {
        const handle = hitHandle(p, cropRect, CORNER_HIT / fit, EDGE_HIT / fit)
        if (handle) {
          dragRef.current = { kind: 'cropResize', handle, anchor: cropRect }
          return
        }
        if (
          !isFullBounds(cropRect, layout) &&
          p.x >= cropRect.x &&
          p.x <= cropRect.x + cropRect.w &&
          p.y >= cropRect.y &&
          p.y <= cropRect.y + cropRect.h
        ) {
          dragRef.current = { kind: 'cropMove', origin: cropRect, start: p }
        }
      }
    }

    const pushIfNeeded = (drag: { pushed: boolean }) => {
      if (drag.pushed) return
      setPast((h) => [...h.slice(-49), docRef.current])
      setFuture([])
      drag.pushed = true
    }

    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current
      if (!drag || !layout) return
      const p = toContent(e)
      if (drag.kind === 'move') {
        const dx = p.x - drag.last.x
        const dy = p.y - drag.last.y
        if (!drag.pushed && Math.abs(dx) + Math.abs(dy) < 1) return
        pushIfNeeded(drag)
        drag.last = p
        const strokes = docRef.current.strokes.map((s, i) =>
          i === drag.index ? { ...s, points: s.points.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : s
        )
        replaceLive({ ...docRef.current, strokes })
        return
      }
      if (drag.kind === 'resize') {
        pushIfNeeded(drag)
        const next = clampRect(resizeRect(drag.anchor, drag.handle, p, RECT_MIN / fit), layout, RECT_MIN / fit)
        const strokes = docRef.current.strokes.map((s, i) =>
          i === drag.index
            ? {
                ...s,
                points: [
                  { x: next.x, y: next.y },
                  { x: next.x + next.w, y: next.y + next.h }
                ]
              }
            : s
        )
        replaceLive({ ...docRef.current, strokes })
        return
      }
      if (drag.kind === 'textWidth') {
        pushIfNeeded(drag)
        const strokes = docRef.current.strokes.map((s, i) => {
          if (i !== drag.index) return s
          if (drag.side === 'right') {
            return { ...s, maxWidth: Math.max(24 / fit, p.x - s.points[0].x) }
          }
          const right = drag.origin.x + drag.width
          const nextX = Math.min(p.x, right - 24 / fit)
          return { ...s, points: [{ x: nextX, y: s.points[0].y }], maxWidth: right - nextX }
        })
        replaceLive({ ...docRef.current, strokes })
        return
      }
      if (drag.kind === 'cropMove') {
        const dx = p.x - drag.start.x
        const dy = p.y - drag.start.y
        let next = { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy }
        if (next.x < 0) next.x = 0
        if (next.y < 0) next.y = 0
        if (next.x + next.w > layout.cw) next.x = layout.cw - next.w
        if (next.y + next.h > layout.ch) next.y = layout.ch - next.h
        setCropRect(next)
        return
      }
      if (drag.kind === 'cropResize') {
        setCropRect(clampRect(resizeRect(drag.anchor, drag.handle, p, RECT_MIN / fit), layout, RECT_MIN / fit))
        return
      }
      if (drag.kind === 'rect' && tool === 'spotlight') {
        setDraft((d) => (d ? { ...d, points: [drag.start, p] } : d))
      }
    }

    const onPointerUp = () => {
      const drag = dragRef.current
      dragRef.current = null
      if (!drag) return
      const liveDraft = draftRef.current
      if (drag.kind === 'rect' && tool === 'spotlight' && liveDraft) {
        const r = rectOf(liveDraft.points[0], liveDraft.points[1])
        setDraft(null)
        if (r.w >= MIN_DRAG / fit && r.h >= MIN_DRAG / fit) {
          commit({ ...docRef.current, strokes: [...docRef.current.strokes, liveDraft] })
          setSelected(docRef.current.strokes.length - 1)
        }
      }
    }

    const commitText = () => {
      const td = textDraftRef.current
      setTextDraft(null)
      if (!td || !td.value.trim()) return
      const stroke: Stroke = {
        tool: 'text',
        color,
        width: TEXT_FONT / fit,
        points: [td.at],
        text: td.value
      }
      commit({ ...docRef.current, strokes: [...docRef.current.strokes, stroke] })
      setSelected(docRef.current.strokes.length - 1)
    }

    const pickColor = (c: string, custom = false) => {
      setColor(c)
      if (custom) setCustomColor(c)
      else setCustomColor(null)
      if (selected != null && (doc.strokes[selected]?.tool === 'text' || doc.strokes[selected]?.tool === 'emoji')) {
        commit({
          ...doc,
          strokes: doc.strokes.map((s, i) => (i === selected ? { ...s, color: c } : s))
        })
      }
    }

    const chooseTool = (t: Tool) => {
      if (t === tool) {
        if (t === 'emoji') setPopover((p) => (p === 'stickers' ? null : 'stickers'))
        return
      }
      if (tool === 'crop') commitCropEditing()
      if (textDraftRef.current) commitText()
      setTool(t)
      setDraft(null)
      setTextDraft(null)
      setSelected(null)
      setPopover(t === 'emoji' ? 'stickers' : null)
      if (t === 'crop' && layout) {
        setCropRect(doc.crop ?? fullBounds(layout))
      } else {
        setCropRect(null)
      }
    }

    const actions = useRef({
      undo,
      redo,
      onEscape: handleEscape,
      onSave: onPreviewSave,
      chooseTool,
      deleteSelected: () => {}
    })
    actions.current = {
      undo,
      redo,
      onEscape: handleEscape,
      onSave: onPreviewSave,
      chooseTool,
      deleteSelected: () => {
        if (selected == null) return
        commit({ ...doc, strokes: doc.strokes.filter((_, i) => i !== selected) })
        setSelected(null)
      }
    }

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const t = e.target as HTMLElement | null
        const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          if (typing) return
          e.preventDefault()
          if (e.shiftKey) actions.current.redo()
          else actions.current.undo()
          return
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          if (typing) return
          if (variant !== 'preview') return
          e.preventDefault()
          void actions.current.onSave()
          return
        }
        if (typing) return
        const key = e.key.toLowerCase()
        const toolByKey: Record<string, Tool> = {
          s: 'select',
          f: 'spotlight',
          c: 'crop',
          t: 'text',
          e: 'emoji'
        }
        if (!e.metaKey && !e.ctrlKey && !e.altKey && toolByKey[key]) {
          e.preventDefault()
          actions.current.chooseTool(toolByKey[key])
          return
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          void actions.current.onEscape()
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault()
          actions.current.deleteSelected()
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [variant])

    useEffect(() => {
      if (!popover) return
      const onDown = (e: MouseEvent) => {
        const host = hostRef.current
        const t = e.target as Node | null
        if (host && t && host.contains(t) && (t as HTMLElement).closest?.('.annotate-popover, .annotate-pill')) return
        setPopover(null)
      }
      document.addEventListener('mousedown', onDown)
      return () => document.removeEventListener('mousedown', onDown)
    }, [popover])

    const toggleSideBySide = () => {
      if (sideEnabled) {
        setSideEnabled(false)
        return
      }
      if (!sideChoices?.length) return
      if (!sideChoiceId) setSideChoiceId(sideChoices[0].id)
      setSideEnabled(true)
    }

    const textFontPx = TEXT_FONT
    const canvasCursor =
      tool === 'select' ? 'default' : tool === 'text' ? 'text' : tool === 'emoji' ? 'copy' : 'crosshair'

    const cropClip =
      tool !== 'crop' && doc.crop && layout
        ? `inset(${((doc.crop.y + layout.pad) / layout.h) * 100}% ${
            ((layout.w - layout.pad - (doc.crop.x + doc.crop.w)) / layout.w) * 100
          }% ${((layout.h - layout.pad - (doc.crop.y + doc.crop.h)) / layout.h) * 100}% ${
            ((doc.crop.x + layout.pad) / layout.w) * 100
          }%)`
        : undefined

    const region = spotlightRegion()
    const affectAll =
      doc.strokes.filter((s) => s.tool === 'spotlight').length + (draft?.tool === 'spotlight' ? 1 : 0) > 1

    return (
      <div
        ref={hostRef}
        className={`annotate-stage-host titlebar-no-drag${variant === 'preview' ? ' is-preview' : ''}`}
      >
        <div className="annotate-stage" ref={stageRef}>
          {layout ? (
            <div
              className="annotate-canvas-host"
              style={{ width: cssW, height: cssH, clipPath: cropClip }}
            >
              <canvas
                ref={canvasRef}
                className="annotate-canvas"
                style={{ width: cssW, height: cssH, cursor: canvasCursor }}
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
              {textDraft ? (
                <input
                  className="annotate-text-input"
                  autoFocus
                  spellCheck={false}
                  placeholder="Type here…"
                  value={textDraft.value}
                  style={{
                    left: (textDraft.at.x + layout.pad) * fit - TEXT_H_PAD,
                    top: (textDraft.at.y + layout.pad) * fit - TEXT_V_PAD,
                    fontSize: textFontPx,
                    color,
                    padding: `${TEXT_V_PAD}px ${TEXT_H_PAD}px`,
                    background: hexAlpha(color, 0.12)
                  }}
                  onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
                  onBlur={commitText}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitText()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setTextDraft(null)
                    }
                  }}
                />
              ) : null}
            </div>
          ) : (
            <div className="annotate-empty" role="status" aria-label="Loading">
              <RabbitHopLoader size="preview" tone="secondary" isAnimating label="Loading" />
            </div>
          )}
        </div>

        {toast ? <div className="annotate-toast">{toast}</div> : null}

        {variant === 'window' ? (
          <button
            type="button"
            className={`annotate-frame-chip titlebar-no-drag ${framePanelOpen ? 'is-active' : ''}`}
            onClick={() => setFramePanelOpen((v) => !v)}
          >
            Frame
          </button>
        ) : null}

        {popover === 'stickers' ? (
          <div className="annotate-popover annotate-stickers titlebar-no-drag" role="listbox" aria-label="Stickers">
            {STICKERS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={`annotate-stickers__cell ${armedEmoji === emoji ? 'is-selected' : ''}`}
                onClick={() => {
                  setArmedEmoji(emoji)
                  setPopover(null)
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}

        {popover === 'color' ? (
          <div className="annotate-popover annotate-color-grid titlebar-no-drag" role="listbox" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`annotate-color-grid__cell ${sameColor(color, c) && !customColor ? 'is-selected' : ''}`}
                onClick={() => {
                  pickColor(c)
                  setPopover(null)
                }}
              >
                <span style={{ background: c }} />
              </button>
            ))}
            <button
              type="button"
              className={`annotate-color-grid__cell is-custom ${customColor ? 'is-selected' : ''}`}
              title="Custom"
              onClick={() => {
                setHsv(hexToHsv(customColor || color))
                setPopover('custom')
              }}
            >
              <span style={customColor ? { background: customColor } : undefined} />
            </button>
          </div>
        ) : null}

        {popover === 'custom' ? (
          <div className="annotate-popover annotate-custom titlebar-no-drag">
            <div
              className="annotate-custom__sb"
              style={{
                background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h * 360} 100% 50%))`
              }}
              onPointerDown={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                const move = (ev: PointerEvent | React.PointerEvent) => {
                  const s = Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width))
                  const v = Math.max(0, Math.min(1, 1 - (ev.clientY - box.top) / box.height))
                  const next = { ...hsv, s, v }
                  setHsv(next)
                  pickColor(hsvToHex(next.h, next.s, next.v), true)
                }
                move(e)
                const up = () => {
                  window.removeEventListener('pointermove', move as EventListener)
                  window.removeEventListener('pointerup', up)
                }
                window.addEventListener('pointermove', move as EventListener)
                window.addEventListener('pointerup', up)
              }}
            >
              <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
            </div>
            <input
              className="annotate-custom__hue"
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={hsv.h}
              onChange={(e) => {
                const next = { ...hsv, h: Number(e.target.value) }
                setHsv(next)
                pickColor(hsvToHex(next.h, next.s, next.v), true)
              }}
            />
            <div className="annotate-custom__row">
              <span className="annotate-custom__preview" style={{ background: customColor || color }} />
              <input
                className="annotate-custom__hex"
                spellCheck={false}
                value={(customColor || color).replace('#', '').toUpperCase()}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6)
                  if (raw.length === 6) {
                    const hex = `#${raw.toLowerCase()}`
                    setHsv(hexToHsv(hex))
                    pickColor(hex, true)
                  }
                }}
              />
            </div>
          </div>
        ) : null}

        {popover === 'size' ? (
          <div className="annotate-popover annotate-size titlebar-no-drag">
            {STICKER_SIZES.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.label}
                className={stickerSize === s.id ? 'is-selected' : ''}
                onClick={() => {
                  setStickerSize(s.id)
                  setPopover(null)
                }}
              >
                <i style={{ width: s.glyph, height: s.glyph }} />
              </button>
            ))}
          </div>
        ) : null}

        {popover === 'spotlight' ? (
          <div className="annotate-popover annotate-spot titlebar-no-drag">
            {affectAll ? <div className="annotate-spot__banner">Applies to all spotlights</div> : null}
            <div className="annotate-spot__metric">
              <span>Darkness</span>
              <span>{Math.round((selectedStroke?.tool === 'spotlight' ? selectedStroke.dim ?? dim : dim) * 100)}%</span>
            </div>
            <div className="annotate-notch">
              {DIM_NOTCHES.map((n, i) => (
                <button
                  key={n}
                  type="button"
                  className={nearestIndex(DIM_NOTCHES, selectedStroke?.tool === 'spotlight' ? selectedStroke.dim ?? dim : dim) === i ? 'is-selected' : ''}
                  onClick={() => applySpotlightSettings(n, selectedStroke?.tool === 'spotlight' ? selectedStroke.blur ?? blur : blur, region ?? undefined)}
                />
              ))}
            </div>
            <div className="annotate-spot__metric">
              <span>Blurriness</span>
              <span>{selectedStroke?.tool === 'spotlight' ? selectedStroke.blur ?? blur : blur}</span>
            </div>
            <div className="annotate-notch">
              {BLUR_NOTCHES.map((n, i) => (
                <button
                  key={n}
                  type="button"
                  className={nearestIndex(BLUR_NOTCHES, selectedStroke?.tool === 'spotlight' ? selectedStroke.blur ?? blur : blur) === i ? 'is-selected' : ''}
                  onClick={() => applySpotlightSettings(selectedStroke?.tool === 'spotlight' ? selectedStroke.dim ?? dim : dim, n, region ?? undefined)}
                />
              ))}
            </div>
            <div className="annotate-spot__fields">
              {(['x', 'y', 'w', 'h'] as const).map((key) => (
                <label key={key}>
                  <span>{key.toUpperCase()}</span>
                  <input
                    type="number"
                    disabled={!region}
                    value={region ? Math.round(region[key]) : ''}
                    onChange={(e) => {
                      if (!region) return
                      const next = { ...region, [key]: Number(e.target.value) || 0 }
                      applySpotlightSettings(
                        selectedStroke?.tool === 'spotlight' ? selectedStroke.dim ?? dim : dim,
                        selectedStroke?.tool === 'spotlight' ? selectedStroke.blur ?? blur : blur,
                        next
                      )
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        ) : null}

        <div className="annotate-pill titlebar-no-drag" ref={pillRef}>
          {PILL_TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`annotate-pill__btn ${tool === t.id || (t.id === 'emoji' && popover === 'stickers') ? 'is-active' : ''}`}
              aria-pressed={tool === t.id}
              aria-label={`${t.label} (${t.shortcut})`}
              onMouseEnter={(e) => {
                const host = hostRef.current
                if (!host) return
                const a = e.currentTarget.getBoundingClientRect()
                const b = host.getBoundingClientRect()
                setTooltip({ label: t.label, shortcut: t.shortcut, x: a.left + a.width / 2 - b.left })
              }}
              onMouseLeave={() => setTooltip(null)}
              onClick={() => chooseTool(t.id)}
            >
              <ToolIcon tool={t.id} />
            </button>
          ))}

          <AnnotatePillAccessory open={showsColor || showsSpotlight || showsSticker}>
            <span className="annotate-pill__sep" />

            {showsColor ? (
              <button
                type="button"
                className={`annotate-pill__btn ${popover === 'color' || popover === 'custom' ? 'is-active' : ''}`}
                title="Color"
                aria-label="Color"
                onClick={() => setPopover((p) => (p === 'color' || p === 'custom' ? null : 'color'))}
              >
                <span className="annotate-pill__swatch" style={{ background: color }} />
              </button>
            ) : null}

            {showsSpotlight ? (
              <button
                type="button"
                className={`annotate-pill__btn ${popover === 'spotlight' ? 'is-active' : ''}`}
                title="Spotlight options"
                aria-label="Spotlight options"
                onClick={() => setPopover((p) => (p === 'spotlight' ? null : 'spotlight'))}
              >
                <MixerHorizontalIcon />
              </button>
            ) : null}

            {showsSticker ? (
              <>
                <button
                  type="button"
                  className={`annotate-pill__btn ${popover === 'stickers' ? 'is-active' : ''}`}
                  title={`Current sticker: ${armedEmoji}`}
                  aria-label="Current sticker"
                  onClick={() => setPopover((p) => (p === 'stickers' ? null : 'stickers'))}
                >
                  <span className="annotate-pill__sticker">{armedEmoji}</span>
                </button>
                <button
                  type="button"
                  className={`annotate-pill__btn ${popover === 'size' ? 'is-active' : ''}`}
                  title={`Sticker size: ${STICKER_SIZES.find((s) => s.id === stickerSize)?.label}`}
                  aria-label="Sticker size"
                  onClick={() => setPopover((p) => (p === 'size' ? null : 'size'))}
                >
                  <i
                    className="annotate-pill__size"
                    style={{
                      width: STICKER_SIZES.find((s) => s.id === stickerSize)?.glyph,
                      height: STICKER_SIZES.find((s) => s.id === stickerSize)?.glyph
                    }}
                  />
                </button>
              </>
            ) : null}
          </AnnotatePillAccessory>
        </div>

        {tooltip ? (
          <div className="annotate-tooltip" style={{ left: tooltip.x }}>
            <span>{tooltip.label}</span>
            <em>{tooltip.shortcut}</em>
          </div>
        ) : null}

        {variant === 'window' && framePanelOpen ? (
          <aside className="annotate-more titlebar-no-drag" aria-label="Frame">
            <div className="annotate-more__header">
              <span className="annotate-more__title">Frame</span>
              <button type="button" className="annotate-icon-btn" title="Close" onClick={() => setFramePanelOpen(false)}>
                ›
              </button>
            </div>

            <div className="annotate-more__label">Background</div>
            <div className="annotate-more__swatches">
              {BACKGROUNDS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  title={b.label}
                  className={`annotate-swatch annotate-swatch--${b.id} ${bg === b.id ? 'is-selected' : ''}`}
                  onClick={() => setBg(b.id)}
                />
              ))}
            </div>

            <div className="annotate-more__row">
              <span className="annotate-more__label">Side by Side</span>
              <button
                type="button"
                role="switch"
                aria-checked={sideEnabled}
                className={`annotate-switch ${sideEnabled ? 'is-on' : ''}`}
                disabled={sideChoices !== null && sideChoices.length === 0}
                onClick={toggleSideBySide}
              >
                <span />
              </button>
            </div>

            {sideChoices === null ? (
              <div className="annotate-more__empty">Loading…</div>
            ) : sideChoices.length === 0 ? (
              <div className="annotate-more__empty">No previous screenshots</div>
            ) : (
              <>
                <div className="annotate-more__tiles">
                  {sideChoices.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.name}
                      className={`annotate-tile ${sideChoiceId === c.id ? 'is-selected' : ''}`}
                      style={{ backgroundImage: `url(${c.url})` }}
                      onClick={() => {
                        setSideChoiceId(c.id)
                        setSideEnabled(true)
                      }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="btn compact"
                  disabled={!sideEnabled}
                  onClick={() => setSideOrder((o) => (o === 'currentFirst' ? 'previousFirst' : 'currentFirst'))}
                >
                  Swap Order
                </button>
              </>
            )}
          </aside>
        ) : null}
      </div>
    )
  }
)
