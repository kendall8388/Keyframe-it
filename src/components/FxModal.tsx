import { token } from '../uiTheme'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { SkeletonDoc } from '../types'
import { THEMES } from '../theme'
import { applyFx, applyFxRecipe, FX_PACKS, FX_RECIPES, type FxId, type FxOptions, type FxRecipeId } from '../fx'
import { flushHistory } from '../history'
import type { Player } from '../runtime'
import { useDialogFocus } from './useDialogFocus'

const controls: Partial<Record<FxId, { count?: [number, number, number]; intensity?: boolean; tint?: boolean }>> = {
  winGlow: { intensity: true, tint: true }, rays: { intensity: true, tint: true },
  sparkleBurst: { count: [1, 8, 5], intensity: true, tint: true }, hitFlash: { intensity: true },
  anticipation: { intensity: true, tint: true }, coinShower: { count: [2, 12, 6] },
  confetti: { count: [4, 18, 12] }, electric: { count: [3, 8, 5], tint: true },
  starBurst: { count: [3, 10, 5], tint: true }, orbit: { count: [2, 8, 4], tint: true },
  lightStreak: { tint: true },
}
const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

async function sampleBodyColor(doc: SkeletonDoc): Promise<string | null> {
  const sym = doc.bones.find((b) => b.name === 'symbol') ?? doc.bones.find((b) => b.parentId && !b.id.startsWith('fx-'))
  const slot = doc.slots.find((s) => s.boneId === sym?.id && s.imageId && !s.clip && !s.id.startsWith('fx-')) ??
    doc.slots.find((s) => s.imageId && !s.clip && !s.id.startsWith('fx-'))
  const img = slot ? doc.images.find((i) => i.id === slot.imageId) : null
  if (!img) return null
  return new Promise((resolve) => {
    const im = new Image()
    im.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(64 * im.width / Math.max(im.width, im.height)))
        c.height = Math.max(1, Math.round(64 * im.height / Math.max(im.width, im.height)))
        const ctx = c.getContext('2d')!
        ctx.drawImage(im, 0, 0, c.width, c.height)
        const data = ctx.getImageData(0, 0, c.width, c.height).data
        let r = 0, g = 0, b = 0, n = 0
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++ }
        resolve(n ? '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') : null)
      } catch { resolve(null) }
    }
    im.onerror = () => resolve(null)
    im.src = img.src
  })
}

export function FxPanel() {
  const doc = useStore((s) => s.doc)
  const projectId = useStore((s) => s.projectId)
  const skinId = useStore((s) => s.activeSkinId)
  const [kind, setKind] = useState<'recipes' | 'effects'>('recipes')
  const [recipeId, setRecipeId] = useState<FxRecipeId>('softSparkle')
  const [effectId, setEffectId] = useState<FxId>('confetti')
  const [color, setColor] = useState('#ffd25c')
  const [count, setCount] = useState(12)
  const [intensity, setIntensity] = useState(1)
  const [strength, setStrength] = useState(0.34)
  const [status, setStatus] = useState('')
  const [theming, setTheming] = useState(false)
  const [preview, setPreview] = useState<ReturnType<typeof applyFx> | null>(null)
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const previewBox = useRef<HTMLDivElement>(null)
  useDialogFocus(previewBox, expanded)
  const canvas = useRef<HTMLCanvasElement>(null)
  const player = useRef<Player | null>(null)
  const recipe = FX_RECIPES.find((r) => r.id === recipeId)!
  const effect = FX_PACKS.find((r) => r.id === effectId)!
  const selected = kind === 'recipes' ? recipe : effect
  const knobs = controls[effectId] ?? {}
  const tint = hexToRgb(color)
  const options: FxOptions = { count, intensity, strength, ...(knobs.tint ? { tint } : {}) }
  const motion = kind === 'effects' && (effectId === 'pop' || effectId === 'anticipation')

  // A preview is a separate document. Any edit or project/skin switch invalidates it.
  useEffect(() => { setPreview(null); setExpanded(false) }, [doc, projectId, skinId, kind, recipeId, effectId, color, count, intensity, strength])
  useEffect(() => { setStatus('') }, [projectId, kind, recipeId, effectId, color, count, intensity, strength])
  useEffect(() => {
    if (!preview || !canvas.current) { setPlaying(false); return }
    let disposed = false
    const target = canvas.current
    setBusy(true)
    import('../runtime').then(({ createPlayer }) => createPlayer(target, preview.doc, {
      animation: preview.animId, skin: skinId, autoplay: false, background: token('sunken', '#111923'), padding: 0.12,
    })).then((next) => {
      if (disposed) { next.destroy(); return }
      player.current = next
      setBusy(false)
      // Clicking Preview requests playback; reduced-motion users get a still and explicit Play.
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden) { next.play(); setPlaying(true) }
      else next.seek((preview.doc.animations.find((a) => a.id === preview.animId)?.duration ?? 1) * 0.3)
    }).catch(() => { if (!disposed) { setBusy(false); setStatus('Preview could not load. Try again.'); setPreview(null) } })
    const hide = () => { if (document.hidden) { player.current?.pause(); setPlaying(false) } }
    document.addEventListener('visibilitychange', hide)
    return () => { disposed = true; player.current?.destroy(); player.current = null; setBusy(false); document.removeEventListener('visibilitychange', hide) }
  }, [preview, skinId])

  const buildPreview = () => {
    try { setPreview(kind === 'recipes' ? applyFxRecipe(doc, recipeId, tint) : applyFx(doc, effectId, options)); setStatus('Preview only — your project has not changed.') }
    catch (e) { setStatus((e as Error).message) }
  }
  const commit = (action: () => void, message: string) => {
    try { flushHistory(); action(); flushHistory(); setStatus(message) }
    catch (e) { setStatus((e as Error).message) }
  }

  return <div className="panel tool-panel fx-panel">
    <div className="fx-intro"><b>Make the moment feel special</b><p>Preview on your artwork, then apply editable keyframes. Combinations layer with your existing effects.</p></div>
    <div className="fx-mode" aria-label="Effect library">
      <button aria-pressed={kind === 'recipes'} onClick={() => setKind('recipes')}>Combinations</button>
      <button aria-pressed={kind === 'effects'} onClick={() => setKind('effects')}>Individual effects</button>
    </div>
    {kind === 'recipes' ? <div className="fx-recipes">{FX_RECIPES.map((r) => <button key={r.id} className="fx-recipe" aria-pressed={r.id === recipeId} onClick={() => setRecipeId(r.id)}><b>{r.label}</b><span>{r.effects.length} coordinated effects</span></button>)}</div> :
      <label className="field"><span>Effect</span><select value={effectId} onChange={(e) => { const id = e.target.value as FxId; setEffectId(id); setCount(controls[id]?.count?.[2] ?? 5); setIntensity(1); setStrength(0.34) }}>{FX_PACKS.map((fx) => <option key={fx.id} value={fx.id}>{fx.label}</option>)}</select></label>}
    <div className="fx-row fx-selected">
      <b>{selected.label}</b><p className="hint">{selected.desc}</p>
      {kind === 'recipes' && <div className="fx-ingredients">{recipe.effects.map((item) => <span key={item.id}>{FX_PACKS.find((p) => p.id === item.id)!.label}</span>)}</div>}
      {(kind === 'recipes' || knobs.tint) && <><label className="field"><span>Light colour</span><input aria-label="Effect light colour" type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
        <div className="fx-colours">{[['Gold', '#ffd25c'], ['Ice', '#80dfff'], ['Rose', '#ff8dcc'], ['Mint', '#8fffc2'], ['White', '#ffffff']].map(([name, hex]) => <button key={hex} aria-label={`${name} effect colour`} aria-pressed={color === hex} title={name} style={{ background: hex }} onClick={() => setColor(hex)} />)}
          <button onClick={async () => { const original = useStore.getState().doc; const hex = await sampleBodyColor(original); if (useStore.getState().doc !== original) return; if (hex) setColor(hex); else setStatus('Could not sample the artwork. Choose a colour above.') }}>Match artwork</button></div></>}
      {kind === 'effects' && knobs.count && <label className="field"><span>Particles {count}</span><input aria-label="Particle count" type="range" min={knobs.count[0]} max={knobs.count[1]} step={1} value={count} onChange={(e) => setCount(+e.target.value)} /></label>}
      {kind === 'effects' && knobs.intensity && <label className="field"><span>Intensity {intensity.toFixed(1)}×</span><input aria-label="Effect intensity" type="range" min={0.4} max={1.5} step={0.1} value={intensity} onChange={(e) => setIntensity(+e.target.value)} /></label>}
      {kind === 'effects' && effectId === 'pop' && <label className="field"><span>Overshoot {(1 + strength).toFixed(2)}×</span><input aria-label="Pop overshoot" type="range" min={0.1} max={0.7} step={0.02} value={strength} onChange={(e) => setStrength(+e.target.value)} /></label>}
      <div ref={previewBox} className={'fx-preview' + (expanded ? ' fx-preview-expanded' : '')} role={expanded ? 'dialog' : undefined} aria-modal={expanded ? true : undefined} aria-label={expanded ? 'Animation effect preview' : undefined} onKeyDown={(e) => { if (expanded) { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); setExpanded(false) } } }}>
        {preview ? <canvas ref={canvas} width={480} height={360} aria-label={`${selected.label} preview on current artwork`} /> : <div className="fx-preview-empty"><span>▶</span><b>Try it on your artwork</b><small>Preview before making a change</small></div>}
        {busy && <span className="hint">Preparing preview…</span>}
        {preview && <div className="fx-preview-tools"><button disabled={busy} onClick={() => { if (playing) player.current?.pause(); else player.current?.play(); setPlaying(!playing) }}>{playing ? 'Pause preview' : 'Play preview'}</button><button onClick={() => setExpanded(!expanded)}>{expanded ? 'Close large preview' : 'Enlarge preview'}</button>
          <label>Scrub preview<input aria-label="Preview frame" type="range" min={0} max={1} step={0.01} defaultValue={0} disabled={busy} onChange={(e) => { player.current?.pause(); setPlaying(false); player.current?.seek(+e.target.value * (preview.doc.animations.find((a) => a.id === preview.animId)?.duration ?? 1)) }} /></label>
        </div>}
      </div>
      <div className="fx-actions"><button disabled={!doc.bones.length || busy} onClick={buildPreview}>{preview ? 'Replay preview' : 'Preview'}</button>
        <button className="accent" disabled={!doc.bones.length} onClick={() => commit(() => {
          const state = useStore.getState()
          if (kind === 'recipes') state.addFxRecipe(recipeId, tint)
          else state.addFx(effectId, options)
        }, `${selected.label} applied. Undo restores your previous animation.`)}>Apply {kind === 'recipes' ? 'combination' : 'effect'}</button>
      </div>
      <p className="hint">Applies to <b>{effectId === 'anticipation' && kind === 'effects' ? 'anticipation' : 'win'}</b>. Re-applying updates the same effects. {motion && 'Replaces the main bone’s motion in this clip. Use Undo to restore it.'}</p>
      {kind === 'effects' && !motion && <button onClick={() => commit(() => useStore.getState().removeFx(effectId), 'Effect removed. Undo restores it.')}>Remove this effect</button>}
    </div>
    <p className="fx-status" role="status">{status}</p>
    <details className="fx-row"><summary>Recolour artwork</summary>
      <div className="theme-swatches">{THEMES.map((t) => <button key={t.id} className={'theme-swatch' + (doc.theme === t.id ? ' on' : '')} disabled={theming} title={`Recolour artwork — ${t.label}`} onClick={async () => { setTheming(true); try { await useStore.getState().applyTheme(t.id) } catch { setStatus('Could not recolour this artwork.') } finally { setTheming(false) } }} style={{ background: `linear-gradient(135deg, ${t.ramp[0]}, ${t.ramp[1]} 55%, ${t.ramp[2]})` }}><span className="theme-swatch-label">{t.label}</span></button>)}</div>
      {doc.theme && <button onClick={() => useStore.getState().clearTheme()}>Restore original colours</button>}
    </details>
    <details className="fx-row"><summary>Clear effect artwork</summary><p className="hint">Removes generated FX artwork and its tracks. Pop and anticipation motion on your original bones stays in place.</p><button className="danger" onClick={() => commit(() => useStore.getState().clearFx(), 'Effect artwork cleared. Undo restores it.')}>Clear effect artwork</button></details>
  </div>
}
