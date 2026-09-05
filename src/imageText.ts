import type { TextMeta } from './imageEditorDocument'
const clampN = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const renderTextMeta = (g: CanvasRenderingContext2D, m: TextMeta) => {
  g.font = `${m.italic ? 'italic ' : ''}${m.bold ? 'bold ' : ''}${m.size}px "${m.font}"`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  const bend = m.warp ? clampN(m.warp.bend, -100, 100) : 0
  const warpOn = !!m.warp && Math.abs(bend) >= 3
  const vertical = !!m.vertical
  const dh = clampN(m.distH ?? 0, -100, 100) / 100
  const dv = clampN(m.distV ?? 0, -100, 100) / 100
  if (!warpOn && !vertical && !dh && !dv) {
    if (m.outline > 0) {
      g.strokeStyle = m.stroke
      g.lineWidth = m.outline
      g.strokeText(m.str, m.x, m.y)
    }
    g.fillStyle = m.fill
    g.fillText(m.str, m.x, m.y)
    return
  }
  // per-character layout in STRING SPACE: u runs along the string, v is perpendicular
  // (screen-down for horizontal text). Vertical orientation just swaps the axes.
  const chars = [...m.str]
  const baseAdv = vertical
    ? chars.map(() => m.size * 1.05) // stacked: advance by the em height
    : chars.map((c) => g.measureText(c).width)
  const total = Math.max(1, baseAdv.reduce((a, b2) => a + b2, 0))
  const b = bend / 100
  const kind = warpOn ? m.warp!.kind : null
  const bell = (t: number) => 1 - (2 * t - 1) ** 2 // 0 at the ends, 1 in the middle
  // shape parameter along the string (0..1, from unscaled advances)…
  let cum = 0
  const ts = chars.map((_, i) => {
    const t = (cum + baseAdv[i] / 2) / total
    cum += baseAdv[i]
    return t
  })
  // …then each character's scale (warp-kind dependent, times the H-distortion perspective)…
  const scales = ts.map((t) => {
    let sx = 1, sy = 1
    if (kind === 'bulge' || kind === 'shellL' || kind === 'shellU') sy = 1 + 0.8 * b * bell(t)
    else if (kind === 'fish') sx = 1 + 0.7 * b * bell(t)
    else if (kind === 'fisheye') sx = sy = 1 + 1.4 * b * bell(t) ** 3
    else if (kind === 'inflate') sx = sy = 1 + 0.5 * b * bell(t)
    else if (kind === 'squeeze') sy = 1 + 0.6 * b * (1 - 2 * bell(t))
    if (dh) { // perspective: letters grow toward one end, shrink toward the other
      const k = 1 + 0.9 * dh * (t - 0.5)
      sx *= k
      sy *= k
    }
    return { sx: Math.max(0.15, sx), sy: Math.max(0.15, sy) }
  })
  // …and scaled advances, so wider/narrower letters don't overlap or gap
  const advs = baseAdv.map((w, i) => w * (vertical ? scales[i].sy : scales[i].sx))
  const sTotal = Math.max(1, advs.reduce((a, c) => a + c, 0))
  const pass = (mode: 'stroke' | 'fill') => {
    let adv = 0
    for (let i = 0; i < chars.length; i++) {
      const s = adv + advs[i] / 2 - sTotal / 2 // arc-length from the string centre
      adv += advs[i]
      if (chars[i].trim() === '') continue
      const t = ts[i]
      const { sx, sy } = scales[i]
      let u = s, v = 0, rot = 0
      if (kind === 'arc') {
        // bend>0 arcs upward (rainbow): circle centre sits |R| below the anchor
        const angTotal = b * Math.PI // up to ±180° across the whole string
        const R = sTotal / Math.abs(angTotal)
        const sign = b > 0 ? 1 : -1
        const a = s / R
        u = R * Math.sin(a)
        v = sign * R * (1 - Math.cos(a))
        rot = sign * a
      } else if (kind === 'arch') {
        v = -b * m.size * 0.8 * bell(t) // parabolic lift, letters stay upright
      } else if (kind === 'shellL') {
        v = (sy - 1) * m.size * 0.5 // extra height grows DOWNWARD (top edge stays)
      } else if (kind === 'shellU') {
        v = -(sy - 1) * m.size * 0.5 // extra height grows UPWARD (bottom edge stays)
      } else if (kind === 'flag') {
        v = b * m.size * 0.5 * Math.sin(t * Math.PI * 3) // 1.5 ripples, upright letters
      } else if (kind === 'wave') {
        const amp = b * m.size * 0.6 // one full sine, letters tilt along the slope
        const ph = (s / sTotal) * Math.PI * 2
        v = amp * Math.sin(ph)
        rot = Math.atan((amp * Math.cos(ph) * Math.PI * 2) / sTotal)
      } else if (kind === 'fish') {
        v = b * m.size * 0.2 * Math.sin(t * Math.PI * 2) // body swells, slight S-curve
      } else if (kind === 'rise') {
        v = -b * s * 0.35 // constant slope up (or down) across the string
        rot = -Math.atan(0.35 * b)
      } else if (kind === 'twist') {
        rot = b * (t - 0.5) * Math.PI // rotation sweeps ±90° end to end at full bend
      }
      const px = vertical ? m.x + v : m.x + u
      const py = vertical ? m.y + u : m.y + v
      g.save()
      g.translate(px, py)
      g.rotate(rot)
      if (sx !== 1 || sy !== 1) g.scale(sx, sy)
      if (dv) g.transform(1, 0, -dv * 0.7, 1, 0, 0) // V-distortion: glyphs lean
      if (mode === 'stroke') {
        g.strokeStyle = m.stroke
        g.lineWidth = m.outline / ((sx + sy) / 2) // keep the outline visually uniform
        g.strokeText(chars[i], 0, 0)
      } else {
        g.fillStyle = m.fill
        g.fillText(chars[i], 0, 0)
      }
      g.restore()
    }
  }
  if (m.outline > 0) pass('stroke')
  pass('fill')
}
