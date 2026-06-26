import type { ImageAsset, Mesh } from '../types'
import { applyToPoint, type Mat } from '../math'

/** Build a regular cols×rows grid mesh covering an image, centered on origin. */
export function makeGridMesh(asset: ImageAsset, cols = 4, rows = 4): Mesh {
  const vertices: { x: number; y: number }[] = []
  const uvs: { u: number; v: number }[] = []
  const w = asset.width
  const h = asset.height
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols
      const v = j / rows
      vertices.push({ x: (u - 0.5) * w, y: (v - 0.5) * h })
      uvs.push({ u, v })
    }
  }
  const triangles: number[] = []
  const stride = cols + 1
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * stride + i
      const b = a + 1
      const c = a + stride
      const d = c + 1
      triangles.push(a, b, c, b, d, c)
    }
  }
  return { vertices, uvs, triangles, cols, rows }
}

function signedArea(p: { x: number; y: number }[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length
    a += p[i].x * p[j].y - p[j].x * p[i].y
  }
  return a / 2
}

function pointInTri(
  px: number, py: number,
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
  const neg = d1 < 0 || d2 < 0 || d3 < 0
  const pos = d1 > 0 || d2 > 0 || d3 > 0
  return !(neg && pos)
}

/** Ear-clipping triangulation of a simple polygon. Returns index triples. */
export function earClip(poly: { x: number; y: number }[]): number[] {
  const n = poly.length
  if (n < 3) return []
  const idx = Array.from({ length: n }, (_, i) => i)
  if (signedArea(poly) < 0) idx.reverse() // ensure CCW
  const tris: number[] = []
  let guard = 0
  while (idx.length > 3 && guard++ < n * n + 10) {
    let clipped = false
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i - 1 + idx.length) % idx.length]
      const b = idx[i]
      const c = idx[(i + 1) % idx.length]
      const A = poly[a]
      const B = poly[b]
      const C = poly[c]
      // convex corner?
      if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) <= 0) continue
      // no other vertex inside the ear
      let contains = false
      for (const k of idx) {
        if (k === a || k === b || k === c) continue
        if (pointInTri(poly[k].x, poly[k].y, A.x, A.y, B.x, B.y, C.x, C.y)) {
          contains = true
          break
        }
      }
      if (contains) continue
      tris.push(a, b, c)
      idx.splice(i, 1)
      clipped = true
      break
    }
    if (!clipped) break // degenerate; bail with what we have
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2])
  return tris
}

/** Build a mesh from a traced outline (points in image-local centered space). */
type Pt = { x: number; y: number }

/** Even-odd ray-cast point-in-polygon. */
function pointInPoly(x: number, y: number, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
/** Distance from a point to the nearest polygon edge. */
function distToPoly(x: number, y: number, poly: Pt[]): number {
  let best = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i]
    const dx = b.x - a.x, dy = b.y - a.y
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)))
  }
  return best
}

/** Bowyer–Watson Delaunay triangulation → index triples into `pts`. */
function delaunay(pts: Pt[]): number[] {
  const n = pts.length
  if (n < 3) return []
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity
  for (const p of pts) { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y) }
  const dmax = Math.max(maxx - minx, maxy - miny) || 1
  const mx = (minx + maxx) / 2, my = (miny + maxy) / 2
  const v: Pt[] = [...pts, { x: mx - 20 * dmax, y: my - dmax }, { x: mx, y: my + 20 * dmax }, { x: mx + 20 * dmax, y: my - dmax }]
  const circ = (a: Pt, b: Pt, c: Pt) => {
    const ad = a.x * a.x + a.y * a.y, bd = b.x * b.x + b.y * b.y, cd = c.x * c.x + c.y * c.y
    const D = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
    if (Math.abs(D) < 1e-9) return { x: 0, y: 0, r2: Infinity }
    const ux = (ad * (b.y - c.y) + bd * (c.y - a.y) + cd * (a.y - b.y)) / D
    const uy = (ad * (c.x - b.x) + bd * (a.x - c.x) + cd * (b.x - a.x)) / D
    return { x: ux, y: uy, r2: (a.x - ux) ** 2 + (a.y - uy) ** 2 }
  }
  let tris: [number, number, number][] = [[n, n + 1, n + 2]]
  for (let i = 0; i < n; i++) {
    const p = v[i]
    const edges: [number, number][] = []
    tris = tris.filter((t) => {
      const cc = circ(v[t[0]], v[t[1]], v[t[2]])
      if ((p.x - cc.x) ** 2 + (p.y - cc.y) ** 2 <= cc.r2) { edges.push([t[0], t[1]], [t[1], t[2]], [t[2], t[0]]); return false }
      return true
    })
    for (let e = 0; e < edges.length; e++) {
      let shared = false
      for (let f = 0; f < edges.length; f++) {
        if (e === f) continue
        if ((edges[e][0] === edges[f][0] && edges[e][1] === edges[f][1]) || (edges[e][0] === edges[f][1] && edges[e][1] === edges[f][0])) { shared = true; break }
      }
      if (!shared) tris.push([edges[e][0], edges[e][1], i])
    }
  }
  const out: number[] = []
  for (const t of tris) if (t[0] < n && t[1] < n && t[2] < n) out.push(t[0], t[1], t[2])
  return out
}

/** Build a mesh from a boundary outline. Adds INTERIOR vertices (a grid clipped to the shape) and
 *  Delaunay-triangulates the lot, so the mesh has internal triangles and deforms/bends smoothly —
 *  not just a fan of the boundary points. */
export function makePolygonMesh(asset: ImageAsset, points: Pt[]): Mesh {
  const verts: Pt[] = points.map((p) => ({ x: p.x, y: p.y }))
  // interior sampling spacing ≈ the average boundary edge, so interior triangles match the boundary
  let perim = 0
  for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; perim += Math.hypot(b.x - a.x, b.y - a.y) }
  const step = Math.max(10, perim / Math.max(8, points.length))
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity
  for (const p of points) { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y) }
  for (let y = miny + step; y < maxy; y += step) {
    const row = Math.round((y - miny) / step)
    for (let x = minx + (row % 2 ? step / 2 : 0) + step; x < maxx; x += step) { // staggered rows = nicer triangles
      if (pointInPoly(x, y, points) && distToPoly(x, y, points) > step * 0.45) verts.push({ x, y })
      if (verts.length > 600) break // safety cap
    }
  }
  let triangles = earClip(points)
  if (verts.length > points.length) {
    // Delaunay of boundary+interior isn't boundary-constrained, so drop triangles outside a
    // concave outline (centroid test). Fall back to the ear-clip if culling left too few.
    const tris = delaunay(verts)
    const kept: number[] = []
    for (let t = 0; t < tris.length; t += 3) {
      const a = verts[tris[t]], b = verts[tris[t + 1]], c = verts[tris[t + 2]]
      if (pointInPoly((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, points)) kept.push(tris[t], tris[t + 1], tris[t + 2])
    }
    if (kept.length >= points.length) triangles = kept
  }
  const uvs = verts.map((p) => ({ u: p.x / asset.width + 0.5, v: p.y / asset.height + 0.5 }))
  return { vertices: verts, uvs, triangles, cols: 0, rows: 0 }
}

/**
 * Draw a textured triangle by clipping to the destination triangle and applying
 * the affine map that takes the source (image-pixel) triangle onto it. All
 * coordinates are in device pixels; the context's base transform is reset to
 * identity for the duration.
 */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  d0: [number, number],
  d1: [number, number],
  d2: [number, number],
  s0: [number, number],
  s1: [number, number],
  s2: [number, number],
) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  // expand the triangle ~0.4px outward from its centroid to hide seams
  const cx = (d0[0] + d1[0] + d2[0]) / 3
  const cy = (d0[1] + d1[1] + d2[1]) / 3
  const grow = (p: [number, number]): [number, number] => {
    const dx = p[0] - cx
    const dy = p[1] - cy
    const len = Math.hypot(dx, dy) || 1
    return [p[0] + (dx / len) * 0.5, p[1] + (dy / len) * 0.5]
  }
  const e0 = grow(d0)
  const e1 = grow(d1)
  const e2 = grow(d2)

  ctx.beginPath()
  ctx.moveTo(e0[0], e0[1])
  ctx.lineTo(e1[0], e1[1])
  ctx.lineTo(e2[0], e2[1])
  ctx.closePath()
  ctx.clip()

  const denom = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1])
  if (Math.abs(denom) < 1e-6) {
    ctx.restore()
    return
  }
  const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / denom
  const c = ((s1[0] - s0[0]) * (d2[0] - d0[0]) - (s2[0] - s0[0]) * (d1[0] - d0[0])) / denom
  const e = d0[0] - a * s0[0] - c * s0[1]
  const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / denom
  const d = ((s1[0] - s0[0]) * (d2[1] - d0[1]) - (s2[0] - s0[0]) * (d1[1] - d0[1])) / denom
  const f = d0[1] - b * s0[0] - d * s0[1]

  ctx.setTransform(a, b, c, d, e, f)
  ctx.drawImage(img, 0, 0)
  ctx.restore()
}

/**
 * Render a slot's mesh. `m` is the CSS-space matrix from image-local space to
 * screen (viewMat * boneWorld * slotOffset); `dpr` bakes device pixels in.
 */
export function drawMesh(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  asset: ImageAsset,
  mesh: Mesh,
  m: Mat,
  dpr: number,
) {
  const screen = mesh.vertices.map((v) => {
    const [x, y] = applyToPoint(m, v.x, v.y)
    return [x * dpr, y * dpr] as [number, number]
  })
  const src = mesh.uvs.map(
    (uv) => [uv.u * asset.width, uv.v * asset.height] as [number, number],
  )
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const i0 = mesh.triangles[t]
    const i1 = mesh.triangles[t + 1]
    const i2 = mesh.triangles[t + 2]
    drawTexturedTriangle(ctx, img, screen[i0], screen[i1], screen[i2], src[i0], src[i1], src[i2])
  }
}
