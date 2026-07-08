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

/** Label 8-connected components; returns labels (1-based) and each component's seed + size. */
function findIslands(mask: Uint8Array, w: number, h: number): { labels: Int32Array; islands: { seed: number; count: number }[] } {
  const labels = new Int32Array(w * h)
  const islands: { seed: number; count: number }[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (labels[start] || !mask[start]) continue
    const id = islands.length + 1
    let count = 0
    stack.length = 0
    stack.push(start)
    labels[start] = id
    while (stack.length) {
      const p = stack.pop()!
      count++
      const x = p % w, y = (p / w) | 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (!labels[q] && mask[q]) { labels[q] = id; stack.push(q) }
        }
    }
    islands.push({ seed: start, count })
  }
  return { labels, islands }
}

/** Offset a closed polygon OUTWARD by `pad` px (direction picked by which grows the area).
 *  Covers everything the simplify/resample steps shaved off — triangles over transparent
 *  pixels draw nothing, so over-covering is free while under-covering crops art. */
function padOutward(poly: Pt[], pad: number): Pt[] {
  if (poly.length < 3 || pad <= 0) return poly
  const area = (ps: Pt[]) => {
    let a = 0
    for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) a += (ps[j].x + ps[i].x) * (ps[j].y - ps[i].y)
    return Math.abs(a / 2)
  }
  const offset = (sign: number) =>
    poly.map((p, i) => {
      const a = poly[(i - 1 + poly.length) % poly.length]
      const b = poly[(i + 1) % poly.length]
      const tx = b.x - a.x, ty = b.y - a.y
      const L = Math.hypot(tx, ty) || 1
      return { x: p.x + (ty / L) * pad * sign, y: p.y - (tx / L) * pad * sign }
    })
  const plus = offset(1)
  return area(plus) >= area(poly) ? plus : offset(-1)
}

/** Moore-neighbour boundary trace of the connected shape with label `id` (starting at `seed`). */
function traceContour(labels: Int32Array, w: number, h: number, id: number, seed: number): Pt[] {
  const inside = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && labels[y * w + x] === id
  const start: [number, number] = [seed % w, (seed / w) | 0]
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

/** Subdivide a closed polyline's LONG edges to `spacing` while KEEPING every original vertex —
 *  corners survive exactly (uniform resampling would replace curves with chords, cutting them
 *  off). Inserted midpoints get a deterministic sub-pixel jitter: exactly-collinear/cocircular
 *  runs (straight edges) break Bowyer–Watson's circumcircle test and leave HOLES in the mesh. */
function subdivideClosed(poly: Pt[], spacing: number): Pt[] {
  if (poly.length < 3 || spacing <= 0) return poly
  const out: Pt[] = []
  const jitter = (n: number) => ((((n * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 0.6
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const seg = Math.hypot(b.x - a.x, b.y - a.y)
    out.push(a)
    const splits = Math.floor(seg / spacing)
    for (let k = 1; k <= splits; k++) {
      const t = k / (splits + 1)
      out.push({
        x: a.x + (b.x - a.x) * t + jitter(i * 131 + k * 7),
        y: a.y + (b.y - a.y) * t + jitter(i * 173 + k * 11 + 5),
      })
    }
  }
  return out.length >= 3 ? out : poly
}

/** One round of Chaikin corner-cutting on a closed polygon — rounds off the pixel
 *  stair-steps a contour trace leaves behind without shrinking the shape much. */
function chaikinClosed(poly: Pt[], rounds: number): Pt[] {
  let out = poly
  for (let r = 0; r < rounds && out.length >= 3; r++) {
    const next: Pt[] = []
    for (let i = 0; i < out.length; i++) {
      const a = out[i]
      const b = out[(i + 1) % out.length]
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 })
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 })
    }
    out = next
  }
  return out
}

/** Trace the outline of the connected region of `mask` containing `seed` into a
 *  simplified, smoothed closed polygon (pixel coords, padded outward so antialiased
 *  edges survive a mask-crop). Used by the slicer's magic wand. */
export function outlineFromMask(mask: Uint8Array, w: number, h: number, seed: number): Pt[] {
  const { labels, islands } = findIslands(mask, w, h)
  const id = labels[seed]
  if (!id) return []
  const raw = traceContour(labels, w, h, id, islands[id - 1].seed)
  if (raw.length < 3) return []
  let out = rdpClosed(raw, 1.2)
  if (out.length < 3) out = raw
  out = chaikinClosed(out, 1)
  return padOutward(out, 1.25)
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
  // low default: soft glows/shadows must stay inside the mesh or they get cropped
  const thr = opts.threshold ?? 3

  const mask = alphaMask(img, w, h, thr)
  const { labels, islands } = findIslands(mask, w, h)
  // trace EVERY island (largest first) — a part image with disconnected pieces must keep all
  // of them. Tiny specks are skipped; cap the count so sparkle dust can't explode the mesh.
  const keep = islands
    .map((isl, i) => ({ ...isl, id: i + 1 }))
    .filter((isl) => isl.count >= 12)
    .sort((a, b) => b.count - a.count)
    .slice(0, 24)
  if (!keep.length) return { vertices: [], uvs: [], triangles: [], cols: 0, rows: 0 }

  const diag = Math.hypot(w, h)
  const tol = Math.max(0.6, (diag / 90) * (1 - detail / 100) + 0.8)
  const minS = Math.max(6, diag / 42)
  const maxS = Math.max(minS + 4, diag / 13)
  const step = maxS - (maxS - minS) * (uniform / 100) // higher uniform → smaller spacing → denser
  // outline coverage margin: RDP tolerance + anti-alias fringe. Subdivision keeps every
  // traced corner, so no chord error to cover — the outline hugs the art snugly.
  // Padding outward NEVER crops (triangles over transparency draw nothing).
  const pad = tol + 2

  const pts: Pt[] = []
  const tris: number[] = []
  for (const isl of keep) {
    const raw = traceContour(labels, w, h, isl.id, isl.seed)
    if (raw.length < 3) continue
    let bound = rdpClosed(raw, tol)
    if (bound.length < 3) bound = rdpClosed(raw, tol / 2)
    if (bound.length < 3) continue
    bound = subdivideClosed(bound, step)
    bound = padOutward(bound, pad)

    const base = pts.length
    const local: Pt[] = bound.map((p) => ({ x: p.x, y: p.y }))
    const tooClose = (x: number, y: number, r: number) => {
      for (const p of local) if (Math.hypot(p.x - x, p.y - y) < r) return true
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
          if (pointInPoly(gx, gy, bound) && !tooClose(gx, gy, guideStep * 0.55)) local.push({ x: gx, y: gy })
        }
      }
    }

    // interior fill at the same spacing as the boundary, on a staggered grid for even triangles
    const fixed = local.length // boundary + guide points never move during relaxation
    {
      const margin = step * 0.5
      let row = 0
      for (let y = step * 0.7; y < h; y += step * 0.87, row++) {
        const off = row % 2 ? step / 2 : 0
        for (let x = step * 0.5 + off; x < w; x += step) {
          if (pointInPoly(x, y, bound) && !tooClose(x, y, margin)) local.push({ x, y })
        }
      }
    }

    // Lloyd relaxation: pull each interior point toward its Delaunay neighbours' centroid —
    // evens out triangle sizes and kills slivers where the grid meets the outline
    for (let iter = 0; iter < 2 && local.length > fixed; iter++) {
      const t0 = delaunay(local)
      const sumX = new Float64Array(local.length)
      const sumY = new Float64Array(local.length)
      const cnt = new Int32Array(local.length)
      const acc = (a: number, b: number) => { sumX[a] += local[b].x; sumY[a] += local[b].y; cnt[a]++ }
      for (let t = 0; t < t0.length; t += 3) {
        acc(t0[t], t0[t + 1]); acc(t0[t], t0[t + 2])
        acc(t0[t + 1], t0[t]); acc(t0[t + 1], t0[t + 2])
        acc(t0[t + 2], t0[t]); acc(t0[t + 2], t0[t + 1])
      }
      for (let i = fixed; i < local.length; i++) {
        if (!cnt[i]) continue
        const nx = local[i].x + (sumX[i] / cnt[i] - local[i].x) * 0.7
        const ny = local[i].y + (sumY[i] / cnt[i] - local[i].y) * 0.7
        if (pointInPoly(nx, ny, bound)) local[i] = { x: nx, y: ny }
      }
    }

    // Delaunay triangulate this island, keeping triangles whose centroid lies inside its outline
    const rawTris = delaunay(local)
    for (let t = 0; t < rawTris.length; t += 3) {
      const a = local[rawTris[t]]
      const b = local[rawTris[t + 1]]
      const c = local[rawTris[t + 2]]
      if (pointInPoly((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, bound)) {
        tris.push(base + rawTris[t], base + rawTris[t + 1], base + rawTris[t + 2])
      }
    }
    pts.push(...local)
  }
  if (pts.length < 3 || !tris.length) return { vertices: [], uvs: [], triangles: [], cols: 0, rows: 0 }

  // to centred local space + UVs. Padded points just outside the image keep RAW uvs (may leave
  // [0,1]): the renderer's affine mapping stays well-conditioned and pixels beyond the bitmap
  // are simply transparent. Clamping instead degenerates edge triangles → they vanish (crops).
  const vertices = pts.map((p) => ({ x: p.x - w / 2, y: p.y - h / 2 }))
  const uvs = pts.map((p) => ({ u: p.x / w, v: p.y / h }))
  return { vertices, uvs, triangles: tris, cols: 0, rows: 0 }
}
