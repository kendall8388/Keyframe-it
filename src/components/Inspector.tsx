import { useRef, useState, type ReactNode } from 'react'
import { useStore, resolveImageId } from '../store'
import { meshForImage, resolveAttachment, resolveColor, resolveDarkColor, resolveLocals, WHITE } from '../engine/pose'
import type { Easing, SlotColor } from '../types'
import { DEFAULT_SPRING, DEFAULT_WIND } from '../engine/physics'
import { fileToAsset } from '../engine/imageCache'
import { InfoDot } from './InfoDot'
import type { Transform } from '../types'

// ---- math in numeric fields ----
// Evaluate a math expression entered in a numeric field. Returns null on anything invalid
// (the field then reverts). Supports `v`/`value` = current value, `+= -= *= /=` prefixes,
// constants, and a small allow-listed set of functions — NO access to globals.
const EXPR_FNS: Record<string, (...a: number[]) => number> = {
  clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
  random: (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)),
  min: Math.min, max: Math.max, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  abs: Math.abs, sqrt: Math.sqrt, sign: Math.sign, pow: Math.pow, hypot: Math.hypot,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2,
  deg: (r) => (r * 180) / Math.PI, rad: (d) => (d * Math.PI) / 180,
}
export function evalExpr(raw: string, current: number, vars?: Record<string, number>): number | null {
  let s = raw.trim()
  if (!s) return null
  const pm = s.match(/^([+\-*/])=\s*(.*)$/) // += -= *= /= prefix → apply to current
  const prefix = pm ? pm[1] : null
  if (pm) s = pm[2]
  if (!/^[0-9.eE+\-*/%(),\s a-zA-Z_]+$/.test(s)) return null
  const scope: Record<string, number | ((...a: number[]) => number)> = {
    v: current, value: current, pi: Math.PI, e: Math.E, ...EXPR_FNS, ...(vars ?? {}),
  }
  // reject any identifier that isn't in scope (blocks window/fetch/etc.); skip the `e` inside numbers like 1e3
  const idents = s.match(/(?<![\d.])[a-zA-Z_]\w*/g) ?? []
  for (const id of idents) if (!(id in scope)) return null
  try {
    const keys = Object.keys(scope)
    // eslint-disable-next-line no-new-func
    const fn = new Function(...keys, `"use strict"; return (${s});`)
    let r = fn(...keys.map((k) => scope[k]))
    if (typeof r !== 'number' || !Number.isFinite(r)) return null
    if (prefix === '+') r = current + r
    else if (prefix === '-') r = current - r
    else if (prefix === '*') r = current * r
    else if (prefix === '/') r = current / r
    return r
  } catch {
    return null
  }
}

/** A small inline amber warning chip for contextual issues in the Inspector. */
/** Batch transform adjust for a multi-selection of parts: deltas applied to every part's
 * image offset in one undoable step. Group MOVE also works directly on the canvas — drag
 * any selected part. */
function BatchNudge({ ids }: { ids: string[] }) {
  const nudgeSlots = useStore((s) => s.nudgeSlots)
  const [dx, setDx] = useState(0)
  const [dy, setDy] = useState(0)
  const [drot, setDrot] = useState(0)
  const [scale, setScale] = useState(1)
  return (
    <div className="batch-mesh">
      <div className="batch-mesh-h">⇱ {ids.length} parts selected — adjust all</div>
      <div className="hint">Drag any selected part on the canvas to move them together. Shift-click parts (or Shift-drag empty space) to change the selection.</div>
      <div className="row">
        <label className="field inline" title="Move every selected part by this many px (its own local x)"><span>Δx</span>
          <input type="number" value={dx} onChange={(e) => setDx(+e.target.value || 0)} /></label>
        <label className="field inline" title="Move every selected part by this many px (its own local y)"><span>Δy</span>
          <input type="number" value={dy} onChange={(e) => setDy(+e.target.value || 0)} /></label>
      </div>
      <div className="row">
        <label className="field inline" title="Rotate every selected part's image by this many degrees"><span>Δ°</span>
          <input type="number" value={drot} onChange={(e) => setDrot(+e.target.value || 0)} /></label>
        <label className="field inline" title="Scale every selected part's image by this factor (1 = unchanged)"><span>×</span>
          <input type="number" step={0.05} value={scale} onChange={(e) => setScale(+e.target.value || 1)} /></label>
      </div>
      <div className="row">
        <button className="mini accent" disabled={!dx && !dy && !drot && scale === 1}
          onClick={() => nudgeSlots(ids, { dx, dy, drot, dscale: scale })}
          title="Apply the deltas above to every selected part (one undo step)">Apply to all</button>
        <button className="mini" onClick={() => { setDx(0); setDy(0); setDrot(0); setScale(1) }}>reset</button>
      </div>
    </div>
  )
}

function Warn({ children }: { children: ReactNode }) {
  return <div className="warn-chip">⚠ {children}</div>
}

function Num({
  label,
  value,
  step = 1,
  onChange,
  vars,
}: {
  label: string
  value: number
  step?: number
  onChange: (v: number) => void
  vars?: Record<string, number>
}) {
  const [text, setText] = useState<string | null>(null) // editing buffer; null = display the live value
  const [bad, setBad] = useState(false)
  const shown = text ?? (Number.isFinite(value) ? String(+value.toFixed(3)) : '0')
  const commit = (el: HTMLInputElement) => {
    if (text == null) return
    const r = evalExpr(text, value, vars)
    if (r == null) { setBad(true); setText(null); return }
    onChange(r); setText(null); setBad(false)
    void el
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        className={bad ? 'num-bad' : undefined}
        value={shown}
        step={step}
        title="Accepts math: e.g. v*2, +=5, clamp(v,0,90), boneLength/2"
        onFocus={(e) => { setText(String(Number.isFinite(value) ? +value.toFixed(3) : 0)); const el = e.currentTarget; requestAnimationFrame(() => el.select()) }}
        onChange={(e) => { setText(e.target.value); setBad(false) }}
        onBlur={(e) => commit(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(e.currentTarget); e.currentTarget.blur() }
          else if (e.key === 'Escape') { setText(null); setBad(false); e.currentTarget.blur() }
        }}
      />
    </label>
  )
}

export function Inspector() {
  const doc = useStore((s) => s.doc)
  const mode = useStore((s) => s.mode)
  const playhead = useStore((s) => s.playhead)
  const activeAnimationId = useStore((s) => s.activeAnimationId)
  const selectedBoneId = useStore((s) => s.selectedBoneId)
  const selectedSlotId = useStore((s) => s.selectedSlotId)
  const applyTransformEdit = useStore((s) => s.applyTransformEdit)
  const setBoneSpring = useStore((s) => s.setBoneSpring)
  const setBoneInherit = useStore((s) => s.setBoneInherit)
  const setWind = useStore((s) => s.setWind)
  const addController = useStore((s) => s.addController)
  const deleteController = useStore((s) => s.deleteController)
  const updateController = useStore((s) => s.updateController)
  const keyConstrained = useStore((s) => s.keyConstrained)
  const [bakedMsg, setBakedMsg] = useState<string | null>(null)
  const updateSlotOffset = useStore((s) => s.updateSlotOffset)
  const setSlotImage = useStore((s) => s.setSlotImage)
  const keyAttachment = useStore((s) => s.keyAttachment)
  const deleteAttachmentKey = useStore((s) => s.deleteAttachmentKey)
  const setSlotColor = useStore((s) => s.setSlotColor)
  const keyColor = useStore((s) => s.keyColor)
  const setSlotDarkColor = useStore((s) => s.setSlotDarkColor)
  const keyDarkColor = useStore((s) => s.keyDarkColor)
  const setColorKeyEasing = useStore((s) => s.setColorKeyEasing)
  const setSlotBlend = useStore((s) => s.setSlotBlend)
  const activeSkinId = useStore((s) => s.activeSkinId)
  const openImageEditor = useStore((s) => s.openImageEditor)
  const addImage = useStore((s) => s.addImage)
  const replaceInput = useRef<HTMLInputElement>(null)
  const [swapFade, setSwapFade] = useState(0.15) // crossfade seconds for keyed image swaps
  const renameBone = useStore((s) => s.renameBone)
  const setBoneLength = useStore((s) => s.setBoneLength)
  const reorderSlot = useStore((s) => s.reorderSlot)
  const keyDrawOrder = useStore((s) => s.keyDrawOrder)
  const deleteDrawOrderKey = useStore((s) => s.deleteDrawOrderKey)
  const deleteSlot = useStore((s) => s.deleteSlot)
  const linkMesh = useStore((s) => s.linkMesh)
  const unlinkMesh = useStore((s) => s.unlinkMesh)
  const bindMeshWeights = useStore((s) => s.bindMeshWeights)
  const clearMeshWeights = useStore((s) => s.clearMeshWeights)
  const editAttachmentId = useStore((s) => s.editAttachmentId)
  const setEditAttachment = useStore((s) => s.setEditAttachment)
  const addAttachmentMesh = useStore((s) => s.addAttachmentMesh)
  const removeAttachmentMesh = useStore((s) => s.removeAttachmentMesh)
  const paintBoneId = useStore((s) => s.paintBoneId)
  const setPaintBone = useStore((s) => s.setPaintBone)
  const paintStrength = useStore((s) => s.paintStrength)
  const setPaintStrength = useStore((s) => s.setPaintStrength)
  const paintRadius = useStore((s) => s.paintRadius)
  const setPaintRadius = useStore((s) => s.setPaintRadius)
  const paintErase = useStore((s) => s.paintErase)
  const setPaintErase = useStore((s) => s.setPaintErase)
  const paintMode = useStore((s) => s.paintMode)
  const setPaintMode = useStore((s) => s.setPaintMode)
  const setTool = useStore((s) => s.setTool)
  const meshTrace = useStore((s) => s.meshTrace)
  const clearAllMeshes = useStore((s) => s.clearAllMeshes)
  const meshSoftRadius = useStore((s) => s.meshSoftRadius)
  const setMeshSoftRadius = useStore((s) => s.setMeshSoftRadius)
  const meshSel = useStore((s) => s.meshSel)
  const clearMeshSel = useStore((s) => s.clearMeshSel)
  const meshGuides = useStore((s) => s.meshGuides)
  const selectedSlotIds = useStore((s) => s.selectedSlotIds)
  const autoTraceMeshes = useStore((s) => s.autoTraceMeshes)
  const bindMeshWeightsMany = useStore((s) => s.bindMeshWeightsMany)
  const smoothAllWeightsMany = useStore((s) => s.smoothAllWeightsMany)
  const pruneMeshWeightsMany = useStore((s) => s.pruneMeshWeightsMany)
  const weldMeshesMany = useStore((s) => s.weldMeshesMany)
  const clearMeshesMany = useStore((s) => s.clearMeshesMany)
  const traceDetail = useStore((s) => s.traceDetail)
  const setTraceDetail = useStore((s) => s.setTraceDetail)
  const traceUniform = useStore((s) => s.traceUniform)
  const setTraceUniform = useStore((s) => s.setTraceUniform)
  const deleteBone = useStore((s) => s.deleteBone)
  const splitBone = useStore((s) => s.splitBone)
  const addPathConstraint = useStore((s) => s.addPathConstraint)
  const deletePathConstraint = useStore((s) => s.deletePathConstraint)
  const setConstraintPosition = useStore((s) => s.setConstraintPosition)
  const setConstraintRotateToTangent = useStore((s) => s.setConstraintRotateToTangent)

  const slot = doc.slots.find((s) => s.id === selectedSlotId) ?? null
  // the mesh the editor currently targets for this slot (the chosen attachment, else the setup mesh)
  const editImg = slot && editAttachmentId && editAttachmentId !== slot.imageId ? editAttachmentId : null
  const editMesh = slot ? meshForImage(slot, editImg) : null
  const bone = doc.bones.find((b) => b.id === selectedBoneId) ?? null
  const boneConstraints = bone
    ? (doc.pathConstraints ?? []).filter((c) => c.boneId === bone.id)
    : []

  // current resolved local transform of the bone (setup or animated)
  const anim =
    mode === 'animate' ? doc.animations.find((a) => a.id === activeAnimationId) ?? null : null
  const locals = resolveLocals(doc.bones, anim, playhead)
  const cur: Transform | null = bone ? locals.get(bone.id) ?? bone.setup : null

  const edit = (patch: Partial<Transform>) => {
    if (!bone || !cur) return
    applyTransformEdit(bone.id, { ...cur, ...patch })
  }

  const meshedCount = doc.slots.filter((sl) => sl.mesh).length

  return (
    <div className="panel inspector">
      <div className="panel-head">
        <span>Inspector</span>
      </div>
      <div className="panel-body">
        {meshedCount > 0 && (
          <div className="rigid-fix">
            <span>
              {meshedCount === 1 ? '1 part uses' : `${meshedCount} parts use`} a deform mesh — if
              posing warps them, make them rigid.
            </span>
            <button
              className="mini"
              onClick={() => clearAllMeshes()}
              title="Remove every part's mesh so each moves rigidly with its bone (no skin deformation)"
            >
              🧊 Make all parts rigid
            </button>
          </div>
        )}
        {!bone && !slot && <div className="hint">Select a bone or slot.</div>}

        {bone && (
          <>
            <div className="section-title">Bone</div>
            <label className="field">
              <span>name</span>
              <input
                value={bone.name}
                disabled={bone.id === 'root'}
                onChange={(e) => renameBone(bone.id, e.target.value)}
              />
            </label>
            {cur && (() => {
              const bvars = { boneLength: bone.length, boneRotation: cur.rotation }
              return (
              <>
              <div className="grid2">
                <Num label="x" value={cur.x} vars={bvars} onChange={(v) => edit({ x: v })} />
                <Num label="y" value={cur.y} vars={bvars} onChange={(v) => edit({ y: v })} />
                <Num
                  label="rotation"
                  value={cur.rotation}
                  vars={bvars}
                  onChange={(v) => edit({ rotation: v })}
                />
                <Num
                  label="length"
                  value={bone.length}
                  vars={bvars}
                  onChange={(v) => setBoneLength(bone.id, v)}
                />
                <Num
                  label="scaleX"
                  value={cur.scaleX}
                  step={0.05}
                  vars={bvars}
                  onChange={(v) => edit({ scaleX: v })}
                />
                <Num
                  label="scaleY"
                  value={cur.scaleY}
                  step={0.05}
                  vars={bvars}
                  onChange={(v) => edit({ scaleY: v })}
                />
                <Num
                  label="shearX"
                  value={cur.shearX ?? 0}
                  vars={bvars}
                  onChange={(v) => edit({ shearX: v })}
                />
                <Num
                  label="shearY"
                  value={cur.shearY ?? 0}
                  vars={bvars}
                  onChange={(v) => edit({ shearY: v })}
                />
              </div>
              {(cur.scaleX === 0 || cur.scaleY === 0) && <Warn>Zero scale hides this bone's artwork.</Warn>}
              {bone.id !== 'root' && bone.length === 0 && <Warn>Zero length — the IK tool & bone gizmo have no tip to grab.</Warn>}
              </>
              )
            })()}
            {bone.parentId && (
              <div className="row" style={{ gap: 12 }}>
                <label className="onion-toggle" title="Off = this bone ignores its parent's rotation (stays level — e.g. a turret or a hanging weight)">
                  <input type="checkbox" checked={bone.inheritRotation !== false} onChange={(e) => setBoneInherit(bone.id, { inheritRotation: e.target.checked })} /> inherit rot
                </label>
                <label className="onion-toggle" title="Off = this bone ignores its parent's scale (e.g. a held item that shouldn't stretch with the arm)">
                  <input type="checkbox" checked={bone.inheritScale !== false} onChange={(e) => setBoneInherit(bone.id, { inheritScale: e.target.checked })} /> inherit scale
                </label>
              </div>
            )}
            {mode === 'animate' && (
              <div className="hint">
                Edits here key the bone at {playhead.toFixed(2)}s.
              </div>
            )}
            {mode === 'animate' &&
              !!(doc.ikConstraints?.length || doc.transformConstraints?.length || doc.pathConstraints?.length || doc.sliders?.length) && (
                <button
                  className="mini wide"
                  title="Key constrained — bake the pose AFTER constraints (IK / transform / path / sliders) into a keyframe at the playhead, turning constraint or physics motion into editable keys. Shift+K bakes every constraint-moved bone."
                  onClick={() => { const n = keyConstrained(); setBakedMsg(`✓ baked ${n} bone${n === 1 ? '' : 's'}`); window.setTimeout(() => setBakedMsg(null), 1600) }}
                >
                  ◆ Key constrained{bakedMsg ? ` — ${bakedMsg}` : ''}
                </button>
              )}
            {bone.id !== 'root' && (
              <>
                <div className="section-title" style={{ marginTop: 10 }}>
                  🌀 Spring (sway)
                  <InfoDot>
                    Spring physics makes this bone's rotation <b>lag</b> toward its posed value during playback —
                    automatic secondary motion for tails, ears, hair &amp; cloth (follow-through, overshoot, settle).
                    Press <b>▶ Play</b> to see it; add <b>wind</b> for ambient sway.
                  </InfoDot>
                </div>
                <label className="onion-toggle">
                  <input type="checkbox" checked={!!bone.spring} onChange={(e) => setBoneSpring(bone.id, e.target.checked ? DEFAULT_SPRING : null)} />
                  enable spring physics
                </label>
                {bone.spring && (() => {
                  const sp = bone.spring
                  const set = (p: Partial<typeof sp>) => setBoneSpring(bone.id, { ...sp, ...p })
                  const wind = { ...DEFAULT_WIND, ...doc.wind }
                  return (
                    <>
                      <label className="field"><span>stiffness</span><input type="range" min={1} max={30} step={0.5} value={sp.stiffness} onChange={(e) => set({ stiffness: +e.target.value })} /><span className="range-val">{sp.stiffness}</span></label>
                      <label className="field"><span>damping</span><input type="range" min={0} max={10} step={0.2} value={sp.damping} onChange={(e) => set({ damping: +e.target.value })} /><span className="range-val">{sp.damping}</span></label>
                      <label className="field"><span>gravity</span><input type="range" min={-45} max={45} step={1} value={sp.gravity} onChange={(e) => set({ gravity: +e.target.value })} /><span className="range-val">{sp.gravity}°</span></label>
                      <label className="field" title="React to the parent's movement — the body bounces and this bone jiggles, no keyframes needed. 0 = off."><span>motion</span><input type="range" min={0} max={1} step={0.05} value={sp.motion ?? 1} onChange={(e) => set({ motion: +e.target.value })} /><span className="range-val">{Math.round((sp.motion ?? 1) * 100)}%</span></label>
                      <label className="field"><span>wind</span><input type="range" min={0} max={1} step={0.05} value={sp.wind} onChange={(e) => set({ wind: +e.target.value })} /><span className="range-val">{Math.round(sp.wind * 100)}%</span></label>
                      <div className="section-title" style={{ marginTop: 6, fontSize: 11 }}>🌬 Wind (global)</div>
                      <label className="field"><span>strength</span><input type="range" min={0} max={30} step={1} value={wind.strength} onChange={(e) => setWind({ strength: +e.target.value })} /><span className="range-val">{Math.round(wind.strength)}</span></label>
                      <label className="field"><span>speed</span><input type="range" min={0.1} max={3} step={0.1} value={wind.speed} onChange={(e) => setWind({ speed: +e.target.value })} /><span className="range-val">{wind.speed.toFixed(1)}</span></label>
                    </>
                  )
                })()}
              </>
            )}
            {/* IK (⛓), Box (▱) & Path (∿) are created from the contextual tool-options bar (select the tool) */}
            {!(doc.controllers ?? []).some((c) => c.boneId === bone.id) && (
              <div className="row">
                <button className="mini" title="Add an on-canvas joystick/slider that drives this bone's local position (pair with a bone-driven Slider to drive a pose/animation)" onClick={() => addController(bone.id)}>🕹 Controller</button>
              </div>
            )}
            {(doc.controllers ?? []).filter((c) => c.boneId === bone.id).map((c) => (
              <div key={c.id} className="field" style={{ gap: 6 }}>
                <span>🕹 ctrl</span>
                <select value={c.mode ?? 'xy'} onChange={(e) => updateController(c.id, { mode: e.target.value as 'xy' | 'x' | 'y' })} title="Joystick (2-D) or a 1-D slider">
                  <option value="xy">Joystick (x/y)</option>
                  <option value="x">Slider — x</option>
                  <option value="y">Slider — y</option>
                </select>
                <input className="ie-num" type="number" style={{ width: 52 }} value={c.range} title="Bone units at full deflection" onChange={(e) => updateController(c.id, { range: +e.target.value })} />
                <button className="mini danger" title="Remove controller" onClick={() => deleteController(c.id)}>✕</button>
              </div>
            ))}

            {(doc.paths?.length ?? 0) > 0 && (
              <label className="field" style={{ marginTop: 6 }}>
                <span>follow</span>
                <select
                  value=""
                  onChange={(e) => e.target.value && addPathConstraint(bone.id, e.target.value)}
                  title="Constrain this bone to follow a path"
                >
                  <option value="">+ constrain to path…</option>
                  {(doc.paths ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {boneConstraints.map((con) => {
              const p = doc.paths?.find((pp) => pp.id === con.pathId)
              return (
                <div key={con.id} className="constraint-box">
                  <div className="section-title" style={{ marginTop: 0 }}>
                    ∿ follows {p?.name ?? '?'}
                  </div>
                  <label className="field">
                    <span>pos</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={con.position}
                      onChange={(e) => setConstraintPosition(con.id, parseFloat(e.target.value))}
                    />
                  </label>
                  <label className="onion-toggle">
                    <input
                      type="checkbox"
                      checked={con.rotateToTangent}
                      onChange={(e) => setConstraintRotateToTangent(con.id, e.target.checked)}
                    />
                    rotate to tangent
                  </label>
                  <button className="mini danger" onClick={() => deletePathConstraint(con.id)}>
                    remove constraint
                  </button>
                  {mode === 'animate' && (
                    <div className="hint">With ● REC on, moving “pos” keys it.</div>
                  )}
                </div>
              )
            })}

            {bone.id !== 'root' && (
              <>
                {bone.length > 2 && (
                  <button
                    className="mini"
                    onClick={() => splitBone(bone.id)}
                    title="Split this bone into two segments at its midpoint — inserts a joint (children past the split ride the new segment)"
                  >
                    ✂ Split bone
                  </button>
                )}
                <button className="danger" onClick={() => deleteBone(bone.id)}>
                  Delete bone
                </button>
              </>
            )}
          </>
        )}

        {/* Box & Path geometry editing lives in the tool-options bar (select the ▱ Box / ∿ Path tool) */}

        {slot && (
          <>
            <div className="section-title">Slot · {slot.name}</div>
            <label className="field">
              <span>image</span>
              <select
                value={slot.imageId ?? ''}
                onChange={(e) => setSlotImage(slot.id, e.target.value || null)}
              >
                <option value="">(none)</option>
                {doc.images.map((img) => (
                  <option key={img.id} value={img.id}>
                    {img.name}
                  </option>
                ))}
              </select>
            </label>
            {!slot.imageId && !slot.mesh && <Warn>No image assigned — this part won't draw.</Warn>}
            {(() => { const im = doc.images.find((i) => i.id === slot.imageId); return im?.psdSource ? <div className="hint psd-from" title={`This attachment was imported from ${im.psdSource}. Re-import that PSD to refresh it.`}>🗂 from {im.psdSource}</div> : null })()}
            <div className="row">
              <button
                className="replace-btn"
                onClick={() => replaceInput.current?.click()}
                title="Import an image file and use it for this slot"
              >
                ⤓ Replace…
              </button>
              {slot.imageId && (
                <button
                  className="replace-btn"
                  onClick={() => openImageEditor(slot.imageId!)}
                  title="Touch up this image — erase, paint, magic-erase a background, flip, adjust colours, trim"
                >
                  ✏️ Edit…
                </button>
              )}
            </div>
            <input
              ref={replaceInput}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f || !f.type.startsWith('image/')) return
                const asset = await fileToAsset(f)
                addImage(asset)
                setSlotImage(slot.id, asset.id)
              }}
            />
            {(() => {
              const sb = doc.bones.find((b) => b.id === slot.boneId)
              const svars = sb ? { boneLength: sb.length, boneRotation: sb.setup.rotation } : undefined
              return (
              <div className="grid2">
                <Num
                  label="offX"
                  value={slot.offset.x}
                  vars={svars}
                  onChange={(v) => updateSlotOffset(slot.id, { x: v })}
                />
                <Num
                  label="offY"
                  value={slot.offset.y}
                  vars={svars}
                  onChange={(v) => updateSlotOffset(slot.id, { y: v })}
                />
                <Num
                  label="rot"
                  value={slot.offset.rotation}
                  vars={svars}
                  onChange={(v) => updateSlotOffset(slot.id, { rotation: v })}
                />
                <Num
                  label="scale"
                  value={slot.offset.scaleX}
                  step={0.05}
                  vars={svars}
                  onChange={(v) =>
                    updateSlotOffset(slot.id, { scaleX: v, scaleY: v })
                  }
                />
              </div>
              )
            })()}
            <div className="row">
              <button className="mini" onClick={() => updateSlotOffset(slot.id, { scaleX: -slot.offset.scaleX })} title="Mirror this image left↔right (flips its X scale)">⇄ Flip H</button>
              <button className="mini" onClick={() => updateSlotOffset(slot.id, { scaleY: -slot.offset.scaleY })} title="Mirror this image top↕bottom (flips its Y scale)">⇅ Flip V</button>
            </div>
            {(() => {
              const animActive = mode === 'animate' ? doc.animations.find((a) => a.id === activeAnimationId) ?? null : null
              const c: SlotColor = animActive ? resolveColor(animActive, slot.id, playhead, slot.color ?? WHITE) : slot.color ?? WHITE
              const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
              const hex = '#' + [c.r, c.g, c.b].map((x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0')).join('')
              const fromHex = (h: string): SlotColor => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: c.a })
              const apply = (col: SlotColor) => (animActive ? keyColor(slot.id, col) : setSlotColor(slot.id, col))
              const keyed = !!animActive?.colorTracks?.[slot.id]
              return (
                <>
                  <div className="section-title" style={{ marginTop: 8 }}>
                    Color (tint)
                    <InfoDot>Multiply tint + alpha on this part — fades, hit-flashes, colour shifts. In Animate mode, changing it keys the colour at the playhead.</InfoDot>
                  </div>
                  <label className="field">
                    <span>tint</span>
                    <input type="color" value={hex} onChange={(e) => apply(fromHex(e.target.value))} />
                    <input type="range" min={0} max={1} step={0.02} value={c.a} title="alpha" onChange={(e) => apply({ ...c, a: +e.target.value })} />
                    <span className="range-val">{Math.round(c.a * 100)}%</span>
                  </label>
                  <label className="field">
                    <span>blend</span>
                    <select value={slot.blend ?? 'normal'} onChange={(e) => setSlotBlend(slot.id, e.target.value as 'normal' | 'additive' | 'multiply' | 'screen')} title="Compositing mode — additive makes glows, light rays & win sparkles add light">
                      <option value="normal">normal</option>
                      <option value="additive">additive (glow)</option>
                      <option value="screen">screen</option>
                      <option value="multiply">multiply</option>
                    </select>
                  </label>
                  {(animActive || slot.color) && (
                    <div className="row">
                      {animActive && <button className="mini" onClick={() => keyColor(slot.id, c)} title="Key this colour at the playhead">◆ Key colour</button>}
                      {(slot.color || keyed) && <button className="mini danger" onClick={() => setSlotColor(slot.id, null)} title="Clear the static tint">reset tint</button>}
                    </div>
                  )}
                  {(() => {
                    // the colour key sitting at the playhead (if any) → expose its easing,
                    // so a blink can HOLD (stepped) instead of fading
                    const ck = animActive?.colorTracks?.[slot.id]?.keys.find((k) => Math.abs(k.time - playhead) <= 1e-4)
                    if (!ck) return null
                    return (
                      <label className="field">
                        <span>ease</span>
                        <select
                          value={ck.easing ?? 'easeInOut'}
                          onChange={(e) => setColorKeyEasing(slot.id, ck.time, e.target.value as Easing)}
                          title="How this key blends into the NEXT one — step holds this colour until the next key (blinking lights, hard flashes)"
                        >
                          <option value="easeInOut">easeInOut (smooth)</option>
                          <option value="easeIn">easeIn</option>
                          <option value="easeOut">easeOut</option>
                          <option value="linear">linear</option>
                          <option value="step">step (hold — blink)</option>
                        </select>
                      </label>
                    )
                  })()}
                  {(() => {
                    const dc = (animActive ? resolveDarkColor(animActive, slot.id, playhead, slot.darkColor) : slot.darkColor) ?? null
                    const dcHex = dc ? '#' + [dc.r, dc.g, dc.b].map((x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0')).join('') : '#000000'
                    const fromHexRgb = (h: string): SlotColor => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 })
                    const applyDark = (col: SlotColor) => (animActive ? keyDarkColor(slot.id, col) : setSlotDarkColor(slot.id, col))
                    const darkKeyed = !!animActive?.darkColorTracks?.[slot.id]
                    return (
                      <label className="field" title="Tint black — a second colour for the DARK parts of the art, so light & dark tint separately (metallic / shine looks). Editor preview is approximate; exports to Spine exactly.">
                        <span>dark ◑</span>
                        <input type="color" value={dcHex} onChange={(e) => applyDark(fromHexRgb(e.target.value))} />
                        {animActive && (dc || darkKeyed) && <button className="mini" onClick={() => keyDarkColor(slot.id, dc ?? { r: 0, g: 0, b: 0, a: 1 })} title="Key the dark colour at the playhead">◆</button>}
                        {(slot.darkColor || darkKeyed) && <button className="mini danger" onClick={() => setSlotDarkColor(slot.id, null)} title="Clear tint black">✕</button>}
                      </label>
                    )
                  })()}
                </>
              )
            })()}
            <div className="row">
              <button className="mini" onClick={() => reorderSlot(slot.id, -1)} title={mode === 'animate' ? 'Move back — keys draw order at the playhead' : 'Move back in draw order'}>
                ↓ back
              </button>
              <button className="mini" onClick={() => reorderSlot(slot.id, 1)} title={mode === 'animate' ? 'Move front — keys draw order at the playhead' : 'Move front in draw order'}>
                ↑ front
              </button>
              <button className="mini danger" onClick={() => deleteSlot(slot.id)}>
                delete
              </button>
            </div>

            {mode === 'animate' && anim && (() => {
              const track = anim.drawOrderTrack
              const keyHere = track?.keys.some((k) => Math.abs(k.time - playhead) < 1e-4)
              return (
                <div className="attach-key">
                  <div className="section-title" style={{ marginTop: 10 }}>
                    Draw order ▤
                    <InfoDot>
                      Use <b>↓ back / ↑ front</b> above to <b>key the slot draw order</b> at the playhead
                      (e.g. a hand passing in front of the face). The order holds until the next key.
                    </InfoDot>
                  </div>
                  <div className="row">
                    <button className="mini" onClick={() => keyDrawOrder()} title="Snapshot the current draw order as a key here">◆ key order</button>
                    {keyHere ? (
                      <button className="mini danger" onClick={() => deleteDrawOrderKey(playhead)}>✕ key here</button>
                    ) : (
                      <span className="hint" style={{ alignSelf: 'center' }}>no draw-order key at the playhead</span>
                    )}
                    {track && <span className="pmeta">{track.keys.length} order key{track.keys.length === 1 ? '' : 's'}</span>}
                  </div>
                </div>
              )
            })()}

            {/* Clipping (▰ Clip) is configured from the tool-options bar at the bottom of the canvas */}

            {mode === 'animate' && anim && (() => {
              const fallback = resolveImageId(doc, activeSkinId, slot)
              const shown = resolveAttachment(anim, slot.id, playhead, fallback)
              const track = anim.attachmentTracks?.[slot.id]
              const keyHere = track?.keys.some((k) => Math.abs(k.time - playhead) < 1e-4)
              return (
                <div className="attach-key">
                  <div className="section-title" style={{ marginTop: 10 }}>
                    Swap image ◆
                    <InfoDot>
                      Pick an image to <b>key the swap</b> at the playhead — for blinks, lip-sync,
                      or expression changes. The image holds until the next swap key.
                    </InfoDot>
                  </div>
                  <label className="field">
                    <span>show</span>
                    <select value={shown ?? ''} onChange={(e) => keyAttachment(slot.id, e.target.value || null, swapFade)}>
                      <option value="">(nothing)</option>
                      {doc.images.map((img) => (
                        <option key={img.id} value={img.id}>{img.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field" title="Crossfade the swap in from the previous image (0 = instant)">
                    <span>fade</span>
                    <input type="number" min={0} max={2} step={0.05} value={swapFade} onChange={(e) => setSwapFade(Math.max(0, +e.target.value || 0))} />
                    <span style={{ width: 'auto', color: 'var(--muted)' }}>s</span>
                  </label>
                  <div className="row">
                    {keyHere ? (
                      <button className="mini danger" onClick={() => deleteAttachmentKey(slot.id, playhead)}>
                        ✕ swap key here
                      </button>
                    ) : (
                      <span className="hint" style={{ alignSelf: 'center' }}>no key at the playhead</span>
                    )}
                    {track && <span className="pmeta">{track.keys.length} swap key{track.keys.length === 1 ? '' : 's'}</span>}
                  </div>
                </div>
              )
            })()}

            <div className="section-title" style={{ marginTop: 12 }}>
              Mesh (free-form deform)
            </div>

            {/* per-attachment mesh picker — when the slot can show more than one image, choose which
                attachment's mesh to edit, and add/remove a mesh for a swap image (frame-by-frame meshes) */}
            {(() => {
              const ids = new Set<string>()
              if (slot.imageId) ids.add(slot.imageId)
              for (const id of Object.keys(slot.meshes ?? {})) ids.add(id)
              for (const a of doc.animations) for (const k of a.attachmentTracks?.[slot.id]?.keys ?? []) if (k.imageId) ids.add(k.imageId)
              const imgs = [...ids]
              if (imgs.length <= 1) return null
              const cur = editImg ?? slot.imageId ?? ''
              const isSetup = cur === slot.imageId
              return (
                <div className="attach-mesh">
                  <label className="field" title="A slot can hold a different mesh per image and swap between them over time (frame-by-frame mesh animation). Pick which attachment's mesh to edit & deform.">
                    <span>edit mesh of</span>
                    <select value={cur} onChange={(e) => setEditAttachment(e.target.value === slot.imageId ? null : e.target.value)}>
                      {imgs.map((id) => {
                        const nm = doc.images.find((i) => i.id === id)?.name ?? id
                        const has = !!meshForImage(slot, id === slot.imageId ? null : id)
                        return <option key={id} value={id}>{nm}{id === slot.imageId ? ' (setup)' : ''}{has ? ' · mesh' : ''}</option>
                      })}
                    </select>
                  </label>
                  {!isSetup && (editMesh
                    ? <button className="mini danger" onClick={() => removeAttachmentMesh(slot.id, cur)} title="Remove this attachment's mesh">Remove this mesh</button>
                    : <button className="mini accent" onClick={() => addAttachmentMesh(slot.id, cur)} title="Create a mesh for this swapped image so it deforms independently">＋ Add mesh to this attachment</button>
                  )}
                </div>
              )
            })()}

            {/* direct entry: create a per-attachment mesh for ANY other project image (no swap setup
                needed). Adds it as a swappable attachment + selects it for editing in one step. */}
            {(() => {
              const eligible = doc.images.filter((im) => im.id !== slot.imageId && !(slot.meshes && slot.meshes[im.id]))
              if (!eligible.length) return null
              return (
                <label className="field" title="Create a separate mesh for another image so this slot can swap to it (frame-by-frame mesh animation). Adds it as a swappable attachment and selects it for editing.">
                  <span>＋ mesh for</span>
                  <select value="" onChange={(e) => { if (e.target.value) addAttachmentMesh(slot.id, e.target.value) }}>
                    <option value="">another image…</option>
                    {eligible.map((im) => <option key={im.id} value={im.id}>{im.name}</option>)}
                  </select>
                </label>
              )
            })()}

            {/* linked mesh: shares another slot's geometry; show link status / picker instead of mesh tools */}
            {slot.mesh?.source ? (
              <div className="attach-key">
                <div className="hint">
                  🔗 <b>Linked mesh</b> — shares the geometry & weights of{' '}
                  <b>{doc.slots.find((sl) => sl.id === slot.mesh!.source)?.name ?? '(missing)'}</b>,
                  drawn with this part's image. Edit the source to reshape both.
                </div>
                <button className="mini" onClick={() => unlinkMesh(slot.id)} title="Break the link and keep the geometry as an editable mesh">⛓ Unlink (make independent)</button>
              </div>
            ) : (() => {
              const sources = doc.slots.filter((sl) => sl.id !== slot.id && sl.mesh && !sl.mesh.source)
              return slot.imageId && sources.length > 0 ? (
                <label className="field" title="Reuse another slot's mesh shape & weights for this part">
                  <span>link mesh</span>
                  <select value="" onChange={(e) => e.target.value && linkMesh(slot.id, e.target.value)}>
                    <option value="">{slot.mesh ? 'replace with link…' : 'link to a mesh…'}</option>
                    {sources.map((sl) => (
                      <option key={sl.id} value={sl.id}>{sl.name}</option>
                    ))}
                  </select>
                </label>
              ) : null
            })()}

            {selectedSlotIds.length > 1 && <BatchNudge ids={selectedSlotIds} />}

            {!slot.mesh?.source && selectedSlotIds.length > 1 && (
              <div className="batch-mesh">
                <div className="batch-mesh-h">✦ {selectedSlotIds.length} meshes selected (Ctrl-click list / Shift-click canvas)</div>
                <div className="row">
                  <button className="mini" onClick={() => autoTraceMeshes(selectedSlotIds, { detail: traceDetail, uniform: traceUniform })} title="Auto-trace a mesh from each part's outline">✨ Auto-mesh all</button>
                  <button className="mini" onClick={() => bindMeshWeightsMany(selectedSlotIds)} title="Auto-weight all selected meshes to their bones">🦴 Auto-weight</button>
                </div>
                <div className="row">
                  <button className="mini" onClick={() => smoothAllWeightsMany(selectedSlotIds)} title="Smooth weights across all">Smooth</button>
                  <button className="mini" onClick={() => pruneMeshWeightsMany(selectedSlotIds)} title="Drop tiny weight influences">Prune</button>
                  <button className="mini" onClick={() => weldMeshesMany(selectedSlotIds)} title="Merge coincident vertices">Weld</button>
                  <button className="mini danger" onClick={() => clearMeshesMany(selectedSlotIds)} title="Remove meshes from all selected">Clear</button>
                </div>
                <label className="field"><span>detail</span><input type="range" min={0} max={100} value={traceDetail} onChange={(e) => setTraceDetail(+e.target.value)} /><span className="range-val">{traceDetail}</span></label>
                <label className="field"><span>uniform</span><input type="range" min={0} max={100} value={traceUniform} onChange={(e) => setTraceUniform(+e.target.value)} /><span className="range-val">{traceUniform}</span></label>
              </div>
            )}

            {/* Mesh build actions (auto-mesh / grid / trace / guides + detail/uniform) live in the
                tool-options bar — select the ⬚ Mesh tool. Weight-painting & soft-edit stay below. */}

            {editMesh && !editMesh.source && !meshTrace && meshGuides?.slotId !== slot.id && (
              <>
                <label className="field" title="0 = move one vertex; higher pulls nearby vertices with a smooth falloff (a magnet)">
                  <span>soft</span>
                  <input type="range" min={0} max={140} value={meshSoftRadius} onChange={(e) => setMeshSoftRadius(+e.target.value)} />
                  <span className="range-val">{meshSoftRadius ? meshSoftRadius : 'off'}</span>
                </label>
                <div className="hint">
                  <b>Box-select:</b> drag on empty space to select vertices (cyan), then drag any of them to move the group. <b>soft</b> pulls neighbours with a falloff.
                  {meshSel?.slotId === slot.id && meshSel.indices.length > 0 && (
                    <> · <b>{meshSel.indices.length} selected</b> <button className="mini" onClick={() => clearMeshSel()}>clear</button></>
                  )}
                </div>
              </>
            )}

            {editMesh && !editMesh.source && !meshTrace && (
              <div className="row" style={{ marginTop: 6 }}>
                {!editMesh.weights ? (
                  <button
                    className="mini"
                    onClick={() => bindMeshWeights(slot.id)}
                    title="Auto-weight the mesh to nearby bones so it bends with the skeleton"
                  >
                    🦴 Bind to bones
                  </button>
                ) : (
                  <button className="mini on" onClick={() => clearMeshWeights(slot.id)}>
                    ✓ Skinned — clear weights
                  </button>
                )}
              </div>
            )}
            {slot.mesh?.weights && !slot.mesh.source && (
              <>
                <div className="hint">
                  Skinned: this mesh bends automatically with its bones.
                </div>
                <div className="seg">
                  <button
                    className={paintMode === 'paint' ? 'on' : ''}
                    onClick={() => setPaintMode('paint')}
                  >
                    🖌 Paint
                  </button>
                  <button
                    className={paintMode === 'smooth' ? 'on' : ''}
                    onClick={() => setPaintMode('smooth')}
                    title="Blur weights toward their neighbors to remove harsh seams"
                  >
                    💧 Smooth
                  </button>
                </div>
                {paintMode === 'paint' && (
                  <label className="field">
                    <span>bone</span>
                    <select
                      value={paintBoneId ?? ''}
                      onChange={(e) => setPaintBone(e.target.value || null)}
                      title="Pick a bone to weight-paint, then use the ⬚ Mesh tool and drag over the mesh"
                    >
                      <option value="">(off — drag bones)</option>
                      {doc.bones
                        .filter((b) => b.id !== 'root')
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {(paintMode === 'smooth' || paintBoneId) && (
                  <>
                    <label className="field">
                      <span>strength</span>
                      <input
                        type="range"
                        min={0.02}
                        max={1}
                        step={0.02}
                        value={paintStrength}
                        onChange={(e) => setPaintStrength(parseFloat(e.target.value))}
                      />
                      <span className="range-val">{Math.round(paintStrength * 100)}%</span>
                    </label>
                    <label className="field">
                      <span>brush size</span>
                      <input
                        type="range"
                        min={8}
                        max={140}
                        step={2}
                        value={paintRadius}
                        onChange={(e) => setPaintRadius(parseFloat(e.target.value))}
                      />
                      <span className="range-val">{paintRadius}px</span>
                    </label>
                    {paintMode === 'paint' && (
                      <label className="onion-toggle">
                        <input
                          type="checkbox"
                          checked={paintErase}
                          onChange={(e) => setPaintErase(e.target.checked)}
                        />
                        Erase (subtract weight) — or hold Shift
                      </label>
                    )}
                    <div className="hint">
                      {paintMode === 'smooth' ? (
                        <>
                          With the <b>⬚ Mesh</b> tool, drag over the mesh to <b>smooth</b> the
                          weights toward their neighbors — softens harsh seams. The circle is
                          your brush.
                        </>
                      ) : (
                        <>
                          Painting <b>{doc.bones.find((b) => b.id === paintBoneId)?.name}</b> —
                          with the <b>⬚ Mesh</b> tool, drag over the mesh to{' '}
                          {paintErase ? 'remove' : 'add'} weight. The circle is your brush.
                        </>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
