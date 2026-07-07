import { useStore } from '../store'

/**
 * Contextual tool-options bar, floated over the bottom of the viewport. The Box / Path / Clip / Mesh
 * tools are "modes" whose controls used to hide in the Inspector — this surfaces them next to the
 * canvas while the tool is active. (Deep mesh controls — weights, soft-edit, linked mesh, multi-part
 * batch — stay in the Inspector.)
 */
export function ToolOptions() {
  const tool = useStore((s) => s.tool)
  if (tool !== 'bbox' && tool !== 'path' && tool !== 'clip' && tool !== 'mesh' && tool !== 'ik' && tool !== 'point') return null
  return (
    <div className="tool-options" onPointerDown={(e) => e.stopPropagation()}>
      {tool === 'bbox' && <BoxOpts />}
      {tool === 'path' && <PathOpts />}
      {tool === 'clip' && <ClipOpts />}
      {tool === 'mesh' && <MeshOpts />}
      {tool === 'ik' && <IkOpts />}
      {tool === 'point' && <PointOpts />}
    </div>
  )
}

function PointOpts() {
  const doc = useStore((s) => s.doc)
  const pointId = useStore((s) => s.selectedPointId)
  const st = useStore.getState
  const pt = (doc.points ?? []).find((p) => p.id === pointId)
  const bone = pt && doc.bones.find((b) => b.id === pt.boneId)
  return (
    <>
      <span className="to-label">⌖ Point</span>
      {pt ? (
        <>
          <input
            className="to-name"
            value={pt.name}
            onChange={(e) => st().renamePoint(pt.id, e.target.value)}
            title="Point attachment name (your runtime looks it up by name)"
          />
          <span className="to-meta">on {bone?.name ?? '?'}</span>
          <label className="field inline" title="Facing direction in degrees (bone-local)">
            <span>rot</span>
            <input
              type="number" step={5}
              className="to-num"
              value={Math.round(pt.rotation)}
              onChange={(e) => st().setPointRotation(pt.id, Number(e.target.value) || 0)}
            />
          </label>
          <button className="mini danger" onClick={() => st().deletePoint(pt.id)}>delete</button>
          <span className="to-hint">click empty space to drop another · drag to move</span>
        </>
      ) : (
        <span className="to-hint">Click on the canvas to drop an anchor point on the selected bone (or the part under the cursor).</span>
      )}
    </>
  )
}

function BoxOpts() {
  const doc = useStore((s) => s.doc)
  const boneId = useStore((s) => s.selectedBoneId)
  const bboxId = useStore((s) => s.selectedBBoxId)
  const st = useStore.getState
  const bbox = (doc.boundingBoxes ?? []).find((b) => b.id === bboxId)
  const bone = doc.bones.find((b) => b.id === boneId)
  return (
    <>
      <span className="to-label">▱ Box</span>
      {bbox ? (
        <>
          <span className="to-meta">{bbox.name} · {bbox.points.length} pts</span>
          <button className="mini" onClick={() => st().addBBoxPoint(bbox.id)}>＋ point</button>
          <button className="mini danger" onClick={() => st().deleteBBox(bbox.id)}>delete</button>
          <span className="to-hint">drag green points · click an edge to add · Alt-click to remove</span>
        </>
      ) : bone ? (
        <button className="mini accent" onClick={() => st().addBoundingBox(bone.id)}>＋ Add box to “{bone.name}”</button>
      ) : (
        <span className="to-hint">Select a bone, then add a hit-box.</span>
      )}
    </>
  )
}

function PathOpts() {
  const doc = useStore((s) => s.doc)
  const boneId = useStore((s) => s.selectedBoneId)
  const pathId = useStore((s) => s.selectedPathId)
  const st = useStore.getState
  const path = (doc.paths ?? []).find((p) => p.id === pathId)
  const bone = doc.bones.find((b) => b.id === boneId)
  return (
    <>
      <span className="to-label">∿ Path</span>
      {path ? (
        <>
          <span className="to-meta">{path.name} · {path.points.length} pts</span>
          <button className="mini" onClick={() => st().addPathPoint(path.id)}>＋ point</button>
          <button className="mini danger" onClick={() => st().deletePath(path.id)}>delete</button>
          <span className="to-hint">drag purple points · click an edge to add · Alt-click to remove</span>
        </>
      ) : bone ? (
        <button className="mini accent" onClick={() => st().addPath(bone.id)}>＋ Add path to “{bone.name}”</button>
      ) : (
        <span className="to-hint">Select a bone, then add a path.</span>
      )}
    </>
  )
}

function ClipOpts() {
  const doc = useStore((s) => s.doc)
  const slotId = useStore((s) => s.selectedSlotId)
  const st = useStore.getState
  const slot = doc.slots.find((s) => s.id === slotId)
  return (
    <>
      <span className="to-label">▰ Clip</span>
      {!slot ? (
        <span className="to-hint">Select a part to turn into a clip mask.</span>
      ) : !slot.clip ? (
        <button className="mini accent" onClick={() => st().addClip(slot.id)}>＋ Add clip region to “{slot.name}”</button>
      ) : (
        <>
          <span className="to-meta">{slot.clip.points.length} pts</span>
          <label className="to-check" title="Hide what's INSIDE the polygon instead of outside">
            <input type="checkbox" checked={!!slot.clip.inverse} onChange={(e) => st().setClipInverse(slot.id, e.target.checked)} /> hide inside
          </label>
          <label className="to-field" title="The clip affects slots after this one, up to & including the end slot">
            <span>end</span>
            <select value={slot.clip.endSlotId ?? ''} onChange={(e) => st().setClipEndSlot(slot.id, e.target.value || null)}>
              <option value="">(to end)</option>
              {[...doc.slots].sort((a, b) => a.order - b.order).filter((sl) => sl.order > slot.order && !sl.clip).map((sl) => (
                <option key={sl.id} value={sl.id}>{sl.name}</option>
              ))}
            </select>
          </label>
          <button className="mini" onClick={() => st().addClipPoint(slot.id)}>＋ point</button>
          <button className="mini danger" onClick={() => st().removeClip(slot.id)}>remove</button>
        </>
      )}
    </>
  )
}

function MeshOpts() {
  const doc = useStore((s) => s.doc)
  const slotId = useStore((s) => s.selectedSlotId)
  const meshTrace = useStore((s) => s.meshTrace)
  const meshGuides = useStore((s) => s.meshGuides)
  const detail = useStore((s) => s.traceDetail)
  const uniform = useStore((s) => s.traceUniform)
  const meshSel = useStore((s) => s.meshSel)
  const paintMode = useStore((s) => s.paintMode)
  const paintBoneId = useStore((s) => s.paintBoneId)
  const paintErase = useStore((s) => s.paintErase)
  const paintRadius = useStore((s) => s.paintRadius)
  const st = useStore.getState
  const slot = doc.slots.find((s) => s.id === slotId)
  const jiggleSel = slot && meshSel?.slotId === slot.id ? meshSel.indices : null
  const jiggleBtn = jiggleSel && jiggleSel.length >= 3 ? (
    <button className="mini accent" title="Create a spring bone at the selected vertices and weight them to it — that region then jiggles from the body's motion." onClick={() => st().jiggleMeshSelection(slot!.id, jiggleSel)}>🌀 Jiggle these ({jiggleSel.length})</button>
  ) : null

  const sliders = (
    <>
      <label className="to-field"><span>detail</span><input type="range" min={0} max={100} value={detail} onChange={(e) => st().setTraceDetail(+e.target.value)} /><span className="range-val">{detail}</span></label>
      <label className="to-field"><span>uniform</span><input type="range" min={0} max={100} value={uniform} onChange={(e) => st().setTraceUniform(+e.target.value)} /><span className="range-val">{uniform}</span></label>
    </>
  )

  if (!slot) return <><span className="to-label">⬚ Mesh</span><span className="to-hint">Select a part to add a mesh.</span></>
  if (slot.mesh?.source) return <><span className="to-label">⬚ Mesh</span><span className="to-hint">🔗 Linked mesh — manage it in the Inspector.</span></>

  if (meshTrace?.slotId === slot.id)
    return (
      <>
        <span className="to-label">✎ Tracing</span>
        <span className="to-meta">{meshTrace.points.length} pts</span>
        <span className="to-hint">click around the shape · drag a dot to adjust · Alt-click to remove · click the orange dot or Enter to close · Esc cancels</span>
      </>
    )
  if (meshGuides?.slotId === slot.id)
    return (
      <>
        <span className="to-label">✏️ Guides</span>
        <span className="to-meta">{meshGuides.strokes.length} strokes</span>
        <button className="mini accent" onClick={() => st().applyGuides({ detail, uniform })}>✨ Auto-mesh with guides</button>
        <button className="mini" disabled={!meshGuides.strokes.length} onClick={() => st().clearGuides()}>Clear</button>
        <button className="mini danger" onClick={() => st().cancelGuides()}>Cancel</button>
      </>
    )

  return (
    <>
      <span className="to-label">⬚ Mesh</span>
      {!slot.mesh ? (
        <>
          <button className="mini accent" disabled={!slot.imageId} onClick={() => { st().autoTraceMeshes([slot.id], { detail, uniform }); st().setTool('mesh') }} title="Recommended: a mesh that hugs the art's outline (only the transparent margin is trimmed) — bends naturally at joints with far fewer wasted vertices than a grid.">✨ Fit outline</button>
          <button className="mini" disabled={!slot.imageId} onClick={() => { st().addMesh(slot.id); st().setTool('mesh') }} title="A grid over the WHOLE image — nothing is cropped. Use when you want to warp the full rectangle (flags, cloth, backgrounds).">⬚ Grid (full image)</button>
          <button className="mini" disabled={!slot.imageId} onClick={() => st().startMeshTrace(slot.id)} title="Cutout: trace a shape and ONLY that part of the image is drawn (crops the rest). For eyes, a mouth, a cape…">✎ Cutout</button>
          <button className="mini" disabled={!slot.imageId} onClick={() => st().startMeshGuides(slot.id)} title="Draw guide strokes the auto-mesh follows (e.g. an edge loop at a joint)">✏️ Guides</button>
          {sliders}
          <span className="to-hint">Mesh = deform cage. Fit hugs the art (recommended); Grid covers the whole image; Cutout keeps only the traced shape.</span>
        </>
      ) : !slot.mesh.weights ? (
        <>
          <button className="mini" onClick={() => st().autoTraceMeshes([slot.id], { detail, uniform })}>✨ Auto-mesh</button>
          <button className="mini" onClick={() => { st().removeMesh(slot.id); st().addMesh(slot.id) }} title="Reset to a grid mesh">reset grid</button>
          <button className="mini" onClick={() => st().startMeshTrace(slot.id)}>✎ retrace</button>
          <button className="mini accent" onClick={() => st().bindMeshWeights(slot.id)} title="Auto-weight the mesh to nearby bones, then weight-paint how each part follows the skeleton">🦴 Bind to bones</button>
          <button className="mini danger" onClick={() => st().removeMesh(slot.id)}>remove</button>
          {sliders}
          {jiggleBtn ?? <span className="to-hint">drag vertices to deform · Bind to weight-paint · box-select → 🌀 Jiggle</span>}
        </>
      ) : (
        <>
          <span className="to-label">🦴 Weights</span>
          <div className="seg">
            <button className={paintMode === 'paint' ? 'on' : ''} onClick={() => st().setPaintMode('paint')}>🖌 Paint</button>
            <button className={paintMode === 'smooth' ? 'on' : ''} onClick={() => st().setPaintMode('smooth')} title="Blur weights toward neighbours to soften seams">💧 Smooth</button>
          </div>
          {paintMode === 'paint' && (
            <select value={paintBoneId ?? ''} onChange={(e) => st().setPaintBone(e.target.value || null)} title="Pick a bone, then drag over the mesh to paint how strongly it follows that bone">
              <option value="">bone… (pick)</option>
              {doc.bones.filter((b) => b.id !== 'root').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {paintMode === 'paint' && paintBoneId && (
            <label className="to-check" title="Subtract weight instead of adding (or hold Shift while painting)"><input type="checkbox" checked={paintErase} onChange={(e) => st().setPaintErase(e.target.checked)} /> erase</label>
          )}
          <label className="to-field"><span>brush</span><input type="range" min={8} max={140} step={2} value={paintRadius} onChange={(e) => st().setPaintRadius(+e.target.value)} /></label>
          <span className="to-hint">
            {doc.bones.filter((b) => b.id !== 'root').length < 2
              ? '⚠ Only 1 bone — weight painting moves influence BETWEEN bones. Add a 2nd bone to paint/erase between them.'
              : paintMode === 'smooth' ? 'drag over the mesh to blur weights'
                : paintBoneId ? `drag over the mesh to paint ${doc.bones.find((b) => b.id === paintBoneId)?.name ?? ''}’s influence (red = full)`
                  : 'pick a bone, then drag over the mesh'}
          </span>
          {jiggleBtn}
          <button className="mini" onClick={() => st().clearMeshWeights(slot.id)} title="Remove skin weights (back to free-form vertex deform)">unbind</button>
          <button className="mini danger" onClick={() => st().removeMesh(slot.id)}>remove</button>
        </>
      )}
    </>
  )
}

function IkOpts() {
  const doc = useStore((s) => s.doc)
  const boneId = useStore((s) => s.selectedBoneId)
  const bendFlip = useStore((s) => s.bendFlip)
  const mode = useStore((s) => s.mode)
  const st = useStore.getState
  const bone = doc.bones.find((b) => b.id === boneId)
  if (!bone || !bone.parentId)
    return (
      <>
        <span className="to-label">⛓ IK</span>
        <span className="to-hint">Select the end bone of a 2-bone limb, then drag it — or add an IK target.</span>
      </>
    )
  const ik = (doc.ikConstraints ?? []).find((c) => c.boneId === bone.id)
  return (
    <>
      <span className="to-label">⛓ IK · {bone.name}</span>
      <button className={'mini' + (bendFlip[bone.id] ? ' on' : '')} onClick={() => st().toggleBendFlip(bone.id)} title="Flip which way this joint bends when posed with IK">⟲ Flip bend</button>
      {ik ? (
        <>
          <button className="mini on" onClick={() => st().toggleIkFlip(ik.id)} title="Flip the elbow/knee bend of this IK target">⛓ Target{ik.flip ? ' (flipped)' : ''}</button>
          <button className={'mini' + (ik.stretch ? ' on' : '')} onClick={() => st().toggleIkStretch(ik.id)} title="Stretchy IK — the limb elongates to reach a target beyond its length">↔ Stretch</button>
          <button className={'mini' + (ik.volumePreserve ? ' on' : '')} onClick={() => st().toggleIkVolume(ik.id)} title="Volume-preserving — the limb thins as it stretches (squash & stretch)">⬍ Volume</button>
          <label className="to-mix" title="IK influence — blend between FK (0%) and full IK (100%). Animatable: turn on REC and drag to key it over the clip.">
            mix
            <input type="range" min={0} max={1} step={0.05} value={ik.mix ?? 1} onChange={(e) => st().setIkMix(ik.id, +e.target.value)} />
            <span className="to-mix-val">{Math.round((ik.mix ?? 1) * 100)}%</span>
          </label>
          {mode === 'animate' && (
            <button className="mini" onClick={() => st().keyIkMix(ik.id)} title="Key the current IK mix at the playhead">◆ key mix</button>
          )}
          <label className="to-soft" title="Soft reach — world units near full extension over which the chain eases in (prevents the snap-straight pop). 0 = off.">
            soft
            <input type="number" min={0} max={400} step={5} value={ik.softness ?? 0} onChange={(e) => st().setIkSoftness(ik.id, +e.target.value || 0)} />
          </label>
          <button className="mini danger" onClick={() => st().deleteIkConstraint(ik.id)}>remove</button>
        </>
      ) : (
        <button className="mini accent" onClick={() => { st().addIkConstraint(bone.id); st().setTool('ik') }} title="Pin this bone's end to a draggable IK target — the limb reaches it every frame">＋ Add IK target</button>
      )}
    </>
  )
}
