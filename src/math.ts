import type { Transform } from './types'

/** 2D affine matrix as [a, b, c, d, e, f] matching CanvasRenderingContext2D. */
export type Mat = [number, number, number, number, number, number]

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

const DEG = Math.PI / 180

/** Build a local matrix from a transform: translate * rotate * shear * scale.
 *  Shear-free transforms take a fast path that is bit-identical to the original. */
export function transformToMatrix(t: Transform): Mat {
  const shearX = t.shearX ?? 0
  const shearY = t.shearY ?? 0
  if (shearX === 0 && shearY === 0) {
    const r = t.rotation * DEG
    const cos = Math.cos(r)
    const sin = Math.sin(r)
    return [cos * t.scaleX, sin * t.scaleX, -sin * t.scaleY, cos * t.scaleY, t.x, t.y]
  }
  // Spine-style: the X axis is rotated by (rotation + shearX), the Y axis by
  // (rotation + 90 + shearY). With both shears 0 this equals the fast path above.
  const ax = (t.rotation + shearX) * DEG
  const ay = (t.rotation + 90 + shearY) * DEG
  return [
    Math.cos(ax) * t.scaleX,
    Math.sin(ax) * t.scaleX,
    Math.cos(ay) * t.scaleY,
    Math.sin(ay) * t.scaleY,
    t.x,
    t.y,
  ]
}

/** Multiply two affine matrices: result = a * b. */
export function multiply(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

/** Apply a matrix to a point. */
export function applyToPoint(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** Invert an affine matrix. */
export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-9) return IDENTITY
  const id = 1 / det
  const a = m[3] * id
  const b = -m[1] * id
  const c = -m[2] * id
  const d = m[0] * id
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}

/** World-space translation of a matrix. */
export function originOf(m: Mat): [number, number] {
  return [m[4], m[5]]
}

/** World rotation (degrees) encoded in a matrix. */
export function rotationOf(m: Mat): number {
  return Math.atan2(m[1], m[0]) / DEG
}

/** Decompose an affine matrix into a Transform (assumes no shear). */
export function decompose(m: Mat): Transform {
  const scaleX = Math.hypot(m[0], m[1])
  const det = m[0] * m[3] - m[1] * m[2]
  const scaleY = scaleX === 0 ? 0 : det / scaleX
  return {
    x: m[4],
    y: m[5],
    rotation: Math.atan2(m[1], m[0]) / DEG,
    scaleX,
    scaleY,
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** Shortest-path angle interpolation in degrees. */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % 360
  if (diff > 180) diff -= 360
  if (diff < -180) diff += 360
  return a + diff * t
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}
