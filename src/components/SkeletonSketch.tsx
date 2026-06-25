import { useEffect, useRef, useState } from 'react'
import type { SketchJoint } from '../airig'

const MAXW = 340
const MAXH = 360
const HIT = 12 // px radius to grab an existing joint
const DRAG_SLOP = 4 // px of movement before a press counts as a drag (vs a tap)

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Click on the image to drop joints (each chains from the active one); click an existing
 * joint to branch from it; DRAG an existing joint to reposition it. Reports joints up. */
export function SkeletonSketch({
  img,
  joints,
  onChange,
}: {
  img: HTMLImageElement
  joints: SketchJoint[]
  onChange: (j: SketchJoint[]) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [active, setActive] = useState(-1)
  // a press in progress: which joint (or -1 for empty), the down point, and whether it moved
  const press = useRef<{ joint: number; x: number; y: number; moved: boolean } | null>(null)

  const scale = Math.min(MAXW / img.naturalWidth, MAXH / img.naturalHeight)
  const dispW = Math.round(img.naturalWidth * scale)
  const dispH = Math.round(img.naturalHeight * scale)

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const ctx = cv.getContext('2d')!
    ctx.clearRect(0, 0, dispW, dispH)
    ctx.drawImage(img, 0, 0, dispW, dispH)
    ctx.strokeStyle = '#5cf'
    ctx.lineWidth = 2
    for (const j of joints) {
      if (j.parent < 0) continue
      const p = joints[j.parent]
      ctx.beginPath()
      ctx.moveTo(p.x * dispW, p.y * dispH)
      ctx.lineTo(j.x * dispW, j.y * dispH)
      ctx.stroke()
    }
    joints.forEach((j, i) => {
      ctx.beginPath()
      ctx.arc(j.x * dispW, j.y * dispH, i === active ? 6 : 4, 0, Math.PI * 2)
      ctx.fillStyle = i === active ? '#ffd23f' : '#5cf'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#0a0a12'
      ctx.stroke()
    })
  }, [img, joints, active, dispW, dispH])

  const localPos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { px: e.clientX - r.left, py: e.clientY - r.top }
  }
  const nearestJoint = (px: number, py: number) => {
    let hit = -1
    let best = HIT
    joints.forEach((j, i) => {
      const d = Math.hypot(j.x * dispW - px, j.y * dispH - py)
      if (d < best) {
        best = d
        hit = i
      }
    })
    return hit
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const { px, py } = localPos(e)
    const hit = nearestJoint(px, py)
    press.current = { joint: hit, x: px, y: py, moved: false }
    if (hit >= 0) setActive(hit)
    canvasRef.current!.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current
    if (!p || p.joint < 0) return
    const { px, py } = localPos(e)
    if (!p.moved && Math.hypot(px - p.x, py - p.y) < DRAG_SLOP) return
    p.moved = true
    const next = joints.map((j, i) =>
      i === p.joint ? { ...j, x: clamp01(px / dispW), y: clamp01(py / dispH) } : j,
    )
    onChange(next)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current
    press.current = null
    canvasRef.current!.releasePointerCapture(e.pointerId)
    if (!p) return
    // empty press that didn't drag → add a new joint chained from the active one
    if (p.joint < 0 && !p.moved) {
      const next = [...joints, { x: clamp01(p.x / dispW), y: clamp01(p.y / dispH), parent: active }]
      onChange(next)
      setActive(next.length - 1)
    }
    // a tap on an existing joint already set it active (branch point); a drag already moved it
  }

  const undo = () => {
    if (!joints.length) return
    const removed = joints[joints.length - 1]
    onChange(joints.slice(0, -1))
    setActive(removed.parent) // continue from where this chain branched
  }
  const clear = () => {
    onChange([])
    setActive(-1)
  }

  return (
    <div className="sketch">
      <canvas
        ref={canvasRef}
        width={dispW}
        height={dispH}
        className="sketch-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
      <div className="sketch-bar">
        <span className="sketch-hint">
          Click to drop joints (they chain). Click a dot to branch from it; drag a dot to move it.
        </span>
        <button className="mini" onClick={undo} disabled={!joints.length}>
          Undo
        </button>
        <button className="mini" onClick={clear} disabled={!joints.length}>
          Clear
        </button>
      </div>
      <div className="sketch-count">{joints.length} joints placed</div>
    </div>
  )
}
