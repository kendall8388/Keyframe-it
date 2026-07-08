import { useState } from 'react'
import { useStore } from '../store'
import type { SkeletonDoc } from '../types'
import { THEMES } from '../theme'
import type { FxId } from '../fx'

/** A FX pack row header: title + Apply + a per-effect ✕ remove. */
function FxHead({ label, id, onApply, onRemove }: { label: string; id: FxId; onApply: () => void; onRemove: (id: FxId) => void }) {
  return (
    <div className="fx-row-head">
      <b>{label}</b>
      <span className="fx-head-btns">
        <button className="accent" onClick={onApply}>Apply</button>
        <button className="mini danger fx-x" title="Remove this effect" onClick={() => onRemove(id)}>✕</button>
      </span>
    </div>
  )
}

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

/** Sample the average opaque colour of the symbol's main body image (for "Match symbol"). */
function sampleBodyColor(doc: SkeletonDoc): Promise<string | null> {
  const sym = doc.bones.find((b) => b.name === 'symbol') ?? doc.bones.find((b) => b.parentId)
  const slot =
    doc.slots.find((s) => s.boneId === sym?.id && s.imageId && !s.clip && !s.id.startsWith('fx-')) ??
    doc.slots.find((s) => s.imageId && !s.clip && !s.id.startsWith('fx-'))
  const img = slot ? doc.images.find((i) => i.id === slot.imageId) : null
  if (!img) return Promise.resolve(null)
  return new Promise((res) => {
    const im = new Image()
    im.onload = () => {
      const c = document.createElement('canvas')
      c.width = im.width
      c.height = im.height
      const x = c.getContext('2d')!
      x.drawImage(im, 0, 0)
      const d = x.getImageData(0, 0, im.width, im.height).data
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++ }
      if (!n) return res(null)
      res('#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join(''))
    }
    im.onerror = () => res(null)
    im.src = img.src
  })
}

/**
 * The Win-FX dock panel: tune & apply the FX packs to the current symbol. Win packs key into the
 * `win` clip; "Anticipation" keys the `anticipation` clip. The tint colours the glow / rays /
 * anticipation glow. Each Apply stacks & is undoable; re-applying re-keys in place. "Clear all FX"
 * strips every fx-* slot/bone/image.
 */
export function FxPanel() {
  const addFx = useStore((s) => s.addFx)
  const removeFx = useStore((s) => s.removeFx)
  const clearFx = useStore((s) => s.clearFx)
  const applyTheme = useStore((s) => s.applyTheme)
  const clearTheme = useStore((s) => s.clearTheme)
  const activeTheme = useStore((s) => s.doc.theme)
  const [theming, setTheming] = useState(false)

  const pickTheme = async (id: string) => {
    setTheming(true)
    try { await applyTheme(id) } finally { setTheming(false) }
  }

  const [color, setColor] = useState('#ffd25c')
  const [glow, setGlow] = useState(1)
  const [rays, setRays] = useState(1)
  const [count, setCount] = useState(3)
  const [sparkleI, setSparkleI] = useState(1)
  const [flash, setFlash] = useState(1)
  const [pop, setPop] = useState(0.34)
  const [antic, setAntic] = useState(1)
  const [coins, setCoins] = useState(6)
  const [conf, setConf] = useState(10)
  const [bolts, setBolts] = useState(5)
  const [stars, setStars] = useState(5)
  const [orbits, setOrbits] = useState(4)

  const tint = hexToRgb(color)
  const matchSymbol = async () => {
    const hex = await sampleBodyColor(useStore.getState().doc)
    if (hex) setColor(hex)
  }

  return (
    <div className="panel tool-panel fx-panel">
      <div className="hint">
        Win packs key the <b>win</b> clip; <b>Anticipation</b> keys the anticipation clip. The tint
        colours the glow / rays. Re-applying updates in place.
      </div>

      <div className="fx-row">
        <div className="fx-row-head">
          <b>🎨 Recolor theme</b>
          {activeTheme && <button onClick={() => clearTheme()} title="Restore the original colours">Clear</button>}
        </div>
        <div className="theme-swatches">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={'theme-swatch' + (activeTheme === t.id ? ' on' : '')}
              disabled={theming}
              title={`Recolor the symbol — ${t.label}`}
              onClick={() => pickTheme(t.id)}
              style={{ background: `linear-gradient(135deg, ${t.ramp[0]} 0%, ${t.ramp[1]} 55%, ${t.ramp[2]} 100%)` }}
            >
              <span className="theme-swatch-label">{t.label}</span>
            </button>
          ))}
        </div>
        <div className="hint" style={{ margin: 0 }}>One click recolours all the art (keeps shading) and tints the FX. Works on your own art too.</div>
      </div>

      <div className="fx-row">
        <div className="fx-row-head"><b>🎨 FX colour</b><button onClick={matchSymbol} title="Sample the symbol's average colour">Match symbol</button></div>
        <label className="field"><span>glow / rays tint</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="✨ Win glow" id="winGlow" onRemove={removeFx} onApply={() => addFx('winGlow', { intensity: glow, tint })} />
        <label className="field"><span>intensity {glow.toFixed(1)}×</span>
          <input type="range" min={0.4} max={1.8} step={0.1} value={glow} onChange={(e) => setGlow(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🔆 Light rays" id="rays" onRemove={removeFx} onApply={() => addFx('rays', { intensity: rays, tint })} />
        <label className="field"><span>intensity {rays.toFixed(1)}×</span>
          <input type="range" min={0.4} max={1.8} step={0.1} value={rays} onChange={(e) => setRays(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="💫 Sparkle burst" id="sparkleBurst" onRemove={removeFx} onApply={() => addFx('sparkleBurst', { count, intensity: sparkleI })} />
        <label className="field"><span>count {count}</span>
          <input type="range" min={1} max={8} step={1} value={count} onChange={(e) => setCount(+e.target.value)} />
        </label>
        <label className="field"><span>brightness {sparkleI.toFixed(1)}×</span>
          <input type="range" min={0.4} max={1.8} step={0.1} value={sparkleI} onChange={(e) => setSparkleI(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="⭕ Shockwave" id="shockwave" onRemove={removeFx} onApply={() => addFx('shockwave')} />
        <div className="hint" style={{ margin: 0 }}>A ring that bursts outward from the symbol on win.</div>
      </div>

      <div className="fx-row">
        <FxHead label="🎯 Pulse rings" id="pulseRing" onRemove={removeFx} onApply={() => addFx('pulseRing')} />
        <div className="hint" style={{ margin: 0 }}>Three concentric rings pulse outward in sequence on win.</div>
      </div>

      <div className="fx-row">
        <FxHead label="🪙 Coin shower" id="coinShower" onRemove={removeFx} onApply={() => addFx('coinShower', { count: coins })} />
        <label className="field"><span>coins {coins}</span>
          <input type="range" min={2} max={12} step={1} value={coins} onChange={(e) => setCoins(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🎊 Confetti" id="confetti" onRemove={removeFx} onApply={() => addFx('confetti', { count: conf })} />
        <label className="field"><span>pieces {conf}</span>
          <input type="range" min={4} max={18} step={1} value={conf} onChange={(e) => setConf(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🌟 Shine sweep" id="shineSweep" onRemove={removeFx} onApply={() => addFx('shineSweep')} />
        <div className="hint" style={{ margin: 0 }}>A highlight that sweeps across the symbol, clipped to its bounds.</div>
      </div>

      <div className="fx-row">
        <FxHead label="⚡ Hit flash" id="hitFlash" onRemove={removeFx} onApply={() => addFx('hitFlash', { intensity: flash })} />
        <label className="field"><span>intensity {flash.toFixed(1)}×</span>
          <input type="range" min={0.4} max={1.5} step={0.1} value={flash} onChange={(e) => setFlash(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🎉 Pop" id="pop" onRemove={removeFx} onApply={() => addFx('pop', { strength: pop })} />
        <label className="field"><span>overshoot {(1 + pop).toFixed(2)}×</span>
          <input type="range" min={0.1} max={0.7} step={0.02} value={pop} onChange={(e) => setPop(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="😬 Anticipation" id="anticipation" onRemove={removeFx} onApply={() => addFx('anticipation', { intensity: antic, tint })} />
        <div className="hint" style={{ margin: 0 }}>Shimmy + building glow on the <b>anticipation</b> clip (near-win tension).</div>
        <label className="field"><span>intensity {antic.toFixed(1)}×</span>
          <input type="range" min={0.4} max={1.8} step={0.1} value={antic} onChange={(e) => setAntic(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="💥 Payline streak" id="lightStreak" onRemove={removeFx} onApply={() => addFx('lightStreak', { tint })} />
        <div className="hint" style={{ margin: 0 }}>The classic payline hit: a hot beam sweeps across the symbol with an echo behind it (uses the tint).</div>
      </div>

      <div className="fx-row">
        <FxHead label="⚡ Electric arcs" id="electric" onRemove={removeFx} onApply={() => addFx('electric', { count: bolts })} />
        <label className="field"><span>bolts {bolts}</span>
          <input type="range" min={3} max={8} step={1} value={bolts} onChange={(e) => setBolts(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🌠 Star burst" id="starBurst" onRemove={removeFx} onApply={() => addFx('starBurst', { count: stars, tint })} />
        <label className="field"><span>stars {stars}</span>
          <input type="range" min={3} max={10} step={1} value={stars} onChange={(e) => setStars(+e.target.value)} />
        </label>
      </div>

      <div className="fx-row">
        <FxHead label="🪐 Orbiting sparkles" id="orbit" onRemove={removeFx} onApply={() => addFx('orbit', { count: orbits, tint })} />
        <div className="hint" style={{ margin: 0 }}>Circle the symbol for the whole win clip — spins exactly 360°, so it loops clean.</div>
        <label className="field"><span>sparkles {orbits}</span>
          <input type="range" min={2} max={8} step={1} value={orbits} onChange={(e) => setOrbits(+e.target.value)} />
        </label>
      </div>

      <button className="fx-clear" onClick={() => clearFx()} title="Remove every FX-added slot, bone, image and keyframe">🧹 Clear all FX</button>
    </div>
  )
}
