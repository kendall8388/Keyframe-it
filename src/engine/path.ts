// Catmull-Rom spline through control points, with arc-length parameterization so
// a 0..1 "position" maps to even spacing along the curve.

export interface PathSample {
  x: number
  y: number
  angle: number // tangent direction, radians
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  )
}

/** Build a dense polyline (with cumulative arc length) from control points. */
function densify(points: { x: number; y: number }[], stepsPerSeg = 16) {
  const pts: { x: number; y: number }[] = []
  const n = points.length
  if (n < 2) return points.map((p) => ({ ...p }))
  const get = (i: number) => points[Math.max(0, Math.min(n - 1, i))]
  for (let i = 0; i < n - 1; i++) {
    const p0 = get(i - 1)
    const p1 = get(i)
    const p2 = get(i + 1)
    const p3 = get(i + 2)
    const last = i === n - 2
    for (let s = 0; s < stepsPerSeg + (last ? 1 : 0); s++) {
      const t = s / stepsPerSeg
      pts.push({ x: catmull(p0.x, p1.x, p2.x, p3.x, t), y: catmull(p0.y, p1.y, p2.y, p3.y, t) })
    }
  }
  return pts
}

/** Sample a smooth point + tangent at `position` (0..1) along a path. */
export function samplePath(points: { x: number; y: number }[], position: number): PathSample {
  if (points.length === 0) return { x: 0, y: 0, angle: 0 }
  if (points.length === 1) return { x: points[0].x, y: points[0].y, angle: 0 }

  const poly = densify(points)
  const lens: number[] = [0]
  for (let i = 1; i < poly.length; i++) {
    lens.push(lens[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y))
  }
  const total = lens[lens.length - 1] || 1
  const target = Math.max(0, Math.min(1, position)) * total

  let i = 1
  while (i < lens.length && lens[i] < target) i++
  const a = poly[i - 1]
  const b = poly[Math.min(i, poly.length - 1)]
  const segLen = lens[Math.min(i, lens.length - 1)] - lens[i - 1] || 1
  const f = (target - lens[i - 1]) / segLen
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

/** Polyline for drawing the path curve. */
export function pathPolyline(points: { x: number; y: number }[]) {
  return densify(points)
}
