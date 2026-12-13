import { memo, useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Bone, BoneTrack } from '../types'
import { CurveEditor } from './CurveEditor'
import { Menu } from './Menu'

// The playhead position is written as a CSS variable on the dope-sheet grid instead of being
// rendered through React — during playback/scrubbing it's the ONLY thing that moves, and this
// keeps the (potentially 100+) rows from re-rendering 60× a second on big imported rigs.
const PLAYHEAD_LEFT = { left: 'var(--tl-ph, -10%)' } as const

/** Invisible marker that keeps --tl-ph updated on its parent grid, outside React rendering. */
function PlayheadSync() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    type S = ReturnType<typeof useStore.getState>
    const update = (s: S) => {
      const grid = ref.current?.parentElement
      if (!grid) return
      const anim = s.doc.animations.find((a) => a.id === s.activeAnimationId)
      const span = Math.max(1e-4, s.tlZoom.end - s.tlZoom.start)
      const p = anim ? ((s.playhead / anim.duration - s.tlZoom.start) / span) * 100 : 0
      grid.style.setProperty('--tl-ph', `${p}%`)
    }
    update(useStore.getState())
    return useStore.subscribe(update)
  }, [])
  return <span ref={ref} style={{ display: 'none' }} />
}

// Handlers the memoized rows call — kept behind a ref with a stable identity so a re-render of
// Timeline (fresh closures) doesn't invalidate every row's memo.
interface RowApi {
  selectBone: (id: string) => void
  scrub: (e: React.MouseEvent) => void
  startMarquee: (e: React.MouseEvent) => void
  keyDrag: (e: React.MouseEvent, boneId: string, time: number) => void
  deleteKeyframe: (boneId: string, time: number) => void
}

/** One dope-sheet bone row. Memoized: during a recorded pose-drag only the POSED bone's track
 * object changes (docs update immutably), so only that row re-renders. */
const BoneRow = memo(function BoneRow(props: {
  bone: Bone
  track: BoneTrack | undefined
  sel: boolean
  selKeyTime: number | null
  dopeTimes: number[] | undefined
  start: number
  span: number
  duration: number
  api: React.MutableRefObject<RowApi>
}) {
  const { bone, track, sel, selKeyTime, dopeTimes, start, span, duration, api } = props
  const pct = (t: number) => ((t / duration - start) / span) * 100
  return (
    <div className="tl-row" style={{ display: 'contents' }}>
      <div className={'tl-label-col' + (sel ? ' sel' : '')} onClick={() => api.current.selectBone(bone.id)}>
        {bone.name}
      </div>
      <div
        className={'tl-track' + (sel ? ' sel' : '')}
        onMouseDown={(e) => {
          if (e.shiftKey) { api.current.startMarquee(e); return } // Shift+drag = box-select across rows
          api.current.selectBone(bone.id)
          api.current.scrub(e)
        }}
      >
        <div className="playhead thin" style={PLAYHEAD_LEFT} />
        {track?.keys.map((k, ki) => {
          const isSel = selKeyTime !== null && Math.abs(selKeyTime - k.time) < 1e-4
          const inBox = (dopeTimes ?? []).some((t) => Math.abs(t - k.time) < 1e-4)
          return (
            <div
              key={`${k.time}-${ki}`}
              className={
                'key tl-bonekey' +
                (isSel ? ' sel' : '') +
                (inBox ? ' dsel' : '') +
                (k.easing === 'step' ? ' step' : '')
              }
              data-bone={bone.id}
              data-time={k.time}
              style={{ left: `${pct(k.time)}%` }}
              title={`${k.time.toFixed(2)}s · ${k.easing} — drag to retime (Alt = free), double-click to delete; Shift+drag empty track to box-select`}
              onMouseDown={(e) => api.current.keyDrag(e, bone.id, k.time)}
              onDoubleClick={(e) => {
                e.stopPropagation()
                api.current.deleteKeyframe(bone.id, k.time)
              }}
            />
          )
        })}
      </div>
    </div>
  )
})

/** The transport's time readout — the only text that changes every frame, isolated here. */
function TimeReadout({ fps }: { fps: number }) {
  const playhead = useStore((s) => s.playhead)
  return <span className="time">{playhead.toFixed(2)}s · f{Math.round(playhead * fps)}</span>
}

export function Timeline() {
  const doc = useStore((s) => s.doc)
  const mode = useStore((s) => s.mode)
  const activeAnimationId = useStore((s) => s.activeAnimationId)
  // NOTE: deliberately NOT subscribed to `playhead` — the dope sheet would re-render every
  // playback/scrub frame. PlayheadSync moves the playhead lines via a CSS var instead, and
  // handlers read useStore.getState().playhead at call time.
  const playing = useStore((s) => s.playing)
  const selectedBoneId = useStore((s) => s.selectedBoneId)
  const selectedSlotId = useStore((s) => s.selectedSlotId)

  const selectedKey = useStore((s) => s.selectedKey)
  const onionSkin = useStore((s) => s.onionSkin)
  const clipboardKey = useStore((s) => s.clipboardKey)

  const createAnimation = useStore((s) => s.createAnimation)
  const duplicateAnimation = useStore((s) => s.duplicateAnimation)
  const deleteAnimation = useStore((s) => s.deleteAnimation)
  const moveAnimation = useStore((s) => s.moveAnimation)
  const setRootMotion = useStore((s) => s.setRootMotion)
  const addEvent = useStore((s) => s.addEvent)
  const deleteEvent = useStore((s) => s.deleteEvent)
  const setEventName = useStore((s) => s.setEventName)
  const setEventPayload = useStore((s) => s.setEventPayload)
  const setActiveAnimation = useStore((s) => s.setActiveAnimation)
  const previewLayers = useStore((s) => s.previewLayers)
  const addPreviewLayer = useStore((s) => s.addPreviewLayer)
  const removePreviewLayer = useStore((s) => s.removePreviewLayer)
  const setPreviewLayerAlpha = useStore((s) => s.setPreviewLayerAlpha)
  const clearPreviewLayers = useStore((s) => s.clearPreviewLayers)
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const setAnimationDuration = useStore((s) => s.setAnimationDuration)
  const renameAnimation = useStore((s) => s.renameAnimation)
  const setPlayhead = useStore((s) => s.setPlayhead)
  const setPlaying = useStore((s) => s.setPlaying)
  const insertKeyframe = useStore((s) => s.insertKeyframe)
  const deleteKeyframe = useStore((s) => s.deleteKeyframe)
  const moveKeyframe = useStore((s) => s.moveKeyframe)
  const shiftKeyframes = useStore((s) => s.shiftKeyframes)
  const scaleKeyframes = useStore((s) => s.scaleKeyframes)
  const deleteKeyframes = useStore((s) => s.deleteKeyframes)
  const tlZoom = useStore((s) => s.tlZoom)
  const setTlZoom = useStore((s) => s.setTlZoom)
  const selectBone = useStore((s) => s.selectBone)
  const selectSlot = useStore((s) => s.selectSlot)
  const deleteDeformKey = useStore((s) => s.deleteDeformKey)
  const deleteColorKey = useStore((s) => s.deleteColorKey)
  const deleteAttachmentKey = useStore((s) => s.deleteAttachmentKey)
  const deleteDrawOrderKey = useStore((s) => s.deleteDrawOrderKey)
  const deleteIkKey = useStore((s) => s.deleteIkKey)
  const deleteIkMixKey = useStore((s) => s.deleteIkMixKey)
  const deleteSliderKey = useStore((s) => s.deleteSliderKey)
  const deleteTransformMixKey = useStore((s) => s.deleteTransformMixKey)
  const selectKey = useStore((s) => s.selectKey)
  const setKeyEasing = useStore((s) => s.setKeyEasing)
  const setKeyBezier = useStore((s) => s.setKeyBezier)
  const defaultEasing = useStore((s) => s.defaultEasing)
  const setDefaultEasing = useStore((s) => s.setDefaultEasing)
  const copyKey = useStore((s) => s.copyKey)
  const pasteKey = useStore((s) => s.pasteKey)
  const setOnionSkin = useStore((s) => s.setOnionSkin)
  const setFps = useStore((s) => s.setFps)
  const copyPose = useStore((s) => s.copyPose)
  const pastePose = useStore((s) => s.pastePose)
  const mirrorPose = useStore((s) => s.mirrorPose)
  const bakeIkToFk = useStore((s) => s.bakeIkToFk)
  const setAnimIkEnabled = useStore((s) => s.setAnimIkEnabled)
  const makeWalkCycle = useStore((s) => s.makeWalkCycle)
  const clipboardPose = useStore((s) => s.clipboardPose)
  const hasIk = useStore((s) => (s.doc.ikConstraints?.length ?? 0) > 0)

  const anim = doc.animations.find((a) => a.id === activeAnimationId) ?? null
  const selEvent = anim?.events?.find((e) => e.id === selectedEventId) ?? null

  // resolve the easing of the currently selected keyframe
  const selKeyObj =
    selectedKey && anim
      ? anim.tracks[selectedKey.boneId]?.keys.find(
          (k) => Math.abs(k.time - selectedKey.time) < 1e-4,
        )
      : null

  // ---- visible time window (shared zoom) ----
  const winSpan = Math.max(1e-4, tlZoom.end - tlZoom.start)
  const winT = (frac: number) => (anim ? (tlZoom.start + frac * winSpan) * anim.duration : 0) // window fraction → time
  // pixel→time within a track/ruler element
  const xToTime = (rect: DOMRect, clientX: number) => winT(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))

  // scrub the playhead — click AND drag across a track / ruler
  const scrubAt = (rect: DOMRect, clientX: number) => { if (anim) setPlayhead(xToTime(rect, clientX)) }
  const scrub = (e: React.MouseEvent) => {
    if (!anim) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    scrubAt(rect, e.clientX)
    const move = (ev: MouseEvent) => scrubAt(rect, ev.clientX)
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // time → % within the visible window (off-window keys land <0 or >100 and are clipped)
  const pct = (t: number) => (anim ? ((t / anim.duration - tlZoom.start) / winSpan) * 100 : 0)

  // wheel over the ruler/tracks: zoom the time window around the cursor; Shift+wheel pans
  const tlWheel = (e: React.WheelEvent) => {
    if (!anim) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const cf = tlZoom.start + Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * winSpan // cursor fraction
    if (e.shiftKey) {
      const d = (e.deltaY * 0.0008) * winSpan
      let s = tlZoom.start + d, en = tlZoom.end + d
      if (s < 0) { en -= s; s = 0 } if (en > 1) { s -= en - 1; en = 1 }
      setTlZoom({ start: Math.max(0, s), end: Math.min(1, en) })
    } else {
      const f = Math.exp(e.deltaY * 0.0012)
      let s = cf - (cf - tlZoom.start) * f, en = cf + (tlZoom.end - cf) * f
      s = Math.max(0, s); en = Math.min(1, en)
      if (en - s > 0.01) setTlZoom({ start: s, end: en }) // keep at least 1% of the clip visible
    }
  }
  const fitTime = () => setTlZoom({ start: 0, end: 1 })
  const zoomed = tlZoom.start > 0.001 || tlZoom.end < 0.999

  // evenly-spaced ruler ticks within the visible window (~8 labels)
  const ruler = (() => {
    if (!anim) return [] as number[]
    const visDur = winSpan * anim.duration
    const steps = [0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10]
    const want = visDur / 8
    const step = steps.find((s) => s >= want) ?? Math.ceil(want)
    const t0 = tlZoom.start * anim.duration, t1 = tlZoom.end * anim.duration
    const ticks: number[] = []
    for (let t = Math.ceil(t0 / step) * step; t <= t1 + 1e-6; t += step) ticks.push(Math.round(t * 1000) / 1000)
    return ticks
  })()
  const FPS = doc.fps ?? 30 // playhead label shows frames too

  // dope-sheet filter: search by name + "animated only"
  const [boneFilter, setBoneFilter] = useState('')
  const [animatedOnly, setAnimatedOnly] = useState(false)
  const [compact, setCompact] = useState(false) // hide per-slot/constraint sub-track rows
  // dope-sheet box-selection: boneId -> selected key times (across rows). Shift+drag a track to box-select.
  const [dopeSel, setDopeSel] = useState<Record<string, number[]>>({})
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const dopeSelCount = Object.values(dopeSel).reduce((a, arr) => a + arr.length, 0)
  const bones: Bone[] = doc.bones.filter(
    (b) =>
      (!animatedOnly || (anim?.tracks[b.id]?.keys.length ?? 0) > 0) &&
      (!boneFilter || b.name.toLowerCase().includes(boneFilter.toLowerCase())),
  )

  // drag a dope-sheet key dot to retime it (snaps to frames; Alt = free). A plain click just selects.
  // If the key is part of a box-selection, drag retimes the WHOLE selection together.
  const keyDrag = (e: React.MouseEvent, boneId: string, time: number) => {
    e.stopPropagation()
    if (!anim) return
    const rect = ((e.currentTarget as HTMLElement).parentElement as HTMLElement).getBoundingClientRect()
    const inSel = (dopeSel[boneId] ?? []).some((t) => Math.abs(t - time) < 1e-4)
    if (inSel && dopeSelCount > 1) { // group retime
      const snap: Record<string, typeof anim.tracks[string]['keys']> = {}
      for (const b of Object.keys(dopeSel)) snap[b] = anim.tracks[b].keys.map((k) => ({ ...k, value: { ...k.value } }))
      const move = (ev: MouseEvent) => {
        let nt = xToTime(rect, ev.clientX); if (!ev.altKey) nt = Math.round(nt * FPS) / FPS
        const dt = nt - time
        for (const [b, times] of Object.entries(dopeSel)) shiftKeyframes(b, snap[b], times, dt)
      }
      const up = () => {
        const lastEv = { ...dopeSel } // shift the stored selection times by the net delta on release — recompute from DOM next select
        void lastEv; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); setDopeSel({})
      }
      window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
      return
    }
    setDopeSel({}); selectBone(boneId); selectKey(boneId, time); setPlayhead(time)
    let curT = time
    const move = (ev: MouseEvent) => {
      let nt = xToTime(rect, ev.clientX)
      if (!ev.altKey) nt = Math.round(nt * FPS) / FPS
      if (Math.abs(nt - curT) > 1e-4) { moveKeyframe(boneId, curT, nt); curT = nt; selectKey(boneId, nt); setPlayhead(nt) }
    }
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }

  // Shift+drag a track to box-select bone keys across rows (screen-space hit-test of the .tl-bonekey dots)
  const startMarquee = (e: React.MouseEvent) => {
    const x0 = e.clientX, y0 = e.clientY
    const move = (ev: MouseEvent) => {
      const x = Math.min(x0, ev.clientX), y = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0)
      setMarquee({ x, y, w, h })
      const sel: Record<string, number[]> = {}
      document.querySelectorAll<HTMLElement>('.tl-bonekey').forEach((el) => {
        const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2
        if (cx >= x && cx <= x + w && cy >= y && cy <= y + h) (sel[el.dataset.bone!] ??= []).push(+el.dataset.time!)
      })
      setDopeSel(sel)
    }
    const up = () => { setMarquee(null); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }
  const deleteDopeSel = () => { for (const [b, times] of Object.entries(dopeSel)) deleteKeyframes(b, times); setDopeSel({}) }

  // time span of the current dope-sheet selection (across all selected rows)
  const dopeSpan = (() => {
    let lo = Infinity, hi = -Infinity
    for (const times of Object.values(dopeSel)) for (const t of times) { if (t < lo) lo = t; if (t > hi) hi = t }
    return Number.isFinite(lo) && hi > lo ? { lo, hi } : null
  })()

  // Drag to stretch/compress the timing of the selected keys. Anchor the earliest key (lo) and
  // scale every selected key's distance from it — drag right = expand, left = compress. Re-applies
  // from a fresh snapshot each move so it's a live, reversible preview; commits on release.
  const scaleDrag = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!anim || !dopeSpan) return
    const pivot = dopeSpan.lo
    const startX = e.clientX
    const snap: Record<string, typeof anim.tracks[string]['keys']> = {}
    for (const b of Object.keys(dopeSel)) if (anim.tracks[b]) snap[b] = anim.tracks[b].keys.map((k) => ({ ...k, value: { ...k.value } }))
    const move = (ev: MouseEvent) => {
      // ~220px of travel doubles/halves; clamp so keys can't cross the pivot or invert
      const factor = Math.max(0.05, 1 + (ev.clientX - startX) / 220)
      for (const [b, times] of Object.entries(dopeSel)) if (snap[b]) scaleKeyframes(b, snap[b], times, pivot, factor, ev.altKey ? undefined : FPS)
    }
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); setDopeSel({}) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }

  // ---- transport: frame step + jump to prev/next keyframe (across all tracks) ----
  const stepFrame = (d: number) => {
    if (anim) setPlayhead(Math.max(0, Math.min(anim.duration, useStore.getState().playhead + d / FPS)))
  }
  const allKeyTimes = (): number[] => {
    if (!anim) return []
    const ts = new Set<number>()
    const add = (arr?: { time: number }[]) => arr?.forEach((k) => ts.add(+k.time.toFixed(4)))
    Object.values(anim.tracks).forEach((tr) => add(tr.keys))
    Object.values(anim.deformTracks ?? {}).forEach((tr) => add(tr.keys))
    Object.values(anim.attachmentTracks ?? {}).forEach((tr) => add(tr.keys))
    add(anim.drawOrderTrack?.keys)
    Object.values(anim.ikTracks ?? {}).forEach((tr) => add(tr.keys))
    Object.values(anim.sliderTracks ?? {}).forEach((tr) => add(tr.keys))
    Object.values(anim.transformTracks ?? {}).forEach((tr) => add(tr.keys))
    add(anim.events)
    return [...ts].sort((a, b) => a - b)
  }
  const jumpKey = (dir: -1 | 1) => {
    const ts = allKeyTimes()
    const ph = useStore.getState().playhead
    const t = dir < 0 ? [...ts].reverse().find((x) => x < ph - 1e-4) : ts.find((x) => x > ph + 1e-4)
    if (t !== undefined) setPlayhead(t)
  }

  // stable handler bridge for the memoized rows (fresh closures each render, same identity)
  const rowApi = useRef<RowApi>({ selectBone, scrub, startMarquee, keyDrag, deleteKeyframe })
  rowApi.current = { selectBone, scrub, startMarquee, keyDrag, deleteKeyframe }

  return (
    <div className="panel timeline">
      <div className="panel-head timeline-head">
        <span title="This is the dope sheet — keys per bone & property. Box-select (Shift+drag), then retime or ⟷ scale the selection.">Timeline · Dope Sheet</span>
        <Menu label={`🎬 ${anim?.name ?? 'Clips'} ▾`} title="Animation clips — switch, duplicate, reorder, delete">
          {doc.animations.length === 0 && <div className="menu-row">No animations yet.</div>}
          {doc.animations.map((a, i) => (
            <div
              key={a.id}
              className={'clip-row' + (a.id === activeAnimationId ? ' on' : '')}
              onClick={(e) => e.stopPropagation()}
            >
              <button className="clip-name" onClick={() => setActiveAnimation(a.id)}>
                {a.name}
              </button>
              <button className="mini" title="Duplicate" onClick={() => duplicateAnimation(a.id)}>⧉</button>
              <button className="mini" title="Move up" disabled={i === 0} onClick={() => moveAnimation(a.id, -1)}>↑</button>
              <button className="mini" title="Move down" disabled={i === doc.animations.length - 1} onClick={() => moveAnimation(a.id, 1)}>↓</button>
              <button className="mini danger" title="Delete" onClick={() => deleteAnimation(a.id)}>✕</button>
            </div>
          ))}
        </Menu>
        <button className="mini" onClick={() => createAnimation()}>
          + New
        </button>
        <button className="mini" onClick={() => useStore.getState().setPresetsOpen(true)} title="Motion presets: add a ready-made walk, run, jump, attack, idle… to your rig">
          ✨ Presets
        </button>
        {doc.animations.length > 1 && (
          <Menu label={`🎚 Layers${previewLayers.length ? ` (${previewLayers.length})` : ''} ▾`} title="Preview-only: layer other clips on top of this one (e.g. aim while running). Each overlay only affects the bones it keyframes. Doesn't change the saved clip — export still writes separate clips your runtime layers.">
            <div className="menu-row" style={{ maxWidth: 250, whiteSpace: 'normal' }}>
              Overlay clips on top of <b>{anim?.name ?? '(none)'}</b> — preview only:
            </div>
            {doc.animations.filter((a) => a.id !== activeAnimationId).map((a) => {
              const layer = previewLayers.find((l) => l.animId === a.id)
              return (
                <div key={a.id} className="clip-row layer-row" onClick={(e) => e.stopPropagation()}>
                  <label className="layer-toggle">
                    <input type="checkbox" checked={!!layer} onChange={(e) => (e.target.checked ? addPreviewLayer(a.id) : removePreviewLayer(a.id))} />
                    {a.name}
                  </label>
                  {layer && (
                    <input className="layer-alpha" type="range" min={0} max={1} step={0.05} value={layer.alpha}
                      title={`blend ${Math.round(layer.alpha * 100)}%`} onChange={(e) => setPreviewLayerAlpha(a.id, +e.target.value)} />
                  )}
                </div>
              )
            })}
            {previewLayers.length > 0 && <button className="mini" onClick={() => clearPreviewLayers()}>clear layers</button>}
          </Menu>
        )}
        {anim && (
          <>
            <input
              className="anim-name"
              value={anim.name}
              onChange={(e) => renameAnimation(anim.id, e.target.value)}
            />
            <label className="field inline">
              <span>dur</span>
              <input
                type="number"
                step={0.1}
                min={0.1}
                value={anim.duration}
                onChange={(e) => setAnimationDuration(parseFloat(e.target.value) || 0.1)}
              />
            </label>
            <label className="field inline" title="Frame rate (used for the frame readout and as the export default)">
              <span>fps</span>
              <input
                type="number"
                step={1}
                min={1}
                max={60}
                value={FPS}
                onChange={(e) => setFps(parseInt(e.target.value) || 30)}
              />
            </label>
            <label className="field inline" title="Root travel: how far the character moves in X over the clip (turns an in-place cycle into a moving one)">
              <span>travel</span>
              <input
                type="number"
                step={5}
                value={Math.round(anim.rootMotion?.x ?? 0)}
                onChange={(e) => setRootMotion(parseFloat(e.target.value) || 0, anim.rootMotion?.y ?? 0)}
              />
            </label>
            <span className="tl-transport">
              <button className="mini" disabled={mode !== 'animate'} onClick={() => setPlayhead(0)} aria-label="First frame" title="First frame">⏮</button>
              <button className="mini" disabled={mode !== 'animate'} onClick={() => jumpKey(-1)} aria-label="Previous keyframe" title="Previous keyframe">⏪</button>
              <button className="mini" disabled={mode !== 'animate'} onClick={() => stepFrame(-1)} aria-label="Previous frame" title="Previous frame">◁</button>
              <button className="mini" onClick={() => setPlaying(!playing)} disabled={mode !== 'animate'} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">{playing ? '⏸' : '▶'}</button>
              <button className="mini" disabled={mode !== 'animate'} onClick={() => stepFrame(1)} aria-label="Next frame" title="Next frame">▷</button>
              <button className="mini" disabled={mode !== 'animate'} onClick={() => jumpKey(1)} aria-label="Next keyframe" title="Next keyframe">⏩</button>
              <button className="mini" disabled={mode !== 'animate'} onClick={() => anim && setPlayhead(anim.duration)} aria-label="Last frame" title="Last frame">⏭</button>
            </span>
            <TimeReadout fps={FPS} />
            <button
              className="mini accent"
              disabled={!selectedBoneId || mode !== 'animate'}
              onClick={() => selectedBoneId && insertKeyframe(selectedBoneId, useStore.getState().playhead)}
              title="Insert a keyframe for the selected bone at the playhead"
            >
              ◆ Key
            </button>
            <button
              className="mini"
              onClick={() => addEvent(useStore.getState().playhead)}
              title="Add a named event (footstep, sfx…) at the playhead — exported in the JSON"
            >
              ⚑ Event
            </button>
            {selEvent && (
              <>
                <label className="field inline" title="Event name (rename)">
                  <span>⚑</span>
                  <input
                    className="anim-name"
                    value={selEvent.name}
                    onChange={(e) => setEventName(selEvent.id, e.target.value)}
                  />
                  <button className="mini danger" onClick={() => { deleteEvent(selEvent.id); setSelectedEventId(null) }}>
                    ✕
                  </button>
                </label>
                <label className="field inline" title="String payload — passed straight to your game's event handler (Spine 'string' field)">
                  <span>str</span>
                  <input
                    className="anim-name event-payload"
                    placeholder="—"
                    value={selEvent.stringValue ?? ''}
                    onChange={(e) => setEventPayload(selEvent.id, { stringValue: e.target.value || undefined })}
                  />
                </label>
                <label className="field inline" title="Integer payload (Spine 'int' field)">
                  <span>int</span>
                  <input
                    type="number"
                    className="event-payload num"
                    placeholder="—"
                    value={selEvent.intValue ?? ''}
                    onChange={(e) => setEventPayload(selEvent.id, { intValue: e.target.value === '' ? undefined : Number(e.target.value) })}
                  />
                </label>
                <label className="field inline" title="Float payload (Spine 'float' field)">
                  <span>flt</span>
                  <input
                    type="number"
                    step="0.01"
                    className="event-payload num"
                    placeholder="—"
                    value={selEvent.floatValue ?? ''}
                    onChange={(e) => setEventPayload(selEvent.id, { floatValue: e.target.value === '' ? undefined : Number(e.target.value) })}
                  />
                </label>
                <label className="field inline" title="Audio cue name — your game engine resolves the actual sound file from this name; Keyframe.it doesn't play audio itself">
                  <span>♪</span>
                  <input
                    className="anim-name event-payload"
                    placeholder="audio name"
                    value={selEvent.audioName ?? ''}
                    onChange={(e) => setEventPayload(selEvent.id, { audioName: e.target.value || undefined })}
                  />
                </label>
                {selEvent.audioName && (
                  <>
                    <label className="field inline" title="Audio volume 0..1 (Spine 'volume' field)">
                      <span>vol</span>
                      <input
                        type="number" min={0} max={1} step="0.05"
                        className="event-payload num"
                        value={selEvent.volume ?? 1}
                        onChange={(e) => setEventPayload(selEvent.id, { volume: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field inline" title="Audio pan -1..1 (Spine 'balance' field)">
                      <span>pan</span>
                      <input
                        type="number" min={-1} max={1} step="0.05"
                        className="event-payload num"
                        value={selEvent.balance ?? 0}
                        onChange={(e) => setEventPayload(selEvent.id, { balance: Number(e.target.value) })}
                      />
                    </label>
                  </>
                )}
              </>
            )}

            <span className="tl-sep" />

            <label
              className="field inline"
              title={selKeyObj ? 'Easing of the selected keyframe (shapes the motion after it)' : 'Default curve for NEW keyframes (the last one you chose). Select a key to edit its easing.'}
            >
              <span>{selKeyObj ? 'ease' : 'new ◇'}</span>
              <select
                value={selKeyObj?.easing ?? defaultEasing}
                onChange={(e) => {
                  const v = e.target.value as never
                  if (selectedKey && selKeyObj) setKeyEasing(selectedKey.boneId, selectedKey.time, v)
                  else setDefaultEasing(v) // no key selected → set the default curve for new keys
                }}
              >
                <option value="linear">linear</option>
                <option value="easeIn">ease in</option>
                <option value="easeOut">ease out</option>
                <option value="easeInOut">ease in-out</option>
                <option value="bezier">custom curve…</option>
                <option value="step">step (hold)</option>
              </select>
            </label>
            <button className="mini" disabled={!selKeyObj} onClick={() => copyKey()} title="Copy selected keyframe">
              ⧉ Copy
            </button>
            <button
              className="mini"
              disabled={!clipboardKey || !selectedBoneId}
              onClick={() => pasteKey()}
              title="Paste keyframe at the playhead for the selected bone"
            >
              ⎘ Paste
            </button>
            <button
              className="mini danger"
              disabled={!selKeyObj || !selectedKey}
              onClick={() => { if (selectedKey) deleteKeyframe(selectedKey.boneId, selectedKey.time) }}
              title="Delete the selected keyframe. (You can also double-click any key dot on a track, or box-select several with Shift+drag and delete them together.)"
            >
              ✕ Delete
            </button>

            <span className="tl-sep" />

            <input
              className="tl-filter"
              placeholder="🔍 filter bones"
              value={boneFilter}
              onChange={(e) => setBoneFilter(e.target.value)}
              title="Show only bones whose name contains this"
            />
            <label className="onion-toggle" title="Show only bones that have keyframes in this clip">
              <input type="checkbox" checked={animatedOnly} onChange={(e) => setAnimatedOnly(e.target.checked)} />
              Animated
            </label>
            <button className={'mini' + (compact ? ' on' : '')} onClick={() => setCompact(!compact)} title="Compact: hide the per-slot/constraint sub-tracks (mesh deform, image swaps, draw order, IK, sliders, transform mix)">
              ☰ Compact
            </button>

            <span className="tl-sep" />

            <label className="onion-toggle" title="Onion skin: show ghosts of the pose just before/after the playhead">
              <input
                type="checkbox"
                checked={onionSkin}
                onChange={(e) => setOnionSkin(e.target.checked)}
              />
              Onion
            </label>

            <span className="tl-sep" />

            <button className="mini" onClick={() => copyPose()} title="Copy the whole skeleton pose">
              ⧉ Pose
            </button>
            <button className="mini" disabled={!clipboardPose} onClick={() => pastePose()} title="Paste the copied pose here">
              ⎘ Pose
            </button>
            <button className="mini" onClick={() => mirrorPose()} title="Mirror the current pose left ↔ right">
              ⇄ Mirror
            </button>
            <button
              className="mini"
              onClick={() => makeWalkCycle()}
              title="Turn the authored first half of this clip into a full mirrored, looping cycle (animate one stride, then click this)"
            >
              🚶 Make Cycle
            </button>
            {hasIk && (
              <>
                <label className="onion-toggle" title="Whether this clip uses the rig's IK targets (off = plays as pure FK)">
                  <input
                    type="checkbox"
                    checked={anim.ikEnabled !== false}
                    onChange={(e) => setAnimIkEnabled(e.target.checked)}
                  />
                  IK
                </label>
                {anim.ikEnabled !== false && (
                  <button
                    className="mini"
                    onClick={() => bakeIkToFk()}
                    title="Bake this clip's IK into plain bone keyframes and turn IK off for it (other clips keep their IK)"
                  >
                    ⛓→🦴 Bake IK
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>

      {selKeyObj?.easing === 'bezier' && selectedKey && (
        <div className="curve-popover">
          <CurveEditor
            value={selKeyObj.bezier ?? [0.42, 0, 0.58, 1]}
            onChange={(v) => setKeyBezier(selectedKey.boneId, selectedKey.time, v)}
          />
        </div>
      )}

      {!anim && (
        <div className="panel-body hint">
          No animation yet. Click <b>+ New</b> to create one, switch to{' '}
          <b>Animate</b> mode, then pose bones and press <b>◆ Key</b>.
        </div>
      )}

      {anim && (
        <div className="tl-grid">
          <PlayheadSync />
          {/* ruler */}
          <div className="tl-label-col ruler-spacer" title={zoomed ? 'Double-click to reset time zoom' : 'Wheel over the ruler to zoom time'} onDoubleClick={fitTime}>
            {zoomed ? <button className="mini" onClick={fitTime} title="Reset time zoom">⤢ fit</button> : `${anim.duration}s`}
          </div>
          <div className="tl-track ruler" onMouseDown={scrub} onWheel={tlWheel} onDoubleClick={fitTime}>
            {ruler.map((t) => (
              <div key={t} className="tl-tick" style={{ left: `${pct(t)}%` }}>
                <span className="tl-tick-lbl">{Number.isInteger(t) ? `${t}s` : `${t}`}</span>
              </div>
            ))}
            <div className="playhead" style={PLAYHEAD_LEFT} />
          </div>

          {/* events row */}
          {(anim.events?.length ?? 0) > 0 && (
            <div className="tl-row" style={{ display: 'contents' }}>
              <div className="tl-label-col deform" title="Animation events">⚑ events</div>
              <div className="tl-track" onMouseDown={scrub}>
                <div className="playhead thin" style={PLAYHEAD_LEFT} />
                {anim.events!.map((ev) => (
                  <div
                    key={ev.id}
                    className={'tl-event' + (ev.id === selectedEventId ? ' sel' : '')}
                    style={{ left: `${pct(ev.time)}%` }}
                    title={`${ev.name} @ ${ev.time.toFixed(2)}s — double-click to delete`}
                    onMouseDown={(e) => {
                      e.stopPropagation()
                      setSelectedEventId(ev.id)
                      setPlayhead(ev.time)
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      deleteEvent(ev.id)
                    }}
                  >
                    <span className="tl-event-lbl">{ev.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* one row per bone — memoized; see BoneRow */}
          {bones.map((bone) => (
            <BoneRow
              key={bone.id}
              bone={bone}
              track={anim.tracks[bone.id]}
              sel={bone.id === selectedBoneId}
              selKeyTime={selectedKey?.boneId === bone.id ? selectedKey.time : null}
              dopeTimes={dopeSel[bone.id]}
              start={tlZoom.start}
              span={winSpan}
              duration={anim.duration}
              api={rowApi}
            />
          ))}

          {!compact && (<>
          {/* deform (mesh FFD) rows for meshed slots */}
          {doc.slots
            .filter((sl) => sl.mesh)
            .map((slot) => {
              const dtrack = anim.deformTracks?.[slot.id]
              const sel = slot.id === selectedSlotId
              return (
                <div className="tl-row" key={'deform-' + slot.id} style={{ display: 'contents' }}>
                  <div
                    className={'tl-label-col deform' + (sel ? ' sel' : '')}
                    onClick={() => selectSlot(slot.id)}
                    title="Mesh deform track"
                  >
                    ▦ {slot.name}
                  </div>
                  <div className="tl-track" onMouseDown={scrub}>
                    <div className="playhead thin" style={PLAYHEAD_LEFT} />
                    {dtrack?.keys.map((k) => (
                      <div
                        key={k.time}
                        className="key deform"
                        style={{ left: `${pct(k.time)}%` }}
                        title={`${k.time.toFixed(2)}s — double-click to delete`}
                        onMouseDown={(e) => {
                          e.stopPropagation()
                          selectSlot(slot.id)
                          setPlayhead(k.time)
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          deleteDeformKey(slot.id, k.time)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )
            })}

          {/* tint (colour) rows — every colour key is VISIBLE and deletable here, so a stray
              alpha-0 key can never invisibly hide a part */}
          {doc.slots
            .filter((sl) => anim.colorTracks?.[sl.id]?.keys.length)
            .map((slot) => {
              const ctrack = anim.colorTracks![slot.id]
              const sel = slot.id === selectedSlotId
              return (
                <div className="tl-row" key={'color-' + slot.id} style={{ display: 'contents' }}>
                  <div
                    className={'tl-label-col deform' + (sel ? ' sel' : '')}
                    onClick={() => selectSlot(slot.id)}
                    title="Tint (colour) track"
                  >
                    🎨 {slot.name}
                  </div>
                  <div className="tl-track" onMouseDown={scrub}>
                    <div className="playhead thin" style={PLAYHEAD_LEFT} />
                    {ctrack.keys.map((k) => (
                      <div
                        key={k.time}
                        className="key attach"
                        style={{ left: `${pct(k.time)}%` }}
                        title={`${k.time.toFixed(2)}s — rgba(${Math.round(k.r * 255)},${Math.round(k.g * 255)},${Math.round(k.b * 255)},${k.a.toFixed(2)})${k.a < 0.05 ? ' ⚠ fully transparent here' : ''} · double-click to delete`}
                        onMouseDown={(e) => {
                          e.stopPropagation()
                          selectSlot(slot.id)
                          setPlayhead(k.time)
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          deleteColorKey(slot.id, k.time)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )
            })}

          {/* attachment (image-swap) rows — blinks / lip-sync / expression changes */}
          {doc.slots
            .filter((sl) => anim.attachmentTracks?.[sl.id]?.keys.length)
            .map((slot) => {
              const atrack = anim.attachmentTracks![slot.id]
              const sel = slot.id === selectedSlotId
              return (
                <div className="tl-row" key={'attach-' + slot.id} style={{ display: 'contents' }}>
                  <div
                    className={'tl-label-col deform' + (sel ? ' sel' : '')}
                    onClick={() => selectSlot(slot.id)}
                    title="Image-swap track"
                  >
                    ◆ {slot.name}
                  </div>
                  <div className="tl-track" onMouseDown={scrub}>
                    <div className="playhead thin" style={PLAYHEAD_LEFT} />
                    {atrack.keys.map((k) => (
                      <div
                        key={k.time}
                        className="key attach"
                        style={{ left: `${pct(k.time)}%` }}
                        title={`${k.time.toFixed(2)}s — ${doc.images.find((i) => i.id === k.imageId)?.name ?? '(none)'} · double-click to delete`}
                        onMouseDown={(e) => {
                          e.stopPropagation()
                          selectSlot(slot.id)
                          setPlayhead(k.time)
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          deleteAttachmentKey(slot.id, k.time)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )
            })}

          {/* draw-order row — a single global track of keyed slot orderings */}
          {anim.drawOrderTrack?.keys.length ? (
            <div className="tl-row" key="draworder" style={{ display: 'contents' }}>
              <div className="tl-label-col deform" title="Slot draw-order track">▤ draw order</div>
              <div className="tl-track" onMouseDown={scrub}>
                <div className="playhead thin" style={PLAYHEAD_LEFT} />
                {anim.drawOrderTrack.keys.map((k) => (
                  <div
                    key={k.time}
                    className="key attach"
                    style={{ left: `${pct(k.time)}%` }}
                    title={`${k.time.toFixed(2)}s — draw order · double-click to delete`}
                    onMouseDown={(e) => {
                      e.stopPropagation()
                      setPlayhead(k.time)
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      deleteDrawOrderKey(k.time)
                    }}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {/* IK target rows (animatable target position) */}
          {(doc.ikConstraints ?? []).map((con) => {
            const ktrack = anim.ikTracks?.[con.id]
            return (
              <div className="tl-row" key={'ik-' + con.id} style={{ display: 'contents' }}>
                <div className="tl-label-col deform" title="IK target track">
                  ⛓ {con.name}
                </div>
                <div className="tl-track" onMouseDown={scrub}>
                  <div className="playhead thin" style={PLAYHEAD_LEFT} />
                  {ktrack?.keys.map((k) => (
                    <div
                      key={k.time}
                      className="key ik"
                      style={{ left: `${pct(k.time)}%` }}
                      title={`${k.time.toFixed(2)}s — double-click to delete`}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        setPlayhead(k.time)
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        deleteIkKey(con.id, k.time)
                      }}
                    />
                  ))}
                </div>
              </div>
            )
          })}

          {/* IK mix rows (animatable IK influence 0..1) — only shown once keyed */}
          {(doc.ikConstraints ?? []).map((con) => {
            const mtrack = anim.ikMixTracks?.[con.id]
            if (!mtrack?.keys.length) return null
            return (
              <div className="tl-row" key={'ikmix-' + con.id} style={{ display: 'contents' }}>
                <div className="tl-label-col deform" title="IK mix (influence) track">
                  ⛓% {con.name}
                </div>
                <div className="tl-track" onMouseDown={scrub}>
                  <div className="playhead thin" style={PLAYHEAD_LEFT} />
                  {mtrack.keys.map((k) => (
                    <div
                      key={k.time}
                      className="key ik"
                      style={{ left: `${pct(k.time)}%` }}
                      title={`mix ${Math.round(k.mix * 100)}% @ ${k.time.toFixed(2)}s — double-click to delete`}
                      onMouseDown={(e) => { e.stopPropagation(); setPlayhead(k.time) }}
                      onDoubleClick={(e) => { e.stopPropagation(); deleteIkMixKey(con.id, k.time) }}
                    />
                  ))}
                </div>
              </div>
            )
          })}

          {/* Slider rows (keyed frame of an applied animation) */}
          {(doc.sliders ?? []).map((sl) => {
            const strack = anim.sliderTracks?.[sl.id]
            return (
              <div className="tl-row" key={'slider-' + sl.id} style={{ display: 'contents' }}>
                <div className="tl-label-col deform" title="Slider frame track">
                  🎚 {sl.name}
                </div>
                <div className="tl-track" onMouseDown={scrub}>
                  <div className="playhead thin" style={PLAYHEAD_LEFT} />
                  {strack?.keys.map((k) => (
                    <div
                      key={k.time}
                      className="key ik"
                      style={{ left: `${pct(k.time)}%` }}
                      title={`frame ${k.frame.toFixed(2)}s @ ${k.time.toFixed(2)}s — double-click to delete`}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        setPlayhead(k.time)
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        deleteSliderKey(sl.id, k.time)
                      }}
                    />
                  ))}
                </div>
              </div>
            )
          })}

          {/* Transform-constraint mix rows */}
          {(doc.transformConstraints ?? []).map((c) => {
            const ttrack = anim.transformTracks?.[c.id]
            return (
              <div className="tl-row" key={'tc-' + c.id} style={{ display: 'contents' }}>
                <div className="tl-label-col deform" title="Transform constraint mix track">
                  🔗 {c.name}
                </div>
                <div className="tl-track" onMouseDown={scrub}>
                  <div className="playhead thin" style={PLAYHEAD_LEFT} />
                  {ttrack?.keys.map((k) => (
                    <div
                      key={k.time}
                      className="key ik"
                      style={{ left: `${pct(k.time)}%` }}
                      title={`mix ${Math.round(k.mix * 100)}% @ ${k.time.toFixed(2)}s — double-click to delete`}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        setPlayhead(k.time)
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        deleteTransformMixKey(c.id, k.time)
                      }}
                    />
                  ))}
                </div>
              </div>
            )
          })}
          </>)}
        </div>
      )}

      {marquee && <div className="tl-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      {dopeSelCount > 0 && (
        <div className="tl-dopesel">
          <span>{dopeSelCount} key{dopeSelCount === 1 ? '' : 's'} selected</span>
          {dopeSpan && (
            <span
              className="tl-scale-handle"
              onMouseDown={scaleDrag}
              title="Drag to stretch / compress the selection's timing (anchored at its first key). Alt = ignore frame snap."
            >
              ⟷ scale
            </span>
          )}
          <button className="mini danger" onClick={deleteDopeSel} title="Delete the selected keys">✕ delete</button>
          <button className="mini" onClick={() => setDopeSel({})}>clear</button>
        </div>
      )}
    </div>
  )
}
