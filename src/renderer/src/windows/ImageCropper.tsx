import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref
} from 'react'
import { isForOpenLayer } from '../design/openLayer'
import {
  CROP_HANDLES,
  isWholePicture,
  moveCrop,
  resizeCrop,
  roundCrop,
  type CropHandle,
  type Rect,
  type Size
} from '../../../shared/cropRect'

/** Starts crop or trim on the open file, from the preview's menu. */
export interface MediaToolHandle {
  begin: () => void
}

/** Smallest crop, in points on screen. */
const MIN_CROP = 20

/** The open picture, with a crop tool. Cropping saves over the picture; main keeps the original. */
export function ImageCropper({
  ref,
  captureId,
  imageUrl,
  onSaved
}: {
  ref?: Ref<MediaToolHandle>
  captureId: string
  imageUrl: string
  onSaved: () => void
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const [stage, setStage] = useState<Size | null>(null)
  const [picture, setPicture] = useState<Size | null>(null)
  /** Null when not cropping. */
  const [crop, setCrop] = useState<Rect | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const dragRef = useRef<{ handle: CropHandle | 'move'; from: Rect; x: number; y: number } | null>(
    null
  )

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const scale =
    picture && stage ? Math.min(1, stage.w / picture.w, stage.h / picture.h) : 0
  const canSave = Boolean(crop && picture && !isWholePicture(crop, picture)) && !saving

  const begin = () => {
    if (!picture || crop) return
    setError(false)
    setCrop({ x: 0, y: 0, ...picture })
  }

  const cancel = () => {
    dragRef.current = null
    setError(false)
    setCrop(null)
  }

  const save = async () => {
    const image = imageRef.current
    if (!crop || !picture || !image || !canSave) return
    const { x, y, w, h } = roundCrop(crop, picture)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')?.drawImage(image, x, y, w, h, 0, 0, w, h)
    setSaving(true)
    setError(false)
    const saved = await window.grabbit
      .imageSaveCrop(captureId, canvas.toDataURL('image/png'))
      .catch(() => false)
    setSaving(false)
    if (!saved) {
      setError(true)
      return
    }
    setCrop(null)
    onSaved()
  }

  const actionsRef = useRef({ begin, cancel, save })
  actionsRef.current = { begin, cancel, save }
  const isCropping = crop !== null
  useImperativeHandle(ref, () => ({ begin: () => actionsRef.current.begin() }), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (e.defaultPrevented || isForOpenLayer(e) || target?.closest('input, textarea, [contenteditable]')) return
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey
      const key = e.key.toLowerCase()
      const action =
        !isCropping && plain && key === 'c'
          ? 'begin'
          : isCropping && plain && key === 'escape'
            ? 'cancel'
            : isCropping && ((e.metaKey && key === 's') || (key === 'enter' && !target?.closest('button')))
              ? 'save'
              : null
      if (!action) return
      e.preventDefault()
      void actionsRef.current[action]()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isCropping])

  const startDrag = (e: ReactPointerEvent<HTMLElement>, handle: CropHandle | 'move') => {
    if (e.button !== 0 || !crop || saving) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { handle, from: crop, x: e.clientX, y: e.clientY }
  }

  const onDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag || !picture) return
    const dx = (e.clientX - drag.x) / scale
    const dy = (e.clientY - drag.y) / scale
    setCrop(
      drag.handle === 'move'
        ? moveCrop(drag.from, dx, dy, picture)
        : resizeCrop(drag.from, drag.handle, dx, dy, picture, MIN_CROP / scale)
    )
  }

  const endDrag = () => {
    dragRef.current = null
  }

  return (
    <div className="media-tool titlebar-no-drag">
      <div className="media-tool__stage" ref={stageRef}>
        <div
          className="crop-picture"
          style={picture ? { width: picture.w * scale, height: picture.h * scale } : undefined}
        >
          <img
            ref={imageRef}
            src={imageUrl}
            alt=""
            draggable={false}
            onLoad={(e) =>
              setPicture({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
          />
          {crop ? (
            <div className="crop-layer">
              <div
                className="crop-box"
                style={{
                  left: crop.x * scale,
                  top: crop.y * scale,
                  width: crop.w * scale,
                  height: crop.h * scale
                }}
                onPointerDown={(e) => startDrag(e, 'move')}
                onPointerMove={onDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {CROP_HANDLES.map((handle) => (
                  <span
                    key={handle}
                    className={`crop-handle is-${handle}`}
                    onPointerDown={(e) => startDrag(e, handle)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {crop ? (
        <div className="media-tool__bar">
          {error ? (
            <span className="media-tool__error" role="alert">
              Couldn’t save the crop.
            </span>
          ) : null}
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
