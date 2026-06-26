import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { findProblems } from '../engine/problems'
import { ProblemsPanel } from './ProblemsPanel'

// A warning triangle (issues) / check circle (clean) — monochrome, follows currentColor so the
// button can tint it by severity.
const WARN = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M12 2 1 21h22L12 2Zm0 4.5L19.5 19h-15L12 6.5ZM11 10v5h2v-5h-2Zm0 6v2h2v-2h-2Z" />
  </svg>
)
const OK = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.3 14.3-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z" />
  </svg>
)

/**
 * Project Problems as a toolbar dropdown (was a dock panel). The button's icon is tinted by the
 * worst severity — red on errors, amber on warnings, muted when clean — so issues are visible at a
 * glance without opening it. Clicking opens the full problems list with one-click fixes.
 */
export function ProblemsMenu() {
  const doc = useStore((s) => s.doc)
  const problems = useMemo(() => findProblems(doc), [doc])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  const errors = problems.filter((p) => p.severity === 'error').length
  const warnings = problems.filter((p) => p.severity === 'warning').length
  const tone = errors ? 'error' : warnings ? 'warn' : 'ok'
  const title =
    problems.length === 0
      ? 'Problems — none found, project is clean'
      : `Problems — ${errors ? `${errors} error${errors === 1 ? '' : 's'}` : ''}${errors && warnings ? ', ' : ''}${warnings ? `${warnings} warning${warnings === 1 ? '' : 's'}` : ''}`

  return (
    <div className="menu" ref={ref}>
      <button
        className={'menu-btn tb-problems ' + tone + (open ? ' on' : '')}
        title={title}
        onClick={() => setOpen((o) => !o)}
      >
        {tone === 'ok' ? OK : WARN}
        {problems.length > 0 && <span className="tb-prob-count">{problems.length}</span>}
      </button>
      {open && (
        <div className="menu-pop right problems-pop">
          <ProblemsPanel onJump={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
