import { useEffect, useRef, useState } from 'react'
import { useStore, type GraphChannel } from '../store'
import { applyEasing } from '../engine/pose'
import { InfoDot } from './InfoDot'
import type { Animation, Keyframe } from '../types'

const CHANNELS: { key: GraphChannel; label: string; color: string }[] = [
  { key: 'rotation', label: 'rotation', color: '#e0623a' },
  { key: 'x', label: 'x', color: '#56a9e6' },
  { key: 'y', label: 'y', color: '#56c596' },
  { key: 'scaleX', label: 'scaleX', color: '#c98bdb' },
  { key: 'scaleY', label: 'scaleY', color: '#d6b24a' },
]
const PAD = 18
const DEF_BEZIER: [number, number, number, number] = [0.42, 0, 0.58, 1]
const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

type Drag =
  | { kind: 'key'; channel: GraphChannel; time: number }
  | { kind: 'h0' | 'h1'; channel: GraphChannel; time: number }
  | { kind: 'group'; origT: number; base: Keyframe[]; sel: number[] }
  | { kind: 'scale'; pivot: number; origT: number; base: Keyframe[]; sel: number[] }
  | { kind: 'marquee'; x0: number; y0: number; moved: boolean; add: boolean; baseSel: number[] }

/** Value-over-time curve (graph) editor for the selected bone — see the toolbar tooltips. */
export function GraphEditor({ anim }: { anim: Animation }) {
  const selectedBoneId = useStore((s) => s.selectedBoneId)
  const graphChannels = useStore((s) => s.graphChannels)
  const toggleGraphChannel = useStore((s) => s.toggleGraphChannel)
  const unify = useStore((s) => s.graphUnify)
  const setUnify = useStore((s) => s.setGraphUnify)
  const aligned = useStore((s) => s.graphAligned)
  const setAligned = useStore((s) => s.setGraphAligned)
  const selectedKey = useStore((s) => s.selectedKey)
  const playhead = useStore((s) => s.playhead)
  const setPlayhead = useStore((s) => s.setPlayhead)
  const selectKey = useStore((s) => s.selectKey)
  const moveKeyframeAndSet = useStore((s) => s.moveKeyframeAndSet)
  const setKeyBezier = useStore((s) => s.setKeyBezier)
  const setKeyEasing = useStore((s) => s.setKeyEasing)
  const insertKeyframe = useStore((s) => s.insertKeyframe)
  const shiftKeyframes = useStore((s) => s.shiftKeyframes)
  const deleteKeyframes = useStore((s) => s.deleteKeyframes)
  const scaleKeyframes = useStore((s) => s.scaleKeyframes)
  const copyKeys = useStore((s) => s.copyKeys)
  const pasteKeys = useStore((s) => s.pasteKeys)
  const flattenKeyframes = useStore((s) => s.flattenKeyframes)
  const matchLoopEnds = useStore((s) => s.matchLoopEnds)
  const fps = useStore((s) => s.doc.fps ?? 30)
  const tlZoom = useStore((s) => s.tlZoom) // shared horizontal time window
  const setupBone = useStore((s) => (s.selectedBoneId ? s.doc.bones.find((b) => b.id === s.selectedBoneId) ?? null : null))

  const track = selectedBoneId ? anim.tracks[selectedBoneId] : null
  const hasKeys = !!track && track.keys.length > 0

  const plotRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 600, h: 200 })
  useEffect(() => {
    const el = plotRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const [sel, setSel] = useState<number[]>([])
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [hud, setHud] = useState<{ x: number; y: number; text: string } | null>(null)
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null) // crosshair under the cursor
  const [keyTip, setKeyTip] = useState<{ x: number; y: number; text: string } | null>(null) // tooltip on a hovered key dot
  const [view, setView] = useState({ zoom: 1, pan: 0 }) // vertical value zoom/pan (around screen space)
  useEffect(() => { setSel([]); setView({ zoom: 1, pan: 0 }) }, [selectedBoneId, anim.id])

  const W = size.w, H = size.h
  const active = CHANNELS.filter((c) => graphChannels[c.key] && hasKeys)

  // per-channel padded range; or one shared range across active channels when "unify" is on
  const rawRange = (c: GraphChannel) => {
    let mn = Infinity, mx = -Infinity
    for (const k of track!.keys) { const v = k.value[c]; mn = Math.min(mn, v); mx = Math.max(mx, v) }
    if (mn === mx) { mn -= 1; mx += 1 }
    const p = (mx - mn) * 0.14
    return { min: mn - p, max: mx + p }
  }
  let shared = { min: -1, max: 1 }
  if (unify && active.length) {
    let mn = Infinity, mx = -Infinity
    for (const c of active) { const r = rawRange(c.key); mn = Math.min(mn, r.min); mx = Math.max(mx, r.max) }
    shared = { min: mn, max: mx }
  }
  const ranges: Record<string, { min: number; max: number }> = {}
  for (const c of active) ranges[c.key] = unify ? shared : rawRange(c.key)

  const winSpan = Math.max(1e-4, tlZoom.end - tlZoom.start) // visible fraction of the clip
  const tx = (t: number) => PAD + (((anim.duration ? t / anim.duration : 0) - tlZoom.start) / winSpan) * (W - 2 * PAD)
  const screenN = (n: number) => n * view.zoom + view.pan // value-normalized → screen-normalized
  const vy = (c: GraphChannel, v: number) => { const r = ranges[c]; const n = (v - r.min) / ((r.max - r.min) || 1); return PAD + (1 - screenN(n)) * (H - 2 * PAD) }
  const xToT = (px: number) => clamp((tlZoom.start + ((px - PAD) / ((W - 2 * PAD) || 1)) * winSpan) * anim.duration, 0, anim.duration)
  const yToV = (c: GraphChannel, py: number) => { const r = ranges[c]; const sN = 1 - (py - PAD) / ((H - 2 * PAD) || 1); const n = (sN - view.pan) / (view.zoom || 1); return r.min + n * (r.max - r.min) }
  const snapT = (t: number, free: boolean) => (free ? t : Math.round(t * fps) / fps)

  const ticks: number[] = []
  if (anim.duration > 0) {
    const visDur = winSpan * anim.duration
    const steps = [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10]
    const step = steps.find((s) => s >= visDur / 8) ?? Math.ceil(visDur / 8)
    const t0 = tlZoom.start * anim.duration, t1 = tlZoom.end * anim.duration
    for (let t = Math.ceil(t0 / step) * step; t <= t1 + 1e-6; t += step) ticks.push(+t.toFixed(3))
  }

  const channelPath = (c: GraphChannel) => {
    const ks = track!.keys
    const pt = (t: number, v: number) => `${tx(t).toFixed(1)},${vy(c, v).toFixed(1)}`
    let d = `M ${pt(ks[0].time, ks[0].value[c])}`
    for (let i = 0; i < ks.length - 1; i++) {
      const lo = ks[i], hi = ks[i + 1], v0 = lo.value[c], v1 = hi.value[c]
      if (lo.easing === 'step') { d += ` L ${pt(hi.time, v0)} L ${pt(hi.time, v1)}`; continue }
      const N = 18
      for (let s = 1; s <= N; s++) { const u = s / N; const e = applyEasing(lo.easing, u, lo.bezier); d += ` L ${pt(lo.time + u * (hi.time - lo.time), v0 + e * (v1 - v0))}` }
    }
    return d
  }

  // ---- drag ----
  const drag = useRef<Drag | null>(null)
  const rectOf = () => svgRef.current!.getBoundingClientRect()
  const onMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d || !svgRef.current || !selectedBoneId) return
    const rect = rectOf(), px = e.clientX - rect.left, py = e.clientY - rect.top, free = e.altKey
    if (d.kind === 'key') {
      const nt = snapT(xToT(px), free), nv = +yToV(d.channel, py).toFixed(2)
      moveKeyframeAndSet(selectedBoneId, d.time, nt, d.channel, nv); d.time = nt
      selectKey(selectedBoneId, nt); setPlayhead(nt)
      setHud({ x: tx(nt), y: py, text: `${nt.toFixed(2)}s · f${Math.round(nt * fps)} · ${d.channel} ${fmt(nv)}` })
    } else if (d.kind === 'group') {
      const nt = snapT(xToT(px), free), dt = nt - d.origT
      shiftKeyframes(selectedBoneId, d.base, d.sel, dt)
      setHud({ x: px, y: py, text: `${d.sel.length} keys · Δ${dt >= 0 ? '+' : ''}${dt.toFixed(2)}s` })
    } else if (d.kind === 'scale') {
      const nt = xToT(px), denom = d.origT - d.pivot
      const factor = Math.abs(denom) < 1e-4 ? 1 : (nt - d.pivot) / denom
      scaleKeyframes(selectedBoneId, d.base, d.sel, d.pivot, factor)
      setHud({ x: px, y: py, text: `scale ×${factor.toFixed(2)}` })
    } else if (d.kind === 'marquee') {
      d.moved = true
      const x = Math.min(d.x0, px), y = Math.min(d.y0, py), w = Math.abs(px - d.x0), h = Math.abs(py - d.y0)
      setMarquee({ x, y, w, h })
      const inside = new Set<number>(d.add ? d.baseSel : [])
      for (const c of active) for (const k of track!.keys) { const kx = tx(k.time), ky = vy(c.key, k.value[c.key]); if (kx >= x && kx <= x + w && ky >= y && ky <= y + h) inside.add(k.time) }
      setSel([...inside])
    } else {
      const ks = useStore.getState().doc.animations.find((a) => a.id === anim.id)?.tracks[selectedBoneId]?.keys
      if (!ks) return
      const i = ks.findIndex((k) => Math.abs(k.time - d.time) < 1e-4)
      if (i < 0 || i >= ks.length - 1) return
      const lo = ks[i], hi = ks[i + 1]
      const dt = (hi.time - lo.time) || 1, dv = (hi.value[d.channel] - lo.value[d.channel]) || 1
      const x = clamp((xToT(px) - lo.time) / dt, 0, 1)
      const y = (yToV(d.channel, py) - lo.value[d.channel]) / dv
      const cur = lo.bezier ?? DEF_BEZIER
      let nb: [number, number, number, number] = d.kind === 'h0' ? [x, y, cur[2], cur[3]] : [cur[0], cur[1], x, y]
      if (aligned) nb = d.kind === 'h0' ? [x, y, 1 - x, 1 - y] : [1 - x, 1 - y, x, y] // mirror the other handle
      setKeyBezier(selectedBoneId, lo.time, nb)
    }
  }
  const onUp = (e: PointerEvent) => {
    const d = drag.current
    if (d?.kind === 'marquee' && !d.moved) { setPlayhead(xToT(e.clientX - rectOf().left)); setSel([]) }
    drag.current = null; setMarquee(null); setHud(null)
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp)
  }
  const startDrag = (d: Drag) => { drag.current = d; window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp) }

  const onKeyDot = (e: React.PointerEvent, channel: GraphChannel, time: number) => {
    e.stopPropagation()
    if (!selectedBoneId) return
    if (e.shiftKey) { setSel((s) => (s.includes(time) ? s.filter((t) => t !== time) : [...s, time])); selectKey(selectedBoneId, time); return } // additive toggle
    if (sel.length > 1 && sel.includes(time)) startDrag({ kind: 'group', origT: time, base: track!.keys.map((k) => ({ ...k, value: { ...k.value } })), sel })
    else { setSel([]); selectKey(selectedBoneId, time); startDrag({ kind: 'key', channel, time }) }
  }
  const onBgDown = (e: React.PointerEvent) => { const rect = rectOf(); startDrag({ kind: 'marquee', x0: e.clientX - rect.left, y0: e.clientY - rect.top, moved: false, add: e.shiftKey, baseSel: sel }) }
  const onPlotHover = (e: React.PointerEvent) => { if (drag.current) return; setHover({ x: e.clientX - rectOf().left, t: xToT(e.clientX - rectOf().left) }) }
  const onBgDblClick = (e: React.MouseEvent) => {
    if (!selectedBoneId) return
    const rect = rectOf(); insertKeyframe(selectedBoneId, snapT(xToT(e.clientX - rect.left), e.altKey))
  }
  const onWheel = (e: React.WheelEvent) => {
    if (!hasKeys) return
    const py = e.clientY - rectOf().top, sc = 1 - (py - PAD) / ((H - 2 * PAD) || 1)
    if (e.shiftKey) { setView((v) => ({ ...v, pan: v.pan - e.deltaY * 0.0015 })) } // pan
    else { setView((v) => { const z = clamp(v.zoom * Math.exp(-e.deltaY * 0.0012), 0.2, 30); return { zoom: z, pan: sc - ((sc - v.pan) / v.zoom) * z } }) }
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!selectedBoneId || !track) return
    const times = sel.length ? sel : selectedKey?.boneId === selectedBoneId ? [selectedKey.time] : []
    const handled = () => { e.preventDefault(); e.stopPropagation() } // keep the graph's keys off the bone-nudge global handler
    if ((e.key === 'Delete' || e.key === 'Backspace') && times.length) { handled(); deleteKeyframes(selectedBoneId, times); setSel([]) }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'c' && times.length) { handled(); copyKeys(selectedBoneId, times) }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'v') { handled(); pasteKeys(selectedBoneId, playhead) }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && times.length) {
      handled()
      const dt = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1) / fps
      shiftKeyframes(selectedBoneId, track.keys.map((k) => ({ ...k, value: { ...k.value } })), times, dt)
      const moved = times.map((t) => clamp(t + dt, 0, anim.duration))
      if (sel.length) setSel(moved); else if (selectedKey) selectKey(selectedBoneId, moved[0])
    }
  }
  const flattenSel = () => {
    const times = sel.length ? sel : selectedKey?.boneId === selectedBoneId ? [selectedKey.time] : []
    if (selectedBoneId && times.length >= 2) flattenKeyframes(selectedBoneId, times, active.map((c) => c.key))
  }

  // selected key + its outgoing bezier handles
  const selIdx = selectedKey && track ? track.keys.findIndex((k) => Math.abs(k.time - selectedKey.time) < 1e-4) : -1
  const selKeyObj = selIdx >= 0 ? track!.keys[selIdx] : null
  const showHandles = selectedKey?.boneId === selectedBoneId && selIdx >= 0 && selIdx < (track?.keys.length ?? 0) - 1 && selKeyObj!.easing === 'bezier'
  const setTangent = (mode: 'smooth' | 'flat' | 'linear' | 'step') => {
    if (!selectedBoneId || !selectedKey) return
    if (mode === 'linear' || mode === 'step') setKeyEasing(selectedBoneId, selectedKey.time, mode)
    else { setKeyEasing(selectedBoneId, selectedKey.time, 'bezier'); setKeyBezier(selectedBoneId, selectedKey.time, mode === 'smooth' ? [0.42, 0, 0.58, 1] : [0.5, 0, 0.5, 1]) }
  }
  // persistent selection bounds (for the time-scale handles)
  const selBounds = sel.length > 1 ? { min: Math.min(...sel), max: Math.max(...sel) } : null

  return (
    <div className="tl-graph">
      <div className="tl-graph-bar">
        <button className={'mini' + (unify ? ' on' : '')} onClick={() => setUnify(!unify)} title="Plot all channels on one shared value axis (vs each auto-fit to its own range)">⊟ Unify</button>
        <button className={'mini' + (aligned ? ' on' : '')} onClick={() => setAligned(!aligned)} title="Aligned handles: dragging one bezier handle mirrors the other (symmetric easing)">⇔ Aligned</button>
        <button className="mini" onClick={() => setView({ zoom: 1, pan: 0 })} title="Reset the vertical value zoom/pan (wheel = zoom, Shift+wheel = pan)">⤢ Fit</button>
        {selKeyObj && (
          <>
            <span className="tl-sep" />
            <span className="graph-bar-lbl">tangent:</span>
            <button className="mini" onClick={() => setTangent('smooth')} title="Smooth S-curve (easeInOut)">∿ Smooth</button>
            <button className="mini" onClick={() => setTangent('flat')} title="Flat tangents — slow into & out of the key">⏛ Flat</button>
            <button className="mini" onClick={() => setTangent('linear')} title="Linear segment">／ Linear</button>
            <button className="mini" onClick={() => setTangent('step')} title="Step / hold">⊓ Step</button>
          </>
        )}
        <span className="tl-sep" />
        <button className="mini" disabled={!sel.length && selectedKey?.boneId !== selectedBoneId} onClick={() => selectedBoneId && copyKeys(selectedBoneId, sel.length ? sel : selectedKey ? [selectedKey.time] : [])} title="Copy selected keys (Ctrl+C)">⧉ Copy</button>
        <button className="mini" onClick={() => selectedBoneId && pasteKeys(selectedBoneId, playhead)} title="Paste keys at the playhead (Ctrl+V)">⎘ Paste</button>
        <button className="mini" disabled={sel.length < 2} onClick={flattenSel} title="Flatten — level the selected keys to their average value (a hold)">▬ Flatten</button>
        <button className="mini" disabled={!hasKeys} onClick={() => selectedBoneId && matchLoopEnds(selectedBoneId)} title="Match loop ends — copy the first key's value onto the last so the clip loops seamlessly">↻ Match ends</button>
      </div>

      <div className="tl-graph-legend">
        {CHANNELS.map((c) => (
          <button key={c.key} className={'graph-chan' + (graphChannels[c.key] ? ' on' : '')} onClick={() => toggleGraphChannel(c.key)} title={`Show/hide ${c.label}`}>
            <span className="graph-dot" style={{ background: graphChannels[c.key] ? c.color : 'transparent', borderColor: c.color }} />
            <span className="graph-chan-name">{c.label}</span>
            {active.some((a) => a.key === c.key) && <span className="graph-chan-range" style={{ color: c.color }}>{fmt(ranges[c.key].min)}…{fmt(ranges[c.key].max)}</span>}
          </button>
        ))}
        {!selectedBoneId && <div className="hint" style={{ marginTop: 6 }}>Select a bone to graph its channels.</div>}
        {selectedBoneId && !hasKeys && <div className="hint" style={{ marginTop: 6 }}>No keys — double-click the plot to add one.</div>}
        {hasKeys && (
          <div className="hint" style={{ marginTop: 6, fontSize: 10 }}>
            Editing
            <InfoDot>
              <b>Drag</b> keys to retime/revalue (snaps to other keys; hold <b>Alt</b> for free). <b>Box-select</b> empty
              space to retime/scale a group. <b>Double-click</b> empty plot to add a key. <b>Del</b> removes,{' '}
              <b>Ctrl+C / Ctrl+V</b> copy &amp; paste at the playhead.
            </InfoDot>
          </div>
        )}
      </div>

      <div className="tl-graph-plot" ref={plotRef} tabIndex={0} onKeyDown={onKeyDown} onWheel={onWheel} onPointerMove={onPlotHover} onPointerLeave={() => setHover(null)}>
        <svg ref={svgRef} width={W} height={H} onPointerDown={onBgDown} onDoubleClick={onBgDblClick} style={{ display: 'block' }}>
          {ticks.map((t) => (
            <g key={'t' + t}>
              <line x1={tx(t)} y1={PAD} x2={tx(t)} y2={H - PAD} className="graph-grid" />
              <text x={tx(t) + 2} y={11} className="graph-tlabel">{Number.isInteger(t) ? `${t}s` : t}</text>
            </g>
          ))}
          {/* value-axis gridlines + labels (meaningful on the shared axis when Unify is on) */}
          {unify && active.length > 0 && [0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = PAD + f * (H - 2 * PAD)
            return <g key={'vg' + f}><line x1={PAD} y1={y} x2={W - PAD} y2={y} className="graph-grid" /><text x={PAD + 2} y={y - 2} className="graph-vlabel">{fmt(yToV(active[0].key, y))}</text></g>
          })}
          {/* faint setup/rest reference line per channel — shows how far each curve deviates from rest */}
          {setupBone && active.map((c) => {
            const rest = setupBone.setup[c.key]
            const y = vy(c.key, rest)
            if (y < PAD - 1 || y > H - PAD + 1) return null
            return <line key={'rest' + c.key} x1={PAD} y1={y} x2={W - PAD} y2={y} stroke={c.color} strokeWidth={1} strokeDasharray="2 5" opacity={0.3} />
          })}
          {active.map((c) => <path key={'p' + c.key} d={channelPath(c.key)} fill="none" stroke={c.color} strokeWidth={1.6} opacity={0.95} />)}
          {active.map((c) => track!.keys.map((k) => {
            const isSel = selectedKey?.boneId === selectedBoneId && Math.abs(k.time - selectedKey.time) < 1e-4
            const inBox = sel.includes(k.time)
            return (
              <circle key={c.key + k.time} cx={tx(k.time)} cy={vy(c.key, k.value[c.key])} r={isSel || inBox ? 5 : 4}
                fill={isSel ? '#fff' : inBox ? '#9ad0ff' : c.color} stroke="#0b1118" strokeWidth={1.5} style={{ cursor: 'move' }}
                onPointerDown={(e) => onKeyDot(e, c.key, k.time)}
                onPointerEnter={() => !drag.current && setKeyTip({ x: tx(k.time), y: vy(c.key, k.value[c.key]), text: `${c.label} ${fmt(k.value[c.key])} @ ${k.time.toFixed(2)}s` })}
                onPointerLeave={() => setKeyTip(null)}
                onDoubleClick={(e) => { e.stopPropagation(); deleteKeyframes(selectedBoneId!, [k.time]) }} />
            )
          }))}
          {showHandles && active.map((c) => {
            const ks = track!.keys, lo = ks[selIdx], hi = ks[selIdx + 1], v0 = lo.value[c.key], v1 = hi.value[c.key]
            if (v0 === v1) return null
            const bz = lo.bezier ?? DEF_BEZIER, dt = hi.time - lo.time, dv = v1 - v0
            const h0 = { x: tx(lo.time + bz[0] * dt), y: vy(c.key, v0 + bz[1] * dv) }
            const h1 = { x: tx(lo.time + bz[2] * dt), y: vy(c.key, v0 + bz[3] * dv) }
            const a0 = { x: tx(lo.time), y: vy(c.key, v0) }, a1 = { x: tx(hi.time), y: vy(c.key, v1) }
            return (
              <g key={'h' + c.key}>
                <line x1={a0.x} y1={a0.y} x2={h0.x} y2={h0.y} className="graph-handle-line" />
                <line x1={a1.x} y1={a1.y} x2={h1.x} y2={h1.y} className="graph-handle-line" />
                <circle cx={h0.x} cy={h0.y} r={4} className="graph-handle" onPointerDown={(e) => { e.stopPropagation(); startDrag({ kind: 'h0', channel: c.key, time: lo.time }) }} />
                <circle cx={h1.x} cy={h1.y} r={4} className="graph-handle" onPointerDown={(e) => { e.stopPropagation(); startDrag({ kind: 'h1', channel: c.key, time: lo.time }) }} />
              </g>
            )
          })}
          {/* persistent box around a multi-selection, with time-scale handles on each edge */}
          {selBounds && (
            <g>
              <rect x={tx(selBounds.min)} y={PAD} width={tx(selBounds.max) - tx(selBounds.min)} height={H - 2 * PAD} className="graph-selbox" />
              {(['l', 'r'] as const).map((edge) => {
                const t = edge === 'l' ? selBounds.min : selBounds.max
                return <rect key={edge} x={tx(t) - 3} y={PAD} width={6} height={H - 2 * PAD} className="graph-scale-handle"
                  onPointerDown={(e) => { e.stopPropagation(); startDrag({ kind: 'scale', pivot: edge === 'l' ? selBounds.max : selBounds.min, origT: t, base: track!.keys.map((k) => ({ ...k, value: { ...k.value } })), sel }) }} />
              })}
            </g>
          )}
          {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className="graph-marquee" />}
          {hover && !marquee && <line x1={hover.x} y1={0} x2={hover.x} y2={H} className="graph-crosshair" />}
          <line x1={tx(playhead)} y1={0} x2={tx(playhead)} y2={H} className="graph-playhead" />
        </svg>
        {hover && !hud && !marquee && <div className="graph-hud dim" style={{ left: Math.min(W - 90, hover.x + 6), top: 2 }}>{hover.t.toFixed(2)}s · f{Math.round(hover.t * fps)}</div>}
        {keyTip && !hud && <div className="graph-hud" style={{ left: Math.min(W - 130, Math.max(0, keyTip.x + 8)), top: Math.max(0, keyTip.y - 24) }}>{keyTip.text}</div>}
        {hud && <div className="graph-hud" style={{ left: Math.min(W - 130, Math.max(0, hud.x + 8)), top: Math.max(0, hud.y - 26) }}>{hud.text}</div>}
      </div>
    </div>
  )
}
