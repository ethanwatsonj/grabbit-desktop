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

/** Text styles from global.css, used as `font: var(--<name>)`. Figma has the same names. */
export const TYPE_STYLES = [
  'body-base',
  'body-sm',
  'label-base',
  'label-sm',
  'heading-xl',
  'heading-lg'
] as const

export type TypeStyle = (typeof TYPE_STYLES)[number]

/** Shadows from global.css, used as `box-shadow: var(--<name>)`. Figma has the same names. */
export const SHADOWS = ['shadow-xs', 'shadow-md'] as const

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
