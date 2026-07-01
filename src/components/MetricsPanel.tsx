import { useStore } from '../store'

// Live rig/animation metrics — mirrors Spine's Metrics view. Helps keep a rig performant:
// bone/slot/mesh/vertex counts, timeline & keyframe totals, and a rough draw-call estimate.

function count<T>(arr: T[] | undefined) {
  return arr?.length ?? 0
}

export function MetricsPanel() {
  const doc = useStore((s) => s.doc)
  const activeAnimationId = useStore((s) => s.activeAnimationId)

  // --- geometry ---
  const bones = doc.bones.length
  const slots = doc.slots.length
  const images = doc.images.length

  let meshes = 0
  let meshVerts = 0
  let weightedMeshes = 0
  for (const sl of doc.slots) {
    const list = [sl.mesh, ...Object.values(sl.meshes ?? {})].filter(Boolean) as { vertices: { x: number; y: number }[]; weights?: unknown[] }[]
    for (const m of list) {
      meshes++
      meshVerts += m.vertices.length
      if (m.weights && m.weights.length) weightedMeshes++
    }
  }

  const constraints =
    count(doc.ikConstraints) + count(doc.pathConstraints) + count(doc.transformConstraints)
  const springs = doc.bones.filter((b) => b.spring).length

  // --- draw-call estimate ---
  // Spine batches adjacent drawable slots that share a blend mode (and texture page). We don't know
  // page assignment until pack time, so this counts blend-mode runs across draw order — a lower-bound
  // estimate for a single-page atlas. Labelled ≈ to signal it's approximate.
  const drawable = [...doc.slots]
    .filter((sl) => !sl.clip && (sl.imageId || sl.mesh || Object.keys(sl.meshes ?? {}).length))
    .sort((a, b) => a.order - b.order)
  let drawCalls = 0
  let prevBlend: string | undefined
  for (const sl of drawable) {
    const blend = sl.blend ?? 'normal'
    if (blend !== prevBlend) drawCalls++
    prevBlend = blend
  }

  // --- animation ---
  const anim = doc.animations.find((a) => a.id === activeAnimationId) ?? doc.animations[0] ?? null
  const timelinesAndKeys = (a: typeof anim) => {
    if (!a) return { timelines: 0, keys: 0 }
    let timelines = 0
    let keys = 0
    const add = (tr?: { keys: unknown[] }) => { if (tr && tr.keys.length) { timelines++; keys += tr.keys.length } }
    const addMap = (m?: Record<string, { keys: unknown[] }>) => { for (const t of Object.values(m ?? {})) add(t) }
    addMap(a.tracks)
    addMap(a.deformTracks)
    addMap(a.attachmentTracks)
    addMap(a.colorTracks)
    addMap(a.darkColorTracks)
    add(a.drawOrderTrack)
    addMap(a.constraintTracks)
    addMap(a.ikTracks)
    addMap(a.ikMixTracks)
    addMap(a.sliderTracks)
    addMap(a.transformTracks)
    if (a.events?.length) { timelines++; keys += a.events.length }
    return { timelines, keys }
  }
  const activeTk = timelinesAndKeys(anim)
  const totalKeys = doc.animations.reduce((n, a) => n + timelinesAndKeys(a).keys, 0)

  const Row =({ label, value, hint }: { label: string; value: number | string; hint?: string }) => (
    <div className="metric-row" title={hint}>
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  )

  return (
    <div className="panel metrics-panel">
      <div className="panel-head"><span>📊 Metrics</span></div>
      <div className="panel-body metrics-body">
        <div className="metric-group">Skeleton</div>
        <Row label="Bones" value={bones} />
        <Row label="Slots" value={slots} />
        <Row label="Images" value={images} />
        <Row label="Meshes" value={meshes} hint="Region-mesh attachments (setup + per-attachment)" />
        <Row label="Weighted meshes" value={weightedMeshes} hint="Meshes skinned to bones (vs rigid)" />
        <Row label="Mesh vertices" value={meshVerts} hint="Total vertices across all meshes — the main perf cost" />
        <Row label="Constraints" value={constraints} hint="IK + path + transform constraints" />
        <Row label="Spring bones" value={springs} hint="Bones with autosway (secondary motion)" />
        <Row label="Bounding boxes" value={count(doc.boundingBoxes)} />
        <Row label="Points" value={count((doc as { points?: unknown[] }).points)} hint="Point attachments (anchor markers)" />
        <Row label="≈ Draw calls" value={drawCalls} hint="Estimate: blend-mode runs across draw order (single-page atlas). Additive/multiply/screen slots break batching." />

        <div className="metric-group">Animation{anim ? ` — ${anim.name}` : ''}</div>
        <Row label="Clips" value={doc.animations.length} />
        {anim && <Row label="Duration" value={`${anim.duration.toFixed(2)}s`} />}
        <Row label="Timelines (active)" value={activeTk.timelines} hint="Animated properties in the active clip" />
        <Row label="Keyframes (active)" value={activeTk.keys} />
        <Row label="Keyframes (all clips)" value={totalKeys} />
      </div>
    </div>
  )
}
