import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const INFO_W = 230 // px width of the info popover

/** A small ⓘ that reveals long help text on hover/focus — keeps descriptions out of the
 *  way to save vertical space in cramped panels. The popover is portalled to <body> with
 *  fixed positioning so a scrolling/overflow-clipped panel can't cut it off. */
export function InfoDot({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ x: number; top?: number; bottom?: number } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // open to the left of the icon (panels sit at the right/bottom edge), clamped to the viewport
    const x = Math.max(8, Math.min(r.right - INFO_W, window.innerWidth - INFO_W - 8))
    // flip above the icon when there isn't room below (e.g. the bottom-docked graph)
    if (window.innerHeight - r.bottom < 170) setPos({ x, bottom: window.innerHeight - r.top + 6 })
    else setPos({ x, top: r.bottom + 6 })
  }
  const hide = () => setPos(null)
  return (
    <span
      ref={ref}
      className="info-dot"
      tabIndex={0}
      role="note"
      aria-label="More info"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      i
      {pos &&
        createPortal(
          <span className="info-pop" style={{ left: pos.x, top: pos.top, bottom: pos.bottom, width: INFO_W }}>
            {children}
          </span>,
          document.body,
        )}
    </span>
  )
}
