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
export function makePolygonMesh(asset: ImageAsset, points: { x: number; y: number }[]): Mesh {
  const vertices = points.map((p) => ({ x: p.x, y: p.y }))
  const uvs = points.map((p) => ({
    u: p.x / asset.width + 0.5,
    v: p.y / asset.height + 0.5,
  }))
  return { vertices, uvs, triangles: earClip(points), cols: 0, rows: 0 }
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
