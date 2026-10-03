import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { linkOpenedFile, parseDoc, pickDocumentFile } from '../io'
import { SYMBOL_KINDS, SYMBOL_SIZES, MIN_SYMBOL_SIZE, MAX_SYMBOL_SIZE } from '../symbol'

const SYMBOL_ICON: Record<string, string> = { gem: '💎', coin: '🪙', seven: '7️⃣', bell: '🔔', cherry: '🍒' }

/**
 * The start screen: shown on a fresh launch (no saved project) and re-openable from the brand. Pick
 * an example, a starter template, or a slot symbol — or jump to saved projects.
 */
export function WelcomeModal() {
  const open = useStore((s) => s.welcomeOpen)
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const dialog = useRef<HTMLDivElement>(null)
  const docInput = useRef<HTMLInputElement>(null)
  const spineInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setError('')
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [open])
  useEffect(() => {
    if (open && busy) dialog.current?.focus()
  }, [open, busy])
  if (!open) return null

  const s = useStore.getState()
  const dismiss = () => { if (!pending.current) s.setWelcomeOpen(false) }
  const pick = async (fn: () => void | boolean | Promise<void | boolean>) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (await fn() === false) setError('The example could not be opened. Please try again or choose another project.')
      else s.setWelcomeOpen(false)
    } catch (err) {
      setError('Could not open project: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const openFile = async (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    await pick(async () => { s.loadDoc(parseDoc(await f.text())) })
  }
  // native picker where there is one, so Ctrl+S later saves back into the same file
  const openNative = async () => {
    if (pending.current) return
    let r: Awaited<ReturnType<typeof pickDocumentFile>>
    try { r = await pickDocumentFile() } catch (err) { setError('Could not open project: ' + (err instanceof Error ? err.message : String(err))); return }
    if (r === 'cancelled') return
    if (!r) { docInput.current?.click(); return }
    const { doc, handle } = r
    await pick(async () => { s.loadDoc(doc); await linkOpenedFile(useStore.getState().projectId, handle) })
  }
  const importSpine = async (files: FileList | null) => {
    if (!files?.length) return
    await pick(async () => {
      const { importSpineFiles } = await import('../importSpine')
      const { doc: imported, warnings } = await importSpineFiles(Array.from(files))
      s.loadDoc(imported)
      if (warnings.length) alert(`Imported “${imported.name}”.\n\nNote (v1 limits):\n• ` + warnings.slice(0, 8).join('\n• '))
    })
  }
  const customSize = Math.round(Number(custom))
  const customOk = Number.isFinite(customSize) && customSize >= MIN_SYMBOL_SIZE && customSize <= MAX_SYMBOL_SIZE
  const makeCustom = () => { if (customOk) pick(() => s.loadBlankSymbol(customSize)) }

  return (
    <div className="modal-overlay welcome-overlay" onPointerDown={(e) => e.target === e.currentTarget && dismiss()} onKeyDown={(e) => {
      // Keep editor shortcuts and keyboard focus inside the start screen.
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); dismiss() }
      if (e.key !== 'Tab') return
      const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden]), a[href]') ?? []).filter((el) => el.getClientRects().length && !el.matches(':disabled'))
      const first = items[0], last = items[items.length - 1]
      if (!first) { e.preventDefault(); dialog.current?.focus(); return }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }}>
      <div ref={dialog} className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-description" tabIndex={-1}>
        <div className="welcome-head">
          <h1 id="welcome-title" className="welcome-brand"><img className="wb-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" /> <span className="wb-white">Keyframe</span><span className="wb-gold">.</span><span className="wb-white">it</span></h1>
          <div id="welcome-description" className="welcome-tag">Rig your artwork. Animate it. Export game-ready sprites.</div>
          <p className="welcome-intro">New here? Open an example to see a rig in motion, then make it your own.</p>
        </div>

        <fieldset className="welcome-actions" disabled={busy} aria-busy={busy}>
        <div className="welcome-cols">
          <section>
            <h3>Create</h3>
            <button className="wel-card wel-guided" onClick={() => pick(() => { s.newDoc(); s.setProjectName('My first animation'); s.setQuickStartOpen(true) })}>
              <span>✦</span><div><b>Start with a guide</b><i>Artwork → rig → animation → export</i></div>
            </button>
            <div className="wel-card wel-symbol">
              <div className="wel-card-top"><span>🆕</span><div><b>New Slot Symbol</b><i>Choose a square canvas size, then add your artwork.</i></div></div>
              <div className="wel-sizes">
                {SYMBOL_SIZES.map((sz) => (
                  <button key={sz} onClick={() => pick(() => s.loadBlankSymbol(sz))} title={`Blank ${sz}×${sz} symbol`}>{sz}²</button>
                ))}
              </div>
              <div className="wel-custom">
                <input
                  type="number" min={MIN_SYMBOL_SIZE} max={MAX_SYMBOL_SIZE} placeholder="custom px"
                  aria-label="Custom symbol size in pixels" aria-describedby="welcome-size-hint"
                  value={custom} onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') makeCustom() }}
                />
                <span className="wel-custom-x">²</span>
                <button disabled={!customOk} onClick={makeCustom} title={`Blank ${customOk ? customSize : '?'}×${customOk ? customSize : '?'} symbol`}>Create</button>
              </div>
              <div id="welcome-size-hint" className="welcome-hint">Custom size: {MIN_SYMBOL_SIZE}–{MAX_SYMBOL_SIZE} px.</div>
            </div>
            <button className="wel-card" onClick={() => pick(() => s.newDoc())}>
              <span>◆</span><div><b>Empty Project</b><i>Start from scratch (just a root bone)</i></div>
            </button>
          </section>

          <section>
            <h3>Examples</h3>
            <button className="wel-card" onClick={() => pick(() => s.loadNoirExample())}>
              <span>🕶️</span><div><b>Noir Character</b><i>Production rig: weighted meshes, springs & smoke clips</i></div>
            </button>
            <button className="wel-card" onClick={() => pick(() => s.loadExample())}>
              <span>🐱</span><div><b>Character Example</b><i>Rigged character with clips to explore</i></div>
            </button>
            <button className="wel-card" onClick={() => pick(() => s.loadMonkeyExample())}>
              <span>🐵</span><div><b>Monkey Character</b><i>Hand-rigged skeleton with a breathing idle + blink</i></div>
            </button>
            <button className="wel-card" onClick={() => pick(() => s.loadMeshSwapExample())}>
              <span>🫧</span><div><b>Mesh Swap Demo</b><i>One slot morphs through 3 deformable meshes (frame-by-frame)</i></div>
            </button>
            <div className="wel-sublabel">Slot symbols</div>
            <div className="wel-symbol-row">
              {SYMBOL_KINDS.map(({ kind, label }) => (
                <button key={kind} className="wel-sym" title={`New ${label} symbol`} aria-label={label} onClick={() => pick(() => s.loadSlotSymbol(kind))}>
                  <span>{SYMBOL_ICON[kind] ?? '💎'}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <h3>Open</h3>
            <button className="wel-card" onClick={() => { s.setWelcomeOpen(false); s.setProjectsOpen(true) }}>
              <span>📁</span><div><b>My Projects</b><i>Recent &amp; saved projects</i></div>
            </button>
            <button className="wel-card" onClick={() => void openNative()}>
              <span>📂</span><div><b>Open a file…</b><i>Load a <code>.json</code> project</i></div>
            </button>
            <button className="wel-card" onClick={() => spineInput.current?.click()}>
              <span>🦴</span><div><b>Import Spine…</b><i>Select the .json export, plus .atlas and textures</i></div>
            </button>
            <div className="welcome-hint">Your work autosaves to this browser. Press Ctrl+S to keep a copy on your computer too.</div>
          </section>
        </div>
        </fieldset>
        {busy && <p className="welcome-status" role="status">Opening project… Large examples may take a moment.</p>}
        {error && <p className="welcome-error" role="alert">{error}</p>}

        {/* Real anchors, visibly rendered: these are the homepage's crawlable internal links to the
            guide pages (the static intro is hidden once the app mounts), and they double as a way in
            for anyone who landed on the editor looking for docs. */}
        <div className="welcome-guides">
          <a href="/" className="welcome-home">← Keyframe.it Studio home</a>{' · '}
          Guides:{' '}
          <a href="/spine-alternative">free Spine alternative</a>
          {' · '}
          <a href="/pixi-spine">animating for pixi-spine</a>
          {' · '}
          <a href="/slot-symbol-animation">slot symbol animation</a>
        </div>

        <button className="welcome-skip" onClick={dismiss} disabled={busy}>Enter editor →</button>

        <input ref={docInput} type="file" accept="application/json,.json" hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => openFile(e.target.files)} />
        <input ref={spineInput} type="file" accept=".json,.skel,.atlas,.txt,.png,.jpg,.jpeg,.webp" multiple hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => importSpine(e.target.files)} />
      </div>
    </div>
  )
}
