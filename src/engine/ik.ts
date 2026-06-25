// Inverse kinematics. FABRIK (Forward And Backward Reaching IK) solves a chain
// of any length so the end effector reaches a target.

export interface Pt {
  x: number
  y: number
}

/**
 * FABRIK (Forward And Backward Reaching IK) for an N-segment chain.
 * `joints` has lengths.length + 1 points; joints[0] is the fixed anchor.
 * Returns the new joint positions reaching toward (tx, ty).
 */
export function solveFabrik(
  joints: Pt[],
  lengths: number[],
  tx: number,
  ty: number,
  iterations = 14,
): Pt[] {
  const n = joints.length
  const p = joints.map((j) => ({ x: j.x, y: j.y }))
  const base = { x: p[0].x, y: p[0].y }
  const total = lengths.reduce((a, b) => a + b, 0)
  const dx = tx - base.x
  const dy = ty - base.y
  const dist = Math.hypot(dx, dy)

  if (dist > total) {
    // unreachable — stretch straight toward the target
    const ux = dx / (dist || 1)
    const uy = dy / (dist || 1)
    for (let i = 1; i < n; i++) {
      p[i].x = p[i - 1].x + ux * lengths[i - 1]
      p[i].y = p[i - 1].y + uy * lengths[i - 1]
    }
    return p
  }

  for (let iter = 0; iter < iterations; iter++) {
    // backward pass: end effector -> base
    p[n - 1].x = tx
    p[n - 1].y = ty
    for (let i = n - 2; i >= 0; i--) {
      const ddx = p[i].x - p[i + 1].x
      const ddy = p[i].y - p[i + 1].y
      const r = lengths[i] / (Math.hypot(ddx, ddy) || 1e-6)
      p[i].x = p[i + 1].x + ddx * r
      p[i].y = p[i + 1].y + ddy * r
    }
    // forward pass: base -> end effector
    p[0].x = base.x
    p[0].y = base.y
    for (let i = 1; i < n; i++) {
      const ddx = p[i].x - p[i - 1].x
      const ddy = p[i].y - p[i - 1].y
      const r = lengths[i - 1] / (Math.hypot(ddx, ddy) || 1e-6)
      p[i].x = p[i - 1].x + ddx * r
      p[i].y = p[i - 1].y + ddy * r
    }
    if (Math.hypot(p[n - 1].x - tx, p[n - 1].y - ty) < 0.4) break
  }
  return p
}
