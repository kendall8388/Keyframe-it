import { useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { resolveLocals, computeWorldMatrices } from '../engine/pose'
import { applyToPoint, invert, multiply, transformToMatrix } from '../math'
import type { Bone, SkeletonDoc } from '../types'

/** Bounding box of the symbol's ART in ROOT-LOCAL space (setup pose) — excludes FX/additive overlays
 *  so a "fit to cell" sizes/centres the body, not the glow. Returns size + centre, or null. */
function artBounds(doc: SkeletonDoc, root: Bone): { w: number; h: number; cx: number; cy: number } | null {
  const world = computeWorldMatrices(doc.bones, resolveLocals(doc.bones, null, 0))
  const rinv = invert(world.get(root.id)!)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const sl of doc.slots) {
    if (!sl.imageId || sl.hidden || sl.clip || sl.blend === 'additive' || sl.id.startsWith('fx-')) continue
    const img = doc.images.find((i) => i.id === sl.imageId)
    const bw = world.get(sl.boneId)
    if (!img || !bw) continue
    const m = multiply(rinv, multiply(bw, transformToMatrix(sl.offset))) // image-local → root-local
    const hw = img.width / 2, hh = img.height / 2
    for (const [cx, cy] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as const) {
      const [px, py] = applyToPoint(m, cx, cy)
      minX = Math.min(minX, px); minY = Math.min(minY, py); maxX = Math.max(maxX, px); maxY = Math.max(maxY, py)
    }
  }
  if (!isFinite(minX)) return null
  return { w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }
}

/**
 * A Spine-style categorized overview of the whole skeleton: Bones · Slots · Constraints · Draw order
 * · Skins · Events · Animations · Images. Read-only navigation — click an item to select/activate it
 * and jump to the relevant editor. The features themselves live in their own panels; this is the map.
 */
export function Outliner() {
  const doc = useStore((s) => s.doc)
  const selBone = useStore((s) => s.selectedBoneId)
  const selSlot = useStore((s) => s.selectedSlotId)
  const activeAnim = useStore((s) => s.activeAnimationId)
  const activeSkin = useStore((s) => s.activeSkinId)
  const cellGuide = useStore((s) => s.doc.cellGuide)
  const [open, setOpen] = useState<Record<string, boolean>>({ bones: true, animations: true })
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }))
  const act = () => useStore.getState()

  const setGuide = (g: { size: number; art: number } | null) => act().setCellGuide(g)
  // scale + re-centre the rig so the art body fills the inner art-safe box, centred on the origin
  const fitArt = () => {
    const d = act().doc
    if (!d.cellGuide) return
    const root = d.bones.find((bn) => bn.parentId === null) ?? d.bones[0]
    const b = artBounds(d, root)
    if (!b || (b.w <= 0 && b.h <= 0)) return
    const sf = d.cellGuide.art / Math.max(b.w, b.h)
    // root.setup = T(x,y)·R(rot)·S(sf); world art-centre = (x,y) + R·(sf·localCentre) → solve =0 to centre
    const rot = (root.setup.rotation * Math.PI) / 180
    const lx = sf * b.cx, ly = sf * b.cy
    act().updateBoneSetup(root.id, { scaleX: sf, scaleY: sf, x: -(Math.cos(rot) * lx - Math.sin(rot) * ly), y: -(Math.sin(rot) * lx + Math.cos(rot) * ly) })
  }
  // frame the whole cell nicely in the viewport (zoom/pan so the cell box fills the view, centred)
  const fitCellToView = () => {
    const g = act().doc.cellGuide
    const cv = document.querySelector('canvas.viewport') as HTMLCanvasElement | null
    if (!g || !cv) return
    const r = cv.getBoundingClientRect()
    const zoom = Math.min(r.width, r.height) / (g.size * 1.18)
    act().setView({ zoom, panX: r.width / 2, panY: r.height / 2 })
  }

  const byId = new Map(doc.bones.map((b) => [b.id, b]))
  const depth = (id: string | null) => { let d = 0, p = id; while (p) { p = byId.get(p)?.parentId ?? null; if (p) d++ } return d }
  const imgName = (id: string | null) => (id ? doc.images.find((i) => i.id === id)?.name : null)

  const constraints = [
    ...(doc.ikConstraints ?? []).map((c) => ({ kind: 'IK', name: c.name, boneId: c.boneId })),
    ...(doc.transformConstraints ?? []).map((c) => ({ kind: 'Transform', name: c.name, boneId: c.targetId })),
    ...(doc.pathConstraints ?? []).map((c) => ({ kind: 'Path', name: c.name, boneId: c.boneId })),
    ...(doc.sliders ?? []).map((c) => ({ kind: 'Slider', name: c.name, boneId: c.boneId ?? null })),
  ]
  const drawSlots = [...doc.slots].filter((s) => !s.clip).sort((a, b) => a.order - b.order)
  const events = doc.animations.flatMap((a) => (a.events ?? []).map((e) => ({ ...e, animId: a.id, animName: a.name })))

  const Section = ({ k, icon, label, count, children }: { k: string; icon: string; label: string; count: number; children: ReactNode }) => (
    <div className="outl-sec">
      <div className="outl-head" onClick={() => toggle(k)}>
        <span className="outl-caret">{open[k] ? '▾' : '▸'}</span>{icon} {label}<span className="outl-count">{count}</span>
      </div>
      {open[k] && <div className="outl-items">{children}</div>}
    </div>
  )
  const Item = ({ on, onClick, style, children }: { on?: boolean; onClick?: () => void; style?: React.CSSProperties; children: ReactNode }) => (
    <div className={'outl-item' + (on ? ' on' : '')} style={style} onClick={onClick}>{children}</div>
  )
  const Empty = () => <div className="outl-empty">none</div>

  return (
    <div className="panel tool-panel outliner">
      <div className="outl-cell">
        <label className="outl-cell-toggle">
          <input type="checkbox" checked={!!cellGuide} onChange={(e) => setGuide(e.target.checked ? { size: cellGuide?.size ?? 256, art: cellGuide?.art ?? 200 } : null)} />
          ◳ Symbol cell guide
        </label>
        {cellGuide && (
          <div className="outl-cell-body">
            <label className="field"><span>cell</span>
              <input type="number" min={32} max={2048} step={8} value={cellGuide.size}
                onChange={(e) => { const size = +e.target.value || 256; setGuide({ size, art: Math.min(cellGuide.art, size) }) }} />
            </label>
            <label className="field"><span>art</span>
              <input type="number" min={16} max={cellGuide.size} step={8} value={cellGuide.art}
                onChange={(e) => setGuide({ size: cellGuide.size, art: Math.min(+e.target.value || cellGuide.size, cellGuide.size) })} />
            </label>
            <div className="outl-cell-btns">
              <button className="mini" onClick={fitArt} title="Scale + centre the rig so the art fills the inner art-safe box (FX glow excluded)">Fit art → box</button>
              <button className="mini" onClick={fitCellToView} title="Frame the whole cell in the viewport">Fit cell to view</button>
            </div>
          </div>
        )}
      </div>

      <Section k="bones" icon="🦴" label="Bones" count={doc.bones.length}>
        {doc.bones.map((b) => (
          <Item key={b.id} on={selBone === b.id} onClick={() => act().selectBone(b.id)} style={{ paddingLeft: 8 + depth(b.id) * 12 }}>{b.name}</Item>
        ))}
      </Section>

      <Section k="slots" icon="▢" label="Slots" count={doc.slots.length}>
        {doc.slots.map((s) => (
          <Item key={s.id} on={selSlot === s.id} onClick={() => act().selectSlot(s.id)}>
            {s.name}{s.imageId && <span className="outl-dim"> · {imgName(s.imageId)}</span>}{s.clip && <span className="outl-dim"> · clip</span>}
          </Item>
        ))}
      </Section>

      <Section k="constraints" icon="🔗" label="Constraints" count={constraints.length}>
        {constraints.length ? constraints.map((c, i) => (
          <Item key={i} onClick={() => c.boneId && act().selectBone(c.boneId)}><span className="outl-tag">{c.kind}</span>{c.name}</Item>
        )) : <Empty />}
      </Section>

      <Section k="draw" icon="☰" label="Draw order" count={drawSlots.length}>
        {drawSlots.map((s, i) => (
          <Item key={s.id} on={selSlot === s.id} onClick={() => act().selectSlot(s.id)}><span className="outl-dim">{i + 1}.</span> {s.name}</Item>
        ))}
      </Section>

      <Section k="skins" icon="👕" label="Skins" count={(doc.skins?.length ?? 0) + 1}>
        <Item on={!activeSkin} onClick={() => act().setActiveSkin(null)}>default</Item>
        {(doc.skins ?? []).map((sk) => (
          <Item key={sk.id} on={activeSkin === sk.id} onClick={() => act().setActiveSkin(sk.id)}>{sk.name}</Item>
        ))}
      </Section>

      <Section k="events" icon="◆" label="Events" count={events.length}>
        {events.length ? events.map((e, i) => (
          <Item key={i} onClick={() => act().setActiveAnimation(e.animId)}>{e.name}<span className="outl-dim"> · {e.animName} @{e.time}s</span></Item>
        )) : <Empty />}
      </Section>

      <Section k="animations" icon="🎬" label="Animations" count={doc.animations.length}>
        {doc.animations.length ? doc.animations.map((a) => (
          <Item key={a.id} on={activeAnim === a.id} onClick={() => act().setActiveAnimation(a.id)}>{a.name}<span className="outl-dim"> · {a.duration}s</span></Item>
        )) : <Empty />}
      </Section>

      <Section k="images" icon="🖼" label="Images" count={doc.images.length}>
        {doc.images.map((im) => (
          <Item key={im.id} onClick={() => { const slot = doc.slots.find((s) => s.imageId === im.id); if (slot) act().selectSlot(slot.id) }}>
            {im.name}<span className="outl-dim"> · {im.width}×{im.height}</span>
          </Item>
        ))}
      </Section>
    </div>
  )
}
