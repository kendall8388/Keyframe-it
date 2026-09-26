import { useEffect, useMemo, useRef, useState } from 'react'
import { useDialogFocus } from './useDialogFocus'
import { useStore } from '../store'
import { PARTS, PART_LABELS, PRESETS, detectRoles, presetAvailability, type Part, type RoleMap } from '../motionPresets'
import { addPresetClip, rememberRoles, rolesFor } from '../presetActions'
import { trackEvent } from '../metrics'

/** Ready-made moves for any rig: pick one and it becomes a normal, editable clip. */
export function MotionPresetsModal() {
  const open = useStore((s) => s.presetsOpen)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog, open)
  const doc = useStore((s) => s.doc)
  const projectId = useStore((s) => s.projectId)
  const [roles, setRoles] = useState<RoleMap>({})
  const [facing, setFacing] = useState<1 | -1>(1)
  const [strength, setStrength] = useState(1)
  const [speed, setSpeed] = useState(1)
  const [error, setError] = useState('')
  const [showBones, setShowBones] = useState(false)

  useEffect(() => { if (open) { setRoles(rolesFor(projectId)); setError('') } }, [open, projectId])
  const bones = useMemo(() => doc.bones.filter((b) => b.parentId !== null).map((b) => ({ id: b.id, name: b.name })).sort((a, b) => a.name.localeCompare(b.name)), [doc.bones])
  if (!open) return null
  const close = () => useStore.getState().setPresetsOpen(false)
  const found = PARTS.filter((p) => roles[p]).length + (roles.tail?.length ? 1 : 0)

  const setRole = (part: Part, id: string) => {
    const next = { ...roles }
    if (id) next[part] = id
    else delete next[part]
    setRoles(next)
    rememberRoles(projectId, next)
  }
  const apply = (id: string) => {
    setError('')
    try {
      const anim = addPresetClip(id, { facing, strength, speed, roles })
      trackEvent('motion_preset_added', { preset: id })
      useStore.getState().pushToast(`Added the “${anim.name}” clip. Every pose is a normal keyframe, so tweak away.`, 'info')
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} className="modal presets-modal" role="dialog" aria-labelledby="presets-title" aria-modal="true" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close() }}>
        <div className="modal-head">
          <span id="presets-title">🎬 Motion presets</span>
          <button className="ob-x" aria-label="Close motion presets" onClick={close}>✕</button>
        </div>
        <div className="presets-body">
          <p className="hint">Pick a move and it's added to your rig as a new clip. It's all ordinary keyframes, so you can tweak any pose afterwards.</p>
          <div className="presets-options">
            <div className="seg" role="group" aria-label="Character faces">
              <span>Faces</span>
              <button className={facing === 1 ? 'on' : ''} aria-pressed={facing === 1} onClick={() => setFacing(1)}>Right →</button>
              <button className={facing === -1 ? 'on' : ''} aria-pressed={facing === -1} onClick={() => setFacing(-1)}>← Left</button>
            </div>
            <label className="field inline">
              <span>Strength</span>
              <input type="range" min={0.4} max={1.6} step={0.1} value={strength} onChange={(e) => setStrength(+e.target.value)} aria-valuetext={`${Math.round(strength * 100)}%`} />
              <b>{Math.round(strength * 100)}%</b>
            </label>
            <label className="field inline">
              <span>Speed</span>
              <input type="range" min={0.5} max={2} step={0.1} value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-valuetext={`${speed.toFixed(1)}×`} />
              <b>{speed.toFixed(1)}×</b>
            </label>
          </div>
          <div className="presets-grid">
            {PRESETS.map((p) => {
              const a = presetAvailability(doc, p, roles)
              return (
                <button key={p.id} className="preset-card" disabled={!a.ok} onClick={() => apply(p.id)} title={a.ok ? `${p.description} · ${(p.duration / speed).toFixed(2)} s${p.loop ? ', loops' : ''}` : a.reason}>
                  <span className="preset-icon" aria-hidden="true">{p.icon}</span>
                  <b>{p.name}</b>
                  <i>{a.ok ? p.description : a.reason}</i>
                </button>
              )
            })}
          </div>
          {error && <p className="welcome-error" role="alert">{error}</p>}
          <div className="presets-bones">
            <button className="linkish" aria-expanded={showBones} onClick={() => setShowBones(!showBones)}>
              {showBones ? '▾' : '▸'} Bones used ({found} found from their names)
            </button>
            {showBones && (
              <>
                <p className="hint">Near = the side drawn in front. If a move bends the wrong bone, pick the right one here.</p>
                <div className="presets-map">
                  {PARTS.map((part) => (
                    <label key={part} className="field inline">
                      <span>{PART_LABELS[part]}</span>
                      <select value={roles[part] ?? ''} onChange={(e) => setRole(part, e.target.value)}>
                        <option value="">— none —</option>
                        {bones.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <button className="mini" onClick={() => { const r = detectRoles(doc); setRoles(r); rememberRoles(projectId, r) }}>Detect again</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
