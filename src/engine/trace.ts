import type { ImageAsset, Mesh } from '../types'

type Pt = { x: number; y: number }

export interface TraceOptions {
  detail?: number // 0..100 — boundary fidelity (higher = more outline points)
  uniform?: number // 0..100 — interior vertex density (higher = more, more uniform bending)
  threshold?: number // 0..255 — alpha cutoff for "opaque"
  guides?: Pt[][] // optional topology guide strokes (image-pixel space) the mesh follows
}

/** Read an image's alpha mask at native resolution. */
function alphaMask(img: CanvasImageSource, w: number, h: number, thr: number): Uint8Array {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h).data
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] > thr ? 1 : 0
  return mask
}

/** Moore-neighbour boundary trace of the connected shape containing the first opaque pixel. */
function traceContour(mask: Uint8Array, w: number, h: number): Pt[] {
  const inside = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && mask[y * w + x] === 1
  let start: [number, number] | null = null
  for (let y = 0; y < h && !start; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { start = [x, y]; break }
  if (!start) return []
  // 8 neighbours clockwise
  const N = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
  const out: Pt[] = []
  let p: [number, number] = start
  let b: [number, number] = [start[0] - 1, start[1]] // backtrack (exterior) pixel
  out.push({ x: p[0], y: p[1] })
  const maxSteps = w * h * 4
  for (let step = 0; step < maxSteps; step++) {
    const dx = b[0] - p[0]
    const dy = b[1] - p[1]
    let s = N.findIndex((d) => d[0] === dx && d[1] === dy)
    if (s < 0) s = 0
    let found = false
    for (let k = 1; k <= 8; k++) {
      const idx = (s + k) % 8
      const nx = p[0] + N[idx][0]
      const ny = p[1] + N[idx][1]
      if (inside(nx, ny)) {
        const prev = (idx + 7) % 8
        b = [p[0] + N[prev][0], p[1] + N[prev][1]]
        p = [nx, ny]
        out.push({ x: p[0], y: p[1] })
        found = true
        break
      }
    }
    if (!found) break
    if (p[0] === start[0] && p[1] === start[1] && out.length > 2) break
  }
  return out
}

/** Ramer–Douglas–Peucker simplification of a polyline. */
function rdp(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts.slice()
  const keep = new Uint8Array(pts.length)
  keep[0] = 1
  keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, c] = stack.pop()!
    const A = pts[a]
    const C = pts[c]
    let maxD = -1
    let mi = -1
    const dx = C.x - A.x
    const dy = C.y - A.y
    const len = Math.hypot(dx, dy) || 1
    for (let i = a + 1; i < c; i++) {
      const d = Math.abs((pts[i].x - A.x) * dy - (pts[i].y - A.y) * dx) / len
      if (d > maxD) { maxD = d; mi = i }
    }
    if (maxD > tol && mi > 0) {
      keep[mi] = 1
      stack.push([a, mi], [mi, c])
    }
  }
  const out: Pt[] = []
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i])
  return out
}

/** RDP for a closed loop: split at the point farthest from the start, simplify each arc. */
function rdpClosed(pts: Pt[], tol: number): Pt[] {
  // drop a duplicated closing point if present
  if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts = pts.slice(0, -1)
  if (pts.length < 4) return pts.slice()
  let m = 0
  let md = -1
  for (let i = 1; i < pts.length; i++) {
    const dd = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y)
    if (dd > md) { md = dd; m = i }
  }
  const arc1 = rdp(pts.slice(0, m + 1), tol)
  const arc2 = rdp(pts.slice(m).concat([pts[0]]), tol)
  return arc1.slice(0, -1).concat(arc2.slice(0, -1))
}

/** Resample a closed polyline to roughly even arc-length spacing (smooth, sliver-free mesh). */
function resampleClosed(poly: Pt[], spacing: number): Pt[] {
  if (poly.length < 3 || spacing <= 0) return poly
  const out: Pt[] = []
  let carry = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const seg = Math.hypot(b.x - a.x, b.y - a.y)
    if (seg < 1e-6) continue
    let d = carry
    while (d < seg) {
      const t = d / seg
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      d += spacing
    }
    carry = d - seg
  }
  return out.length >= 3 ? out : poly
}

const pointInPoly = (px: number, py: number, poly: Pt[]): boolean => {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if ((poly[i].y > py) !== (poly[j].y > py) && px < ((poly[j].x - poly[i].x) * (py - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) inside = !inside
  }
  return inside
}

/** Bowyer–Watson Delaunay triangulation of a point set → flat index triples.
 *  Delaunay maximises the minimum triangle angle, so the mesh is smooth and even
 *  (no slivers). O(n²) — fine for editor-sized meshes. */
function delaunay(pts: Pt[]): number[] {
  const n = pts.length
  if (n < 3) return []
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y)
  }
  const dmax = Math.max(maxX - minX, maxY - minY) || 1
  const mx = (minX + maxX) / 2
  const my = (minY + maxY) / 2
  const v = pts.concat([
    { x: mx - 20 * dmax, y: my - dmax },
    { x: mx, y: my + 20 * dmax },
    { x: mx + 20 * dmax, y: my - dmax },
  ])
  // point p inside the circumcircle of triangle (a,b,c)? (orientation-robust)
  const inCirc = (p: Pt, a: number, b: number, c: number) => {
    const ax = v[a].x - p.x, ay = v[a].y - p.y
    const bx = v[b].x - p.x, by = v[b].y - p.y
    const cx = v[c].x - p.x, cy = v[c].y - p.y
    const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay)
    const area = (v[b].x - v[a].x) * (v[c].y - v[a].y) - (v[c].x - v[a].x) * (v[b].y - v[a].y)
    return area > 0 ? det > 0 : det < 0
  }
  let tris: [number, number, number][] = [[n, n + 1, n + 2]]
  for (let i = 0; i < n; i++) {
    const p = v[i]
    const bad = tris.filter((t) => inCirc(p, t[0], t[1], t[2]))
    const edges: [number, number][] = []
    for (const t of bad) {
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as [number, number][]) {
        let shared = false
        for (const t2 of bad) {
          if (t2 === t) continue
          const es = [[t2[0], t2[1]], [t2[1], t2[2]], [t2[2], t2[0]]]
          if (es.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) { shared = true; break }
        }
        if (!shared) edges.push([a, b])
      }
    }
    tris = tris.filter((t) => !bad.includes(t))
    for (const [a, b] of edges) tris.push([a, b, i])
  }
  const out: number[] = []
  for (const t of tris) if (t[0] < n && t[1] < n && t[2] < n) out.push(t[0], t[1], t[2])
  return out
}

/**
 * Auto-trace a mesh from an image's alpha outline: contour → simplify → interior
 * grid points → triangulation. Vertices are in image-local centred space (matching
 * makePolygonMesh), so it drops straight into a slot's `mesh`.
 */
export function traceMeshFromImage(img: CanvasImageSource, asset: ImageAsset, opts: TraceOptions = {}): Mesh {
  const w = asset.width
  const h = asset.height
  const detail = opts.detail ?? 60
  const uniform = opts.uniform ?? 40
  const thr = opts.threshold ?? 12

  const mask = alphaMask(img, w, h, thr)
  const raw = traceContour(mask, w, h)
  if (raw.length < 3) return { vertices: [], uvs: [], triangles: [], cols: 0, rows: 0 }

  // simplify the outline for shape fidelity (detail), then resample to even spacing
  // (uniform) so boundary + interior have matching density → smooth Delaunay mesh.
  const diag = Math.hypot(w, h)
  const tol = Math.max(0.6, (diag / 90) * (1 - detail / 100) + 0.8)
  let bound = rdpClosed(raw, tol)
  if (bound.length < 3) bound = rdpClosed(raw, tol / 2)
  if (bound.length < 3) return { vertices: [], uvs: [], triangles: [], cols: 0, rows: 0 }
  const minS = Math.max(6, diag / 42)
  const maxS = Math.max(minS + 4, diag / 13)
  const step = maxS - (maxS - minS) * (uniform / 100) // higher uniform → smaller spacing → denser
  bound = resampleClosed(bound, step)

  // gather all vertices (image-pixel space): boundary, then guide strokes, then interior fill
  const pts: Pt[] = bound.map((p) => ({ x: p.x, y: p.y }))
  const tooClose = (x: number, y: number, r: number) => {
    for (const p of pts) if (Math.hypot(p.x - x, p.y - y) < r) return true
    return false
  }

  // guide strokes the mesh should follow — sample vertices along each
  const guideStep = Math.max(5, diag / 34)
  for (const stroke of opts.guides ?? []) {
    for (let i = 0; i < stroke.length - 1; i++) {
      const a = stroke[i]
      const b = stroke[i + 1]
      const segLen = Math.hypot(b.x - a.x, b.y - a.y)
      const steps = Math.max(1, Math.round(segLen / guideStep))
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps
        const gx = a.x + (b.x - a.x) * t
        const gy = a.y + (b.y - a.y) * t
        if (pointInPoly(gx, gy, bound) && !tooClose(gx, gy, guideStep * 0.55)) pts.push({ x: gx, y: gy })
      }
    }
  }

  // interior fill at the same spacing as the boundary, on a staggered grid for even triangles
  {
    const margin = step * 0.5
    let row = 0
    for (let y = step * 0.7; y < h; y += step * 0.87, row++) {
      const off = row % 2 ? step / 2 : 0
      for (let x = step * 0.5 + off; x < w; x += step) {
        if (pointInPoly(x, y, bound) && !tooClose(x, y, margin)) pts.push({ x, y })
      }
    }
  }

  // Delaunay triangulate, keeping only triangles whose centroid lies inside the outline
  const rawTris = delaunay(pts)
  const tris: number[] = []
  for (let t = 0; t < rawTris.length; t += 3) {
    const a = pts[rawTris[t]]
    const b = pts[rawTris[t + 1]]
    const c = pts[rawTris[t + 2]]
    if (pointInPoly((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, bound)) {
      tris.push(rawTris[t], rawTris[t + 1], rawTris[t + 2])
    }
  }

  // to centred local space + UVs
  const vertices = pts.map((p) => ({ x: p.x - w / 2, y: p.y - h / 2 }))
  const uvs = pts.map((p) => ({ u: p.x / w, v: p.y / h }))
  return { vertices, uvs, triangles: tris, cols: 0, rows: 0 }
}
