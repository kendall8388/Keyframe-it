import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { drawPose, framing, preloadImages } from '../export'
import type { Mat } from '../math'

/**
 * Slot/reel preview: tiles the live symbol into a grid and plays the active animation, so you can
 * see how a symbol reads on an actual reel (many copies at once, optionally staggered like a spin
 * settling). Pure preview — renders the current doc each frame via the same drawPose() the exporters
 * use, so what you see matches the exported sprite sheet / GIF. Nothing here is saved to the doc.
 */
export function ReelPreview() {
  const doc = useStore((s) => s.doc)
  const anim = useStore((s) => s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null)
  const skinId = useStore((s) => s.activeSkinId)

  const [cols, setCols] = useState(3)
  const [rows, setRows] = useState(3)
  const [stagger, setStagger] = useState(0) // per-cell time offset (s) marching across the grid
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(true)
  const [bg, setBg] = useState('#15151f')

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const ready = useRef(false)

  // (re)load image bitmaps whenever the image set changes so the preview isn't blank on first paint
  const imgKey = useMemo(() => doc.images.map((i) => i.id + ':' + (i.src ? 1 : 0)).join(','), [doc.images])
  useEffect(() => {
    ready.current = false
    preloadImages(doc).then(() => { ready.current = true })
  }, [imgKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')!
    let raf = 0
    let t0: number | null = null
    let elapsed = 0

    const duration = anim?.duration ?? 0

    const paint = () => {
      try { draw() } catch { /* a transient bad frame (mid image-swap, 0-size canvas) must never crash the panel */ }
    }
    const draw = () => {
      // fit canvas to its container (DPR-aware)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const W = Math.max(40, Math.floor(wrap.clientWidth))
      const H = Math.max(40, Math.floor(wrap.clientHeight))
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      if (!ready.current) return

      const cellPx = Math.floor(Math.min((W * dpr) / cols, (H * dpr) / rows))
      const gridW = cellPx * cols
      const gridH = cellPx * rows
      const ox = Math.floor((canvas.width - gridW) / 2)
      const oy = Math.floor((canvas.height - gridH) / 2)

      // world->cell matrix that fits the symbol with padding (same framing the exporters use)
      const { center } = framing(doc, anim, cellPx, skinId)
      const cm = center(cellPx, cellPx)

      // subtle cell separators
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'
      ctx.lineWidth = 1
      for (let c = 0; c <= cols; c++) { ctx.beginPath(); ctx.moveTo(ox + c * cellPx + 0.5, oy); ctx.lineTo(ox + c * cellPx + 0.5, oy + gridH); ctx.stroke() }
      for (let r = 0; r <= rows; r++) { ctx.beginPath(); ctx.moveTo(ox, oy + r * cellPx + 0.5); ctx.lineTo(ox + gridW, oy + r * cellPx + 0.5); ctx.stroke() }

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c
          const tt = duration > 0 ? ((elapsed + i * stagger) % duration + duration) % duration : 0
          const base: Mat = [cm[0], cm[1], cm[2], cm[3], cm[4] + ox + c * cellPx, cm[5] + oy + r * cellPx]
          drawPose(ctx, doc, anim, tt, base, skinId)
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
    }

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (playing) {
        if (t0 == null) t0 = now
        elapsed += ((now - t0) / 1000) * speed
        t0 = now
      } else {
        t0 = now
      }
      paint()
    }

    paint() // synchronous first frame so the panel is never blank (even if rAF is throttled)
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [doc, anim, skinId, cols, rows, stagger, speed, playing, bg])

  return (
    <div className="panel reel-panel">
      <div className="reel-controls">
        <button className={'mini' + (playing ? ' on' : '')} onClick={() => setPlaying((p) => !p)} title="Play / pause the reel">
          {playing ? '⏸' : '▶'}
        </button>
        <label className="reel-num" title="Columns">
          <span>cols</span>
          <input type="number" min={1} max={8} value={cols} onChange={(e) => setCols(Math.max(1, Math.min(8, +e.target.value || 1)))} />
        </label>
        <label className="reel-num" title="Rows">
          <span>rows</span>
          <input type="number" min={1} max={8} value={rows} onChange={(e) => setRows(Math.max(1, Math.min(8, +e.target.value || 1)))} />
        </label>
        <label className="reel-num" title="Per-cell time offset — stagger each cell so the reel doesn't pulse in unison">
          <span>stagger</span>
          <input type="number" min={0} max={2} step={0.05} value={stagger} onChange={(e) => setStagger(Math.max(0, +e.target.value || 0))} />
        </label>
        <label className="reel-num" title="Playback speed">
          <span>speed</span>
          <input type="number" min={0.1} max={4} step={0.1} value={speed} onChange={(e) => setSpeed(Math.max(0.1, +e.target.value || 1))} />
        </label>
        <input type="color" className="reel-bg" value={bg} onChange={(e) => setBg(e.target.value)} title="Background color" />
      </div>
      <div className="reel-stage" ref={wrapRef}>
        <canvas ref={canvasRef} />
        {!anim && <div className="reel-empty">No animation selected — pick or create one to see it spin.</div>}
      </div>
    </div>
  )
}
