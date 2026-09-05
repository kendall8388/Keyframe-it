import { useEffect, useState } from 'react'
import { useStore } from '../store'
import type { ExportOpts } from '../export'
import { trackEvent } from '../metrics'
import { SharePreview } from './SharePreview'

type Format = 'gif' | 'sheet' | 'webm' | 'atlas' | 'html' | 'psd' | 'spine'

export function ExportModal() {
  const open = useStore((s) => s.exportOpen)
  const close = () => useStore.getState().setExportOpen(false)
  const doc = useStore((s) => s.doc)
  const activeAnimationId = useStore((s) => s.activeAnimationId)

  const [format, setFormat] = useState<Format>('gif')
  const [fps, setFps] = useState(doc.fps ?? 30) // default to the project's frame rate
  const [size, setSize] = useState(320)
  const [transparent, setTransparent] = useState(true)
  const [bg, setBg] = useState('#1b2330')
  const [padding, setPadding] = useState(2)
  const [atlasScale, setAtlasScale] = useState(1)
  const [spineVersion, setSpineVersion] = useState<'3.8' | '4.2'>('4.2')
  const [physicsExport, setPhysicsExport] = useState(false)
  const [binaryExport, setBinaryExport] = useState(false)
  // HTML player options
  const [htmlW, setHtmlW] = useState(480)
  const [htmlH, setHtmlH] = useState(480)
  const [htmlControls, setHtmlControls] = useState(true)
  const [htmlAutoplay, setHtmlAutoplay] = useState(true)
  const [htmlLoop, setHtmlLoop] = useState(true)
  const [htmlAnim, setHtmlAnim] = useState<string>('') // '' = first clip
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  // when the dialog opens, default fps to the project's frame rate
  useEffect(() => {
    if (open) setFps(doc.fps ?? 30)
  }, [open, doc.fps])

  if (!open) return null

  const anim = doc.animations.find((a) => a.id === activeAnimationId) ?? doc.animations[0]

  const run = async () => {
    setBusy(true)
    setStatus('Rendering…')
    try {
      // the encoders (GIF/WebM/PSD/Spine writers) are heavy and rarely needed at boot —
      // loaded on demand so they stay out of the main bundle
      const [{ exportAtlas, exportGif, exportHtml, exportLayeredPsd, exportSpriteSheet, exportWebM }, { exportSpineBundle }] =
        await Promise.all([import('../export'), import('../spineExport')])
      const opts: ExportOpts = {
        fps,
        size,
        background: transparent ? null : bg,
        skinId: useStore.getState().activeSkinId,
      }
      if (format === 'atlas') {
        const r = await exportAtlas(doc, padding, true, atlasScale)
        const saved = r.trimmedPx > 0 ? `, trimmed ${(r.trimmedPx / 1000).toFixed(0)}k transparent px` : ''
        const sc = atlasScale !== 1 ? ` @${atlasScale}×` : ''
        setStatus(`Saved atlas${sc} — ${r.count} images, ${r.width}×${r.height}px, ${(r.bytes / 1024).toFixed(0)} KB${saved} (+ JSON).`)
      } else if (format === 'spine') {
        const r = await exportSpineBundle(doc, atlasScale, spineVersion, { physics: physicsExport && spineVersion === '4.2', binary: binaryExport && spineVersion === '4.2' })
        const sc = atlasScale !== 1 ? ` @${atlasScale}×` : ''
        const runtime = spineVersion === '4.2' ? 'spine-pixi-v8 (Pixi v8)' : 'pixi-spine 3.x'
        const pageNote = r.pages > 1 ? ` across ${r.pages} texture pages` : ''
        const physNote = physicsExport && spineVersion === '4.2' ? ' · springs → live physics' : ''
        const skelExt = r.binary ? '.skel' : '.json'
        setStatus(`Saved Spine ${spineVersion} bundle${sc} (${skelExt} + .atlas + .png${r.pages > 1 ? 's' : ''}, zipped) — ${r.bones} bones, ${r.slots} slots, ${r.animations} clip${r.animations === 1 ? '' : 's'}${pageNote}${physNote}, ${(r.bytes / 1024).toFixed(0)} KB. Drop into ${runtime}.`)
      } else if (format === 'psd') {
        const r = await exportLayeredPsd(doc, { skinId: useStore.getState().activeSkinId })
        setStatus(
          `Saved layered PSD — ${r.layers} layer${r.layers === 1 ? '' : 's'}, ${r.width}×${r.height}px, ${(r.bytes / 1024).toFixed(0)} KB. Opens in Photoshop/Krita; re-importable here.`,
        )
      } else if (format === 'html') {
        const r = await exportHtml(doc, {
          animation: htmlAnim || null,
          background: transparent ? null : bg,
          loop: htmlLoop,
          autoplay: htmlAutoplay,
          controls: htmlControls,
          speed: 1,
          width: htmlW,
          height: htmlH,
          skinId: useStore.getState().activeSkinId,
          title: doc.name,
        })
        setStatus(
          `Saved self-contained HTML — ${(r.bytes / 1024).toFixed(0)} KB, ${r.animations} clip${r.animations === 1 ? '' : 's'}, ${r.images} images embedded. Double-click to open.`,
        )
      } else if (!anim) {
        setStatus('Create an animation first.')
        return
      } else if (format === 'sheet') {
        const r = await exportSpriteSheet(doc, anim, opts)
        setStatus(`Saved sprite sheet — ${r.frames} frames (${r.cols}×${r.rows}).`)
      } else if (format === 'gif') {
        const r = await exportGif(doc, anim, opts)
        setStatus(`Saved GIF — ${r.frames} frames, ${(r.bytes / 1024).toFixed(0)} KB.`)
      } else {
        const r = await exportWebM(doc, anim, opts)
        setStatus(`Saved WebM — ${(r.bytes / 1024).toFixed(0)} KB.`)
      }
      trackEvent('export_success', { format, source: 'editor' })
    } catch (e) {
      setStatus('Export failed: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal export-modal">
        <div className="modal-head">
          <span>⬇ Export animation</span>
          <button className="ob-x" onClick={close}>✕</button>
        </div>
        <div className="export-body">
          <div className="export-formats">
            {(['gif', 'sheet', 'webm', 'atlas', 'html', 'spine', 'psd'] as Format[]).map((f) => (
              <button key={f} className={format === f ? 'on' : ''} onClick={() => setFormat(f)}>
                {f === 'gif'
                  ? '🎞 GIF'
                  : f === 'sheet'
                    ? '🧩 Sheet'
                    : f === 'webm'
                      ? '🎬 WebM'
                      : f === 'atlas'
                        ? '🧱 Atlas'
                        : f === 'html'
                          ? '🌐 HTML'
                          : f === 'spine'
                            ? '🦴 Spine'
                            : '🗂 PSD'}
              </button>
            ))}
          </div>

          {format === 'spine' && (
            <div className="hint">
              A zipped <b>Spine-runtime bundle</b> (<code>.json</code> + <code>.atlas</code> + <code>.png</code>) for <b>{spineVersion === '4.2' ? 'spine-pixi-v8 (Pixi v8)' : 'pixi-spine 3.x'}</b>. Clips are baked to keyframes, so IK, springs &amp; constraints transfer. Meshed parts export as static regions (v1). Includes a <code>test.html</code> preview.
              <div style={{ marginTop: 6, color: 'var(--text)' }}>
                Exporting: <b>{doc.bones.length}</b> bones · <b>{doc.slots.length}</b> parts · <b>{doc.animations.length}</b> clip{doc.animations.length === 1 ? '' : 's'}
                {doc.animations.length === 0 && <span style={{ color: 'var(--muted)' }}> (rig only — no animations yet)</span>}
              </div>
            </div>
          )}
          {format === 'atlas' ? (
            <>
              <div className="hint">
                Packs all {doc.images.length} images into one atlas PNG + a coordinates
                JSON (for loading sprites efficiently in a game). Transparent margins are
                trimmed automatically.
              </div>
              <label className="field">
                <span>padding</span>
                <input type="number" min={0} max={16} value={padding} onChange={(e) => setPadding(+e.target.value || 0)} />
              </label>
              <label className="field" title="Export at higher resolution for retina / high-DPI screens">
                <span>resolution</span>
                <select value={atlasScale} onChange={(e) => setAtlasScale(+e.target.value)}>
                  <option value={1}>1× (standard)</option>
                  <option value={2}>2× (retina)</option>
                  <option value={3}>3×</option>
                </select>
              </label>
            </>
          ) : format === 'psd' ? (
            <>
              <div className="hint">
                Exports the character (setup pose) as a layered <code>.psd</code> — each part is its
                own positioned layer, plus a flattened composite. Open it in Photoshop / Krita /
                Procreate to repaint parts, then re-import here via <b>🗂 Import PSD</b>. {doc.slots.length} part
                {doc.slots.length === 1 ? '' : 's'} → layers.
              </div>
            </>
          ) : format === 'html' ? (
            <>
              <div className="hint">
                Exports one self-contained <code>.html</code> file — runtime, skeleton, and all{' '}
                {doc.images.length} images embedded. Double-click to open in any browser; no server
                or assets needed. {doc.animations.length} clip{doc.animations.length === 1 ? '' : 's'} included.
              </div>
              <label className="field">
                <span>default clip</span>
                <select value={htmlAnim} onChange={(e) => setHtmlAnim(e.target.value)}>
                  <option value="">First clip</option>
                  {doc.animations.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>width</span>
                <input type="number" min={64} max={2048} step={16} value={htmlW} onChange={(e) => setHtmlW(+e.target.value || 64)} />
              </label>
              <label className="field">
                <span>height</span>
                <input type="number" min={64} max={2048} step={16} value={htmlH} onChange={(e) => setHtmlH(+e.target.value || 64)} />
              </label>
              <label className="onion-toggle">
                <input type="checkbox" checked={htmlControls} onChange={(e) => setHtmlControls(e.target.checked)} />
                Show player controls (clips, play/pause, speed)
              </label>
              <label className="onion-toggle">
                <input type="checkbox" checked={htmlAutoplay} onChange={(e) => setHtmlAutoplay(e.target.checked)} />
                Autoplay on open
              </label>
              <label className="onion-toggle">
                <input type="checkbox" checked={htmlLoop} onChange={(e) => setHtmlLoop(e.target.checked)} />
                Loop
              </label>
              <label className="onion-toggle">
                <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
                Transparent background
              </label>
              {!transparent && (
                <label className="field">
                  <span>bg</span>
                  <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                </label>
              )}
            </>
          ) : format === 'spine' ? null : (
            <>
              <div className="hint">
                {anim ? `Exporting “${anim.name}” (${anim.duration}s).` : 'Create an animation first.'}
              </div>
              <label className="field">
                <span>fps</span>
                <input type="number" min={1} max={60} value={fps} onChange={(e) => setFps(+e.target.value || 1)} />
              </label>
              <label className="field">
                <span>size</span>
                <input type="number" min={32} max={1024} step={16} value={size} onChange={(e) => setSize(+e.target.value || 32)} />
              </label>
              {(format === 'gif' || format === 'webm') && (
                <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>Sticker:</span>
                  <button className="mini" onClick={() => { setSize(512); setFps(30) }} title="512×512 @ 30fps. Telegram video stickers: WebM, ≤3s, ≤256KB. Discord: GIF/APNG. (Telegram accepts WebM directly — no .tgs/Lottie needed.)">
                    🟦 512² · 30fps
                  </button>
                  {anim && anim.duration > 3 && <span style={{ color: 'var(--danger)' }}>clip is {anim.duration}s — stickers must be ≤3s</span>}
                </div>
              )}
              <label className="onion-toggle">
                <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
                Transparent background
              </label>
              {!transparent && (
                <label className="field">
                  <span>bg</span>
                  <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                </label>
              )}
              {format === 'webm' && transparent && (
                <div className="hint">WebM can't be transparent — a background color will be used.</div>
              )}
            </>
          )}

          {format === 'spine' && (
            <>
              <label className="field" title="Spine format / target runtime. 4.2 loads in @esotericsoftware/spine-pixi-v8 (Pixi v8); 3.8 loads in pixi-spine 3.x (Pixi v6/v7).">
                <span>format</span>
                <select value={spineVersion} onChange={(e) => setSpineVersion(e.target.value as '3.8' | '4.2')}>
                  <option value="4.2">Spine 4.2 — pixi-spine-v8 (latest)</option>
                  <option value="3.8">Spine 3.8 — pixi-spine 3.x</option>
                </select>
              </label>
              <label className="field" title="Each clip is baked to keyframes at this frame rate (smoother = more keys)">
                <span>bake fps</span>
                <input type="number" min={1} max={60} value={fps} onChange={(e) => setFps(+e.target.value || 1)} />
              </label>
              <label className="field" title="Supersample the texture for high-DPI screens. The skeleton stays the same size; only the .png/.atlas grow. Doesn't add detail beyond your source art's resolution.">
                <span>resolution</span>
                <select value={atlasScale} onChange={(e) => setAtlasScale(+e.target.value)}>
                  <option value={1}>1× (standard)</option>
                  <option value={2}>2× (retina)</option>
                  <option value={3}>3×</option>
                </select>
              </label>
              {spineVersion === '4.2' && doc.bones.some((b) => b.spring) && (
                <label className="onion-toggle" title="Export spring bones as live Spine 4.2 physics constraints instead of baking their sway into keyframes. Spine re-simulates them at runtime — approximate (won't exactly match the editor preview), so it's off by default. The baked export matches exactly.">
                  <input type="checkbox" checked={physicsExport} onChange={(e) => setPhysicsExport(e.target.checked)} />
                  Springs → live physics (experimental)
                </label>
              )}
              {spineVersion === '4.2' && (
                <label className="onion-toggle" title="Export the compact BINARY skeleton (.skel) instead of .json — smaller files and faster to load at runtime. Loads the same way in spine-pixi-v8. (test.html still previews it.)">
                  <input type="checkbox" checked={binaryExport} onChange={(e) => setBinaryExport(e.target.checked)} />
                  Binary skeleton (.skel — smaller/faster)
                </label>
              )}
            </>
          )}

          <div className="export-actions">
            <button onClick={close}>Close</button>
            <button
              className="accent on"
              disabled={busy || (format !== 'atlas' && format !== 'html' && format !== 'psd' && format !== 'spine' && !anim)}
              onClick={run}
            >
              {busy ? 'Working…' : 'Export'}
            </button>
          </div>
          {status && <div className="export-status" role="status">{status}</div>}
          <SharePreview doc={doc} />
        </div>
      </div>
    </div>
  )
}
