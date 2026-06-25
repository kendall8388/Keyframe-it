import { useEffect, useRef, useState } from 'react'

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export function hexToHsv(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

export function hsvToHex(h: number, s: number, v: number) {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  let r = 0, g = 0, b = 0
  if (h < 60) { r = c; g = x } else if (h < 120) { r = x; g = c } else if (h < 180) { g = c; b = x } else if (h < 240) { g = x; b = c } else if (h < 300) { r = x; b = c } else { r = c; b = x }
  const to = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0')
  return '#' + to(r) + to(g) + to(b)
}

const PRESETS = ['#000000', '#ffffff', '#808080', '#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00ffff', '#0080ff', '#0000ff', '#8000ff', '#ff00ff']

/** A compact in-app HSV colour picker popover (SV square + hue slider + hex + presets). */
export function ColorPicker({
  value,
  onChange,
  onClose,
  anchor,
}: {
  value: string
  onChange: (hex: string) => void
  onClose: () => void
  anchor: { x: number; y: number }
}) {
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const svRef = useRef<HTMLDivElement>(null)
  const hueRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const dragging = useRef<'sv' | 'hue' | null>(null)

  const apply = (h: number, s: number, v: number) => {
    setHsv({ h, s, v })
    onChange(hsvToHex(h, s, v))
  }

  const onSV = (e: PointerEvent | React.PointerEvent) => {
    const r = svRef.current!.getBoundingClientRect()
    apply(hsv.h, clamp01((e.clientX - r.left) / r.width), 1 - clamp01((e.clientY - r.top) / r.height))
  }
  const onHue = (e: PointerEvent | React.PointerEvent) => {
    const r = hueRef.current!.getBoundingClientRect()
    apply(clamp01((e.clientX - r.left) / r.width) * 360, hsv.s, hsv.v)
  }

  // global drag + click-away
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (dragging.current === 'sv') onSV(e)
      else if (dragging.current === 'hue') onHue(e)
    }
    const up = () => (dragging.current = null)
    const down = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointerdown', down, true)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointerdown', down, true)
    }
  })

  const hex = hsvToHex(hsv.h, hsv.s, hsv.v)
  const hueColor = hsvToHex(hsv.h, 1, 1)

  return (
    <div className="cp-pop" ref={popRef} style={{ left: anchor.x, top: anchor.y }}>
      <div
        ref={svRef}
        className="cp-sv"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hueColor})` }}
        onPointerDown={(e) => { dragging.current = 'sv'; onSV(e) }}
      >
        <div className="cp-sv-cursor" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div ref={hueRef} className="cp-hue" onPointerDown={(e) => { dragging.current = 'hue'; onHue(e) }}>
        <div className="cp-hue-cursor" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </div>
      <div className="cp-row">
        <span className="cp-preview" style={{ background: hex }} />
        <input
          className="cp-hex"
          value={hex}
          onChange={(e) => {
            const v = e.target.value
            if (/^#[0-9a-fA-F]{6}$/.test(v)) {
              setHsv(hexToHsv(v))
              onChange(v)
            }
          }}
        />
        <button className="cp-done" onClick={onClose}>Done</button>
      </div>
      <div className="cp-presets">
        {PRESETS.map((p) => (
          <button key={p} className="cp-swatch" style={{ background: p }} onClick={() => { setHsv(hexToHsv(p)); onChange(p) }} title={p} />
        ))}
      </div>
    </div>
  )
}
