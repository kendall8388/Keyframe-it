import { useMemo } from 'react'
import { useStore } from '../store'
import { findProblems, type Problem, type ProblemSeverity, type ProblemTarget } from '../engine/problems'

const ICON: Record<ProblemSeverity, string> = { error: '⛔', warning: '⚠️', info: 'ℹ️' }

/** Select the offending item so the user lands on it in the editor. */
function jumpTo(target: ProblemTarget) {
  const s = useStore.getState()
  switch (target.kind) {
    case 'bone':
      s.selectBone(target.id)
      break
    case 'slot':
      s.selectSlot(target.id)
      break
    case 'animation':
      s.setActiveAnimation(target.id)
      s.setMode('animate')
      break
    case 'image':
      s.setImagesOpen(true)
      break
  }
}

/** Problems list — every project warning/error with one-click fixes. Rendered inside the toolbar's
 *  Problems dropdown. `onJump` (optional) fires after the user clicks a row to jump to an item. */
export function ProblemsPanel({ onJump }: { onJump?: () => void } = {}) {
  const doc = useStore((s) => s.doc)
  const problems = useMemo(() => findProblems(doc), [doc])

  const counts = problems.reduce(
    (acc, p) => ((acc[p.severity] += 1), acc),
    { error: 0, warning: 0, info: 0 } as Record<ProblemSeverity, number>,
  )
  const safeCount = problems.filter((p) => p.fix && p.severity !== 'info' && !p.manualFix).length

  const fix = (p: Problem) => p.fix && useStore.getState().applyProblemFix(p.fix)

  return (
    <div className="panel problems-panel">
      <div className="pp-head">
        <span>
          ⚠ Problems{' '}
          {problems.length > 0 && (
            <span className="pp-counts">
              {counts.error > 0 && <b className="err">{counts.error}</b>}
              {counts.warning > 0 && <b className="warn">{counts.warning}</b>}
              {counts.info > 0 && <b className="info">{counts.info}</b>}
            </span>
          )}
        </span>
        <div className="pp-head-actions">
          {safeCount > 0 && (
            <button
              className="accent"
              title="Apply every safe fix (errors + integrity warnings) at once"
              onClick={() => useStore.getState().fixAllSafeProblems()}
            >
              ✓ Fix all safe ({safeCount})
            </button>
          )}
        </div>
      </div>

      <div className="pp-body">
        {problems.length === 0 ? (
          <div className="pp-empty">✓ No problems found — your project is clean.</div>
        ) : (
          problems.map((p) => (
            <div
              key={p.id}
              className={`pp-row ${p.severity}`}
              onClick={() => { jumpTo(p.target); if (p.target.kind !== 'none') onJump?.() }}
              title={p.target.kind !== 'none' ? 'Click to jump to this item' : undefined}
            >
              <span className="pp-icon">{ICON[p.severity]}</span>
              <div className="pp-text">
                <div className="pp-title">{p.title}</div>
                <div className="pp-detail">{p.detail}</div>
              </div>
              {p.fix && (
                <button
                  className="pp-fix"
                  onClick={(e) => {
                    e.stopPropagation()
                    fix(p)
                  }}
                >
                  {p.fixLabel ?? 'Fix'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
