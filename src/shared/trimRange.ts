/** The part of a video to keep, in seconds. */

export interface TrimRange {
  start: number
  end: number
}

/** Shortest part a trim may leave. */
export const MIN_TRIM_SECONDS = 0.5

/** Move one end to `time`, keeping the ends in order and apart. */
export function moveTrimEnd(
  range: TrimRange,
  which: keyof TrimRange,
  time: number,
  duration: number
): TrimRange {
  const gap = Math.min(MIN_TRIM_SECONDS, duration)
  return which === 'start'
    ? { ...range, start: Math.max(0, Math.min(time, range.end - gap)) }
    : { ...range, end: Math.min(duration, Math.max(time, range.start + gap)) }
}

export function isWholeVideo(range: TrimRange, duration: number): boolean {
  return range.start < 0.05 && range.end > duration - 0.05
}

/** 75.32 becomes 1:15.3. */
export function formatTrimTime(seconds: number): string {
  const tenths = Math.max(0, Math.round(seconds * 10))
  const minutes = Math.floor(tenths / 600)
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}
