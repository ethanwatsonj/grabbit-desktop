import { useEffect, useRef, useState } from 'react'
import type { AnnotatePayload, CaptureRecord } from '../../../shared/types'
import { CopyIcon } from '../design/Icons'
import {
  ScreenshotAnnotator,
  type ScreenshotAnnotatorHandle
} from './ScreenshotAnnotator'

/**
 * Screenshot annotate window — titlebar (title + Copy + Open in Grabbit + Ship It)
 * around the shared annotation canvas. Ship It = bake + clipboard + close.
 */

function baseName(p: string) {
  const file = p.split(/[\\/]/).pop() || ''
  const dot = file.lastIndexOf('.')
  return dot > 0 ? file.slice(0, dot) : file
}

export function AnnotatePage() {
  const annotatorRef = useRef<ScreenshotAnnotatorHandle>(null)
  const [captureId, setCaptureId] = useState('')
  const [title, setTitle] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)

  useEffect(() => {
    ;(async () => {
      const p = (await window.grabbit.getRoutePayload()) as AnnotatePayload | null
      if (!p) return
      setCaptureId(p.captureId)
      setTitle(baseName(p.path) || 'Untitled')
      const rec = (await window.grabbit.historyGet(p.captureId)) as CaptureRecord | undefined
      if (rec?.displayName) setTitle(rec.displayName)
      if (p.path) {
        const raw = await window.grabbit.readFileDataUrl(p.path, {
          allowDownload: true,
          fullResolution: true
        })
        setImageUrl(typeof raw === 'string' ? raw : null)
      }
    })()
  }, [])

  const showToast = (message: string) => {
    setToast(message)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 1600)
  }

  const flattenSave = async (copy = true): Promise<boolean> => {
    return (await annotatorRef.current?.save({ copy })) ?? false
  }

  const onCopy = async () => {
    const ok = await flattenSave(true)
    showToast(ok ? 'Copied to clipboard' : 'Couldn’t copy')
  }

  const onOpenInGrabbit = async () => {
    if (annotatorRef.current?.hasPendingEdits() && !(await flattenSave(true))) {
      showToast('Couldn’t save')
      return
    }
    await window.grabbit.libraryShow()
    window.close()
  }

  /** Primary CTA: bake annotations, copy to clipboard, close — export / done. */
  const onShipIt = async () => {
    const ok = await flattenSave(true)
    if (!ok) {
      showToast('Couldn’t ship')
      return
    }
    window.close()
  }

  const onEscape = async () => {
    await flattenSave(true)
    window.close()
  }

  const beginRename = () => {
    setRenameDraft(title)
    setRenaming(true)
  }

  const commitRename = async () => {
    setRenaming(false)
    const next = renameDraft.trim()
    if (!next || next === title || !captureId) return
    const rec = (await window.grabbit.historyRename(captureId, next)) as CaptureRecord | null
    if (rec) {
      setCaptureId(rec.id)
      setTitle(rec.displayName || next)
    }
  }

  return (
    <div className="app-surface annotate-page">
      <div className="annotate-titlebar titlebar-drag">
        <div className="annotate-titlebar__title titlebar-no-drag">
          {renaming ? (
            <input
              className="annotate-titlebar__input"
              autoFocus
              spellCheck={false}
              value={renameDraft}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  setRenameDraft(title)
                  setRenaming(false)
                }
              }}
            />
          ) : (
            <button
              type="button"
              className="annotate-titlebar__name"
              title="Rename"
              onClick={beginRename}
            >
              {title || 'Untitled'}
            </button>
          )}
        </div>
        <div className="annotate-titlebar__actions titlebar-no-drag">
          <button
            type="button"
            className="annotate-icon-btn"
            title="Copy"
            onClick={() => void onCopy()}
          >
            <CopyIcon />
          </button>
          <button type="button" className="annotate-text-btn" onClick={() => void onOpenInGrabbit()}>
            Open in Grabbit
          </button>
          <button
            type="button"
            className="btn compact primary annotate-ship"
            title="Bake, copy, and close"
            onClick={() => void onShipIt()}
          >
            Ship It
          </button>
        </div>
      </div>

      <ScreenshotAnnotator
        ref={annotatorRef}
        captureId={captureId}
        imageUrl={imageUrl}
        variant="window"
        copyOnSave
        onEscape={onEscape}
      />
      {toast ? <div className="annotate-toast annotate-toast--page">{toast}</div> : null}
    </div>
  )
}
