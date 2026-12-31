/** Crop geometry, in pixels of the full picture. */

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Size {
  w: number
  h: number
}

/** Edges a handle drags: `nw` is the top left corner, `e` the right edge. */
export const CROP_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type CropHandle = (typeof CROP_HANDLES)[number]

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

/** Drag one handle by dx, dy. The other edges stay, and the crop stays inside the picture. */
export function resizeCrop(
  from: Rect,
  handle: CropHandle,
  dx: number,
  dy: number,
  picture: Size,
  minSize: number
): Rect {
  const minW = Math.min(minSize, from.w)
  const minH = Math.min(minSize, from.h)
  let left = from.x
  let top = from.y
  let right = from.x + from.w
  let bottom = from.y + from.h
  if (handle.includes('w')) left = clamp(left + dx, 0, right - minW)
  if (handle.includes('e')) right = clamp(right + dx, left + minW, picture.w)
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - minH)
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + minH, picture.h)
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export function moveCrop(from: Rect, dx: number, dy: number, picture: Size): Rect {
  return {
    ...from,
    x: clamp(from.x + dx, 0, picture.w - from.w),
    y: clamp(from.y + dy, 0, picture.h - from.h)
  }
}

/** Whole pixels, so saving doesn't blur the edges. */
export function roundCrop(crop: Rect, picture: Size): Rect {
  const x = clamp(Math.round(crop.x), 0, picture.w - 1)
  const y = clamp(Math.round(crop.y), 0, picture.h - 1)
  return {
    x,
    y,
    w: clamp(Math.round(crop.x + crop.w) - x, 1, picture.w - x),
    h: clamp(Math.round(crop.y + crop.h) - y, 1, picture.h - y)
  }
}

export function isWholePicture(crop: Rect, picture: Size): boolean {
  const { x, y, w, h } = roundCrop(crop, picture)
  return x === 0 && y === 0 && w === picture.w && h === picture.h
}
