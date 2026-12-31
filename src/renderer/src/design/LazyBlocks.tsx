/** Long lists: only what is near the visible part is really there. */
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

const BLOCK_SIZE = 50
/** How far outside the visible part to keep things ready. */
const MARGIN = '800px 0px'

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

/** Whether `ref` is in or close to the visible part of the list it scrolls in. */
export function useIsNear(
  ref: RefObject<HTMLElement | null>,
  onLeave?: (height: number) => void
): boolean {
  const [isNear, setIsNear] = useState(false)
  const onLeaveRef = useRef(onLeave)
  onLeaveRef.current = onLeave
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(
      (changes) => {
        const { isIntersecting, boundingClientRect } = changes[changes.length - 1]
        if (!isIntersecting) onLeaveRef.current?.(boundingClientRect.height)
        setIsNear(isIntersecting)
      },
      { root: scrollParent(el), rootMargin: MARGIN }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return isNear
}

function Block({
  count,
  rowHeight,
  isPinned,
  children
}: {
  count: number
  rowHeight: number
  isPinned: boolean
  children: () => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const measured = useRef<{ count: number; height: number } | null>(null)
  const isNear = useIsNear(ref, (height) => {
    // Zero when the whole list is hidden.
    if (height > 0) measured.current = { count, height }
  })
  const isShown = isNear || isPinned
  const height = measured.current?.count === count ? measured.current.height : count * rowHeight
  return (
    <div ref={ref} style={isShown ? undefined : { height }}>
      {isShown ? children() : null}
    </div>
  )
}

/** Renders `items` in blocks. The first block is always there, so short lists are plain lists. */
export function LazyBlocks<T extends { id: string }>({
  items,
  rowHeight,
  pinnedId,
  children
}: {
  items: T[]
  /** About how tall one row is, for blocks that were never shown. */
  rowHeight: number
  /** Always there, so that it can be scrolled to from anywhere. */
  pinnedId?: string | null
  children: (item: T) => ReactNode
}) {
  const rows = (from: number) =>
    items
      .slice(from, from + BLOCK_SIZE)
      .map((item) => <Fragment key={item.id}>{children(item)}</Fragment>)
  const pinnedAt = pinnedId ? items.findIndex((item) => item.id === pinnedId) : -1
  const blocks: ReactNode[] = []
  for (let from = BLOCK_SIZE; from < items.length; from += BLOCK_SIZE) {
    blocks.push(
      <Block
        key={from}
        count={Math.min(BLOCK_SIZE, items.length - from)}
        rowHeight={rowHeight}
        isPinned={pinnedAt >= from && pinnedAt < from + BLOCK_SIZE}
      >
        {() => rows(from)}
      </Block>
    )
  }
  return (
    <>
      {rows(0)}
      {blocks}
    </>
  )
}
