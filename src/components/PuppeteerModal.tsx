import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from './useDialogFocus'
import { useStore } from '../store'
import { clipLoops } from '../puppeteerBridge'
import { trackEvent } from '../metrics'
import { openPendingTab, putHandoff } from '../handoff'

const SIZES = [128, 192, 256, 384, 512, 768, 1024]
const RATES = [8, 10, 12, 15, 24]
export const PUPPETEER_IMPORT_URL = '/sprite-puppeteer#from-keyframe'
export const PIXELFORGE_IMPORT_URL = '/pixelforge#from-studio'

/** Keyframe.it → Sprite Puppeteer or PixelForge: render the clips as sprite sheets and open them
 * there: in Sprite Puppeteer as a character, ready to play-test in the arena and export for game
 * engines; in PixelForge to turn into pixel art on one palette (and on to Sprite Puppeteer). */
export function PuppeteerModal() {
  const open = useStore((s) => s.puppeteerOpen)
  const target = useStore((s) => s.puppeteerTarget)
  const forge = target === 'pixelforge'
  const toolName = forge ? 'PixelForge' : 'Sprite Puppeteer'
  const url = forge ? PIXELFORGE_IMPORT_URL : PUPPETEER_IMPORT_URL
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog, open)
  const doc = useStore((s) => s.doc)
  const projectName = useStore((s) => s.projectName)
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [loops, setLoops] = useState<Record<string, boolean>>({})
  const [size, setSize] = useState(256)
  const [fps, setFps] = useState(12)
  const [facing, setFacing] = useState<1 | -1>(1)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [transferUrl, setTransferUrl] = useState('')

  useEffect(() => {
    if (!open) return
    setPicked(Object.fromEntries(doc.animations.map((a) => [a.id, true])))
    setLoops(Object.fromEntries(doc.animations.map((a) => [a.id, clipLoops(a)])))
    setError(''); setBusy(''); setReady(false); setTransferUrl('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  if (!open) return null
  const close = () => { if (!busy) useStore.getState().setPuppeteerOpen(false) }
  const chosen = doc.animations.filter((a) => picked[a.id])
  const frames = chosen.reduce((n, a) => n + Math.max(1, Math.round(a.duration * fps)) + (loops[a.id] ? 0 : 1), 0)

  const send = async () => {
    if (!chosen.length || busy) return
    setError(''); setReady(false)
    // open the tab inside the click (a tab opened after the render would be blocked as a pop-up)
    const tab = openPendingTab(`Rendering your character for ${toolName}…`)
    setBusy('Rendering…')
    try {
      const { buildPuppeteerSheets } = await import('../puppeteerBridge')
      const s = useStore.getState()
      const r = await buildPuppeteerSheets(s.doc, chosen.map((a) => ({ anim: a, loop: !!loops[a.id] })), {
        size, fps, facing, skinId: s.activeSkinId, name: projectName || s.doc.name || 'character',
        onProgress: (d, t) => setBusy(`Rendering frame ${d} of ${t}…`),
      })
      setBusy('Handing over…')
      const transfer = await putHandoff({ kind: forge ? 'pixelforge' : 'sheets', from: 'keyframe', name: projectName || 'character', files: r.files, createdAt: Date.now() })
      setTransferUrl(transfer.targetHref)
      trackEvent(forge ? 'pixelforge_send' : 'sprite_puppeteer_send', { clips: chosen.length, frames: r.frames, size })
      if (tab && !tab.closed) {
        tab.location.replace(transfer.targetHref)
        useStore.getState().setPuppeteerOpen(false)
        useStore.getState().pushToast(`Sent ${chosen.length} clip${chosen.length > 1 ? 's' : ''} to ${toolName} (new tab).`, 'info')
      } else {
        setReady(true) // pop-up blocked: a real link the user clicks works
      }
    } catch (e) {
      tab?.close()
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} className="modal puppeteer-modal" role="dialog" aria-labelledby="pp-title" aria-modal="true" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close() }}>
        <div className="modal-head">
          <span id="pp-title">{forge ? '🔨 Send to PixelForge' : '🕹 Send to Sprite Puppeteer'}</span>
          <button className="ob-x" aria-label="Close" onClick={close} disabled={!!busy}>✕</button>
        </div>
        <div className="presets-body">
          <div className="seg" role="group" aria-label="Open in">
            <span>Open in</span>
            <button className={!forge ? 'on' : ''} aria-pressed={!forge} onClick={() => useStore.getState().setPuppeteerOpen(true, 'puppeteer')} disabled={!!busy}>🕹 Sprite Puppeteer</button>
            <button className={forge ? 'on' : ''} aria-pressed={forge} onClick={() => useStore.getState().setPuppeteerOpen(true, 'pixelforge')} disabled={!!busy}>🔨 PixelForge</button>
          </div>
          <p className="hint">
            {forge
              ? 'Your clips become sprite sheets and open in PixelForge, which turns them into pixel art: every frame on one palette, steady from frame to frame, with outlines and dithering if you like. From there they go on to Sprite Puppeteer or out as PNG, GIF and sheets. Your project here doesn\'t change.'
              : 'Your clips become sprite sheets and open in Sprite Puppeteer as a character. There you can play-test it in the arena (walk, run and attack moves get keys) and export for Godot, Unity or GameMaker. Your project here doesn\'t change.'}
          </p>
          <div className="pp-clips" role="group" aria-label="Clips to send">
            {doc.animations.map((a) => (
              <div key={a.id} className="pp-clip">
                <label>
                  <input type="checkbox" checked={!!picked[a.id]} onChange={(e) => setPicked({ ...picked, [a.id]: e.target.checked })} />
                  <b>{a.name}</b> <i>{a.duration.toFixed(2)} s</i>
                </label>
                <label className="pp-loop" title="Loops play over and over (idle, walk); one-shots end on their last pose (attack, jump)">
                  <input type="checkbox" checked={!!loops[a.id]} onChange={(e) => setLoops({ ...loops, [a.id]: e.target.checked })} /> loops
                </label>
              </div>
            ))}
          </div>
          <div className="presets-options">
            <label className="field inline" title="The character's longest side, in pixels. The other side follows its shape (a tall character at 256 comes out about 136×256). Bigger frames look sharper but take longer to render and use more memory."><span>Frame size</span>
              <select value={size} onChange={(e) => setSize(+e.target.value)}>{SIZES.map((v) => <option key={v} value={v}>{v} px{v >= 768 ? ' (large)' : ''}</option>)}</select>
            </label>
            <label className="field inline"><span>Frame rate</span>
              <select value={fps} onChange={(e) => setFps(+e.target.value)}>{RATES.map((v) => <option key={v} value={v}>{v} fps</option>)}</select>
            </label>
            <div className="seg" role="group" aria-label="Character faces">
              <span>Faces</span>
              <button className={facing === 1 ? 'on' : ''} aria-pressed={facing === 1} onClick={() => setFacing(1)}>Right →</button>
              <button className={facing === -1 ? 'on' : ''} aria-pressed={facing === -1} onClick={() => setFacing(-1)}>← Left</button>
            </div>
          </div>
          <p className="hint">{chosen.length} clip{chosen.length === 1 ? '' : 's'} · {frames} frames, {size} px on the longest side.{forge ? ' PixelForge shrinks them to pixel-art size: 256 px is plenty.' : ' Sprite Puppeteer mirrors the character to face the other way.'}{size * size * frames * 4 > 400e6 ? ' That is a lot of pixels: fewer clips or a smaller size will be quicker.' : ''}</p>
          {error && <p className="welcome-error" role="alert">{error}</p>}
          {busy && <p className="hint" role="status">{busy}</p>}
          {ready && (
            <p className="hint" role="status">
              Ready. Your browser blocked the new tab, so open it here:{' '}
              <a className="pp-open" href={transferUrl || url} target="_blank" rel="opener" onClick={() => useStore.getState().setPuppeteerOpen(false)}>Open in {toolName} ↗</a>
            </p>
          )}
          <div className="export-actions">
            <button onClick={close} disabled={!!busy}>Cancel</button>
            <button className="accent on" disabled={!chosen.length || !!busy} onClick={() => void send()}>
              {busy ? 'Working…' : forge ? '🔨 Send to PixelForge ↗' : '🕹 Send to Sprite Puppeteer ↗'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
