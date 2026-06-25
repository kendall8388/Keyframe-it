import { useRef } from 'react'

const SIZE = 132
const PAD = 16
const INNER = SIZE - PAD * 2

// map curve space (x,y in 0..1, y up) to svg coords (y down)
const sx = (x: number) => PAD + x * INNER
const sy = (y: number) => PAD + (1 - y) * INNER

interface Props {
  value: [number, number, number, number]
  onChange: (v: [number, number, number, number]) => void
}

/** A small cubic-bezier curve editor with two draggable handles. */
export function CurveEditor({ value, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const dragging = useRef<0 | 1 | null>(null)
  const [x1, y1, x2, y2] = value

  const toCurve = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect()
    const cx = (clientX - r.left - PAD) / INNER
    const cy = 1 - (clientY - r.top - PAD) / INNER
    return [Math.max(0, Math.min(1, cx)), Math.max(-0.6, Math.min(1.6, cy))] as const
  }

  const onMove = (e: React.PointerEvent) => {
    if (dragging.current === null) return
    const [cx, cy] = toCurve(e.clientX, e.clientY)
    if (dragging.current === 0) onChange([cx, cy, x2, y2])
    else onChange([x1, y1, cx, cy])
  }

  // sample the curve into a path
  const bx = (t: number) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3
  const by = (t: number) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3
  let d = `M ${sx(0)} ${sy(0)}`
  for (let i = 1; i <= 24; i++) {
    const t = i / 24
    d += ` L ${sx(bx(t))} ${sy(by(t))}`
  }

  return (
    <div className="curve-editor">
      <svg
        ref={svgRef}
        width={SIZE}
        height={SIZE}
        onPointerMove={onMove}
        onPointerUp={() => (dragging.current = null)}
        onPointerLeave={() => (dragging.current = null)}
      >
        <rect x={PAD} y={PAD} width={INNER} height={INNER} className="ce-grid" />
        <line x1={sx(0)} y1={sy(0)} x2={sx(x1)} y2={sy(y1)} className="ce-handle-line" />
        <line x1={sx(1)} y1={sy(1)} x2={sx(x2)} y2={sy(y2)} className="ce-handle-line" />
        <path d={d} className="ce-curve" />
        <circle cx={sx(0)} cy={sy(0)} r={3} className="ce-anchor" />
        <circle cx={sx(1)} cy={sy(1)} r={3} className="ce-anchor" />
        <circle
          cx={sx(x1)}
          cy={sy(y1)}
          r={6}
          className="ce-handle"
          onPointerDown={(e) => {
            ;(e.target as Element).setPointerCapture?.(e.pointerId)
            dragging.current = 0
          }}
        />
        <circle
          cx={sx(x2)}
          cy={sy(y2)}
          r={6}
          className="ce-handle"
          onPointerDown={(e) => {
            ;(e.target as Element).setPointerCapture?.(e.pointerId)
            dragging.current = 1
          }}
        />
      </svg>
      <div className="ce-presets">
        <button className="mini" onClick={() => onChange([0.42, 0, 0.58, 1])}>S-curve</button>
        <button className="mini" onClick={() => onChange([0.5, 0, 1, 1])}>slow-in</button>
        <button className="mini" onClick={() => onChange([0, 0, 0.5, 1])}>slow-out</button>
        <button className="mini" onClick={() => onChange([0.3, 1.4, 0.6, 1])}>overshoot</button>
      </div>
    </div>
  )
}
