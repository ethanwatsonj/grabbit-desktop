/**
 * DesignTokens — ported from archive/swiftui DesignTokens.swift
 * Prefer CSS vars in styles; use these constants for JS-driven UI (kitchen sink).
 */

export const Radius = {
  sm: 2,
  md: 4,
  lg: 6,
  xl: 12
} as const

export const Spacing = {
  xxs: 2,
  xs: 4,
  xsPlus: 6,
  sm: 8,
  smPlus: 10,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32
} as const

/** Tailwind's hue names and steps. Values live in global.css as --color-<hue>-<step>. */
export const PALETTE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const

export const PALETTE_HUES = [
  'neutral',
  'blue',
  'red',
  'orange',
  'yellow',
  'green',
  'sky',
  'purple',
  'pink'
] as const

export type PaletteHue = (typeof PALETTE_HUES)[number]

export const Typography = {
  caption: { size: 13, weight: 400, label: 'Geist Regular' },
  label: { size: 14, weight: 500, label: 'Geist Medium' },
  body: { size: 14, weight: 500, label: 'Geist Medium' },
  bodyEmphasized: { size: 14, weight: 600, label: 'Geist Semibold' },
  title: { size: 14, weight: 600, label: 'Geist Semibold' },
  windowTitle: { size: 12, weight: 600, label: 'Geist Semibold' },
  panelTitle: { size: 18, weight: 600, label: 'Geist Semibold' }
} as const

export type TypeStyle = keyof typeof Typography

export const Elevation = {
  panel: { opacity: 0.18, radius: 6, y: 1 },
  panelRaised: { opacity: 0.45, radius: 10, y: 2 },
  subtle: { opacity: 0.06, radius: 2, y: 1 }
} as const

/** Semantic colors from global.css, in the same order. Each is --color-<name>. */
export const SEMANTIC_COLORS = [
  {
    group: 'Surfaces',
    names: ['background', 'sidebar', 'card', 'muted', 'secondary', 'accent', 'sidebar-accent']
  },
  {
    group: 'Text and icons',
    names: ['foreground', 'muted-foreground', 'subtle-foreground']
  },
  {
    group: 'Border',
    names: ['border']
  },
  {
    group: 'Meaning',
    names: ['primary', 'primary-foreground', 'destructive', 'success', 'warning']
  }
] as const
