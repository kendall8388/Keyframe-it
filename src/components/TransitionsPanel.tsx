import { useStore } from '../store'

/**
 * Animation transition (mix) times: how long to crossfade when switching from one clip to another.
 * Spine keeps these at runtime (AnimationStateData), not in the skeleton file — so they're applied
 * by the exported players (Keyframe .html + the pixi-spine test page) and shipped as a copy-paste
 * snippet in the bundle README for your stake-engine integration.
 */
export function TransitionsPanel() {
  const anims = useStore((s) => s.doc.animations)
  const mixDefault = useStore((s) => s.doc.mixDefault ?? 0)
  const mixes = useStore((s) => s.doc.mixes ?? [])
  const setMixDefault = useStore((s) => s.setMixDefault)
  const setMix = useStore((s) => s.setMix)
  const removeMix = useStore((s) => s.removeMix)

  const nameOf = (id: string) => anims.find((a) => a.id === id)?.name ?? '(deleted)'

  const addOverride = () => {
    if (anims.length < 2) return
    // pick the first from→to pair not already overridden
    for (const f of anims) for (const t of anims) {
      if (f.id === t.id) continue
      if (!mixes.some((m) => m.from === f.id && m.to === t.id)) {
        setMix(f.id, t.id, mixDefault || 0.2)
        return
      }
    }
  }

  return (
    <div className="panel tool-panel transitions-panel">
      <div className="hint">
        Crossfade time when switching clips. These are <b>runtime</b> mix times (Spine
        <code> AnimationStateData</code>) — applied by exported players and included as a snippet in
        the bundle README.
      </div>

      <label className="field trans-default">
        <span>Default mix (s)</span>
        <input
          type="number" min={0} step={0.05} value={mixDefault}
          onChange={(e) => setMixDefault(Math.max(0, parseFloat(e.target.value) || 0))}
        />
      </label>

      <div className="trans-list-head">Per-pair overrides</div>
      {mixes.length === 0 ? (
        <div className="poser-empty">No overrides — every switch uses the default.</div>
      ) : (
        <ul className="trans-list">
          {mixes.map((m, i) => (
            <li key={i} className="trans-row">
              <select value={m.from} onChange={(e) => { removeMix(m.from, m.to); setMix(e.target.value, m.to, m.duration) }}>
                {anims.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <span className="trans-arrow">→</span>
              <select value={m.to} onChange={(e) => { removeMix(m.from, m.to); setMix(m.from, e.target.value, m.duration) }}>
                {anims.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <input
                className="trans-dur" type="number" min={0} step={0.05} value={m.duration}
                onChange={(e) => setMix(m.from, m.to, Math.max(0, parseFloat(e.target.value) || 0))}
                title={`Crossfade ${nameOf(m.from)} → ${nameOf(m.to)}`}
              />
              <button className="mini danger" onClick={() => removeMix(m.from, m.to)}>✕</button>
            </li>
          ))}
        </ul>
      )}

      <button className="mini accent trans-add" disabled={anims.length < 2} onClick={addOverride}>
        ＋ Add transition
      </button>
      {anims.length < 2 && <div className="export-status">Add at least two animations to define transitions.</div>}
    </div>
  )
}
