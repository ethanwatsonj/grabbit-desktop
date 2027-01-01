import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref
} from 'react'
import { isForOpenLayer } from '../design/openLayer'
import {
  formatTrimTime,
  isWholeVideo,
  moveTrimEnd,
  type TrimRange
} from '../../../shared/trimRange'
import { PauseIcon, PlayIcon } from '../design/Icons'
import type { MediaToolHandle } from './ImageCropper'

/** The open video, with a trim tool. Trimming saves over the video; main keeps the original. */
export function VideoTrimmer({
  ref,
  captureId,
  videoUrl,
  posterUrl,
  onSaved
}: {
  ref?: Ref<MediaToolHandle>
  captureId: string
  videoUrl: string
  posterUrl: string | null
  onSaved: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const [duration, setDuration] = useState(0)
  /** Null when not trimming. */
  const [range, setRange] = useState<TrimRange | null>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  /** The video whose first frame is in, so it has its real size. */
  const [shownUrl, setShownUrl] = useState<string | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const isFailed = failedUrl === videoUrl
  const isTrimming = range !== null
  const canSave = Boolean(range && !isWholeVideo(range, duration)) && !saving

  const seek = (to: number) => {
    if (videoRef.current) videoRef.current.currentTime = to
    setTime(to)
  }

  const begin = () => {
    if (!duration || range) return
    videoRef.current?.pause()
    setError(false)
    setRange({ start: 0, end: duration })
    setTime(videoRef.current?.currentTime ?? 0)
  }

  const cancel = () => {
    setError(false)
    setRange(null)
  }

  const togglePlay = () => {
    const video = videoRef.current
    if (!video || !range) return
    if (!video.paused) {
      video.pause()
      return
    }
    if (video.currentTime < range.start || video.currentTime >= range.end - 0.05) seek(range.start)
    void video.play().catch(() => undefined)
  }

  const save = async () => {
    if (!range || !canSave) return
    videoRef.current?.pause()
    setSaving(true)
    setError(false)
    const result = await window.grabbit
      .videoTrim(captureId, range.start, range.end)
      .catch(() => ({ ok: false }))
    setSaving(false)
    if (!result.ok) {
      setError(true)
      return
    }
    setRange(null)
    setDuration(0)
    onSaved()
  }

  // Follow the playhead, and stop at the end of the part that is kept.
  const end = range?.end
  useEffect(() => {
    if (!isTrimming || !playing) return
    let frame = 0
    const tick = () => {
      const video = videoRef.current
      if (video) {
        if (end !== undefined && video.currentTime >= end) {
          video.pause()
          video.currentTime = end
        }
        setTime(video.currentTime)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [isTrimming, playing, end])

  const actionsRef = useRef({ begin, cancel, save, togglePlay })
  actionsRef.current = { begin, cancel, save, togglePlay }
  useImperativeHandle(ref, () => ({ begin: () => actionsRef.current.begin() }), [])

  useEffect(() => {
    if (!isTrimming) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (e.defaultPrevented || isForOpenLayer(e) || target?.closest('input, textarea, [contenteditable]')) return
      const onButton = Boolean(target?.closest('button'))
      const action =
        e.key === 'Escape'
          ? 'cancel'
          : (e.metaKey && e.key.toLowerCase() === 's') || (e.key === 'Enter' && !onButton)
            ? 'save'
            : e.key === ' ' && !onButton
              ? 'togglePlay'
              : null
      if (!action) return
      e.preventDefault()
      void actionsRef.current[action]()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isTrimming])

  const moveEnd = (which: keyof TrimRange, to: number) => {
    if (!range || saving) return
    videoRef.current?.pause()
    const next = moveTrimEnd(range, which, to, duration)
    setRange(next)
    seek(next[which])
  }

  const timeAt = (clientX: number): number => {
    const box = trackRef.current?.getBoundingClientRect()
    if (!box || !box.width) return 0
    return Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * duration
  }

  const isHeld = (e: ReactPointerEvent<HTMLElement>) =>
    e.currentTarget.hasPointerCapture(e.pointerId)

  const percent = (seconds: number) => `${duration ? (seconds / duration) * 100 : 0}%`

  const handle = (which: keyof TrimRange, label: string) =>
    range ? (
      <div
        className={`trim-handle is-${which}`}
        style={{ left: percent(range[which]) }}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={range[which]}
        aria-valuetext={formatTrimTime(range[which])}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (isHeld(e)) moveEnd(which, timeAt(e.clientX))
        }}
        onKeyDown={(e: ReactKeyboardEvent) => {
          const step = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0
          if (!step) return
          e.preventDefault()
          moveEnd(which, range[which] + step)
        }}
      />
    ) : null

  return (
    <div className="media-tool titlebar-no-drag">
      <div className="media-tool__stage">
        <video
          ref={videoRef}
          src={videoUrl}
          preload="auto"
          // A poster gives the video its own small size until it plays, so it is only for
          // videos that can't be shown.
          poster={isFailed ? (posterUrl ?? undefined) : undefined}
          style={{ visibility: shownUrl === videoUrl || isFailed ? undefined : 'hidden' }}
          controls={!isTrimming}
          onLoadedData={() => setShownUrl(videoUrl)}
          onError={() => setFailedUrl(videoUrl)}
          onLoadedMetadata={(e) => {
            const seconds = e.currentTarget.duration
            setDuration(Number.isFinite(seconds) ? seconds : 0)
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      </div>

      {range ? (
        <div className="media-tool__bar">
          {error ? (
            <span className="media-tool__error" role="alert">
              Couldn’t trim this video. It hasn’t changed.
            </span>
          ) : null}
          <button
            type="button"
            className="btn-icon"
            aria-label={playing ? 'Pause' : 'Play'}
            disabled={saving}
            onClick={togglePlay}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <div
            className="trim-track"
            ref={trackRef}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              seek(timeAt(e.clientX))
            }}
            onPointerMove={(e) => {
              if (isHeld(e)) seek(timeAt(e.clientX))
            }}
          >
            <div
              className="trim-kept"
              style={{ left: percent(range.start), right: percent(duration - range.end) }}
            />
            <div className="trim-playhead" style={{ left: percent(time) }} />
            {handle('start', 'Start')}
            {handle('end', 'End')}
          </div>
          <span className="trim-time">
            {formatTrimTime(range.start)} – {formatTrimTime(range.end)}
          </span>
          <button type="button" className="btn compact" disabled={saving} onClick={cancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn compact primary"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
