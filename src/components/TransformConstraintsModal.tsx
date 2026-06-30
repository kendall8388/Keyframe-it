import { useStore } from '../store'
import { InfoDot } from './InfoDot'
import type { TransformProp } from '../types'

const PROPS: TransformProp[] = ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY']

/** Transform-constraints dock panel — map a source bone's properties onto a target bone's
 *  (cross-type, e.g. translate → rotate). Lives as a tab beside the Inspector. */
export function TransformPanel() {
  const cons = useStore((s) => s.doc.transformConstraints ?? [])
  const bones = useStore((s) => s.doc.bones)
  const mode = useStore((s) => s.mode)
  const add = useStore((s) => s.addTransformConstraint)
  const del = useStore((s) => s.deleteTransformConstraint)
  const update = useStore((s) => s.updateTransformConstraint)
  const addMap = useStore((s) => s.addTransformMapping)
  const updateMap = useStore((s) => s.updateTransformMapping)
  const delMap = useStore((s) => s.deleteTransformMapping)
  const keyMix = useStore((s) => s.keyTransformMix)
  const order = useStore((s) => s.doc.constraintOrder ?? (['transform', 'path', 'ik'] as const))
  const moveGroup = useStore((s) => s.moveConstraintGroup)
  const ikCount = useStore((s) => s.doc.ikConstraints?.length ?? 0)
  const pathCount = useStore((s) => s.doc.pathConstraints?.length ?? 0)
  const typesPresent = [cons.length > 0, pathCount > 0, ikCount > 0].filter(Boolean).length
  const groupLabel = (g: string) => (g === 'transform' ? '⇄ Transform' : g === 'path' ? '∿ Path' : '⛓ IK')

  return (
    <div className="panel tool-panel tc-panel">
      <div className="sliders-body">
        <div className="im-actions">
          <button className="mini" onClick={add} disabled={bones.length < 2}>＋ Add constraint</button>
          {bones.length < 2 && <span className="pmeta">Need at least 2 bones</span>}
          <InfoDot>
            Map a <b>source</b> bone's properties onto a <b>target</b> bone — even across types
            (translate → rotate / scale). Each row remaps the source's [in] range onto the target's [out] range.
          </InfoDot>
        </div>
        {typesPresent >= 2 && (
          <div className="tc-order">
            <div className="pmeta">Pass order (applied top-first) <InfoDot>The order constraint types are solved in. Matters when one type depends on another — e.g. put IK above Transform so a transform constraint reads the IK result.</InfoDot></div>
            {order.map((g, i) => (
              <div className="tc-order-row" key={g}>
                <span>{i + 1}. {groupLabel(g)}</span>
                <button className="mini" disabled={i === 0} onClick={() => moveGroup(g, -1)} title="Move up">↑</button>
                <button className="mini" disabled={i === order.length - 1} onClick={() => moveGroup(g, 1)} title="Move down">↓</button>
              </div>
            ))}
          </div>
        )}
        {cons.length === 0 ? (
          <div className="im-empty">No transform constraints yet.</div>
        ) : (
          cons.map((c) => (
            <div className="slider-card" key={c.id}>
              <div className="slider-card-h">
                <input className="slider-name" value={c.name} onChange={(e) => update(c.id, { name: e.target.value })} />
                <button className="mini danger" onClick={() => del(c.id)} title="Delete constraint">✕</button>
              </div>
              <label className="field"><span>source</span>
                <select value={c.sourceId} onChange={(e) => update(c.id, { sourceId: e.target.value })}>
                  {bones.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
                </select>
              </label>
              <label className="field"><span>target</span>
                <select value={c.targetId} onChange={(e) => update(c.id, { targetId: e.target.value })}>
                  {bones.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
                </select>
              </label>
              <label className="field"><span>mix</span>
                <input type="range" min={0} max={1} step={0.05} value={c.mix} onChange={(e) => update(c.id, { mix: +e.target.value })} />
                <span className="range-val">{Math.round(c.mix * 100)}%</span>
              </label>

              <div className="tc-opts">
                <label title="Read the source in local (parent-relative) space, else world space">
                  <input type="checkbox" checked={c.sourceLocal !== false} onChange={(e) => update(c.id, { sourceLocal: e.target.checked })} /> src local
                </label>
                <label title="Write the target in local space, else world space">
                  <input type="checkbox" checked={c.targetLocal !== false} onChange={(e) => update(c.id, { targetLocal: e.target.checked })} /> tgt local
                </label>
                <label title="Add the mapped value onto the target instead of blending toward it">
                  <input type="checkbox" checked={c.additive === true} onChange={(e) => update(c.id, { additive: e.target.checked })} /> additive
                </label>
                <label title="Clamp each mapped value to its out range">
                  <input type="checkbox" checked={c.clamp === true} onChange={(e) => update(c.id, { clamp: e.target.checked })} /> clamp
                </label>
              </div>

              <div className="tc-maps">
                <div className="ie-sec-h">Mappings <button className="mini" onClick={() => addMap(c.id)}>＋</button></div>
                {c.mappings.map((m, i) => (
                  <div className="tc-mapping" key={i}>
                    <div className="tc-mapping-h">
                      <select value={m.from} onChange={(e) => updateMap(c.id, i, { from: e.target.value as TransformProp })}>
                        {PROPS.map((p) => (<option key={p} value={p}>{p}</option>))}
                      </select>
                      <span className="tc-arrow">→</span>
                      <select value={m.to} onChange={(e) => updateMap(c.id, i, { to: e.target.value as TransformProp })}>
                        {PROPS.map((p) => (<option key={p} value={p}>{p}</option>))}
                      </select>
                      <button className="mini danger" onClick={() => delMap(c.id, i)} title="Remove mapping">✕</button>
                    </div>
                    <div className="tc-range">
                      <span>in</span>
                      <input type="number" value={m.inMin} onChange={(e) => updateMap(c.id, i, { inMin: +e.target.value })} title="source min" />
                      <input type="number" value={m.inMax} onChange={(e) => updateMap(c.id, i, { inMax: +e.target.value })} title="source max" />
                      <span>out</span>
                      <input type="number" value={m.outMin} onChange={(e) => updateMap(c.id, i, { outMin: +e.target.value })} title="target min" />
                      <input type="number" value={m.outMax} onChange={(e) => updateMap(c.id, i, { outMax: +e.target.value })} title="target max" />
                    </div>
                  </div>
                ))}
              </div>

              {mode === 'animate' && (
                <button className="mini wide" onClick={() => keyMix(c.id)} title="Key this constraint's mix at the playhead">
                  ◆ Key mix at playhead
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
