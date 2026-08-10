import { useRef, useState } from 'react'
import { useStore } from '../store'
import { parseDoc } from '../io'
import { SYMBOL_KINDS, SYMBOL_SIZES, MIN_SYMBOL_SIZE, MAX_SYMBOL_SIZE } from '../symbol'

const SYMBOL_ICON: Record<string, string> = { gem: '💎', coin: '🪙', seven: '7️⃣', bell: '🔔', cherry: '🍒' }

/**
 * The start screen: shown on a fresh launch (no saved project) and re-openable from the brand. Pick
 * an example, a starter template, or a slot symbol — or jump to saved projects.
 */
export function WelcomeModal() {
  const open = useStore((s) => s.welcomeOpen)
  // subscribe to doc so "Skip" can tell whether anything is loaded yet
  const doc = useStore((s) => s.doc)
  const [custom, setCustom] = useState('')
  const docInput = useRef<HTMLInputElement>(null)
  const spineInput = useRef<HTMLInputElement>(null)
  if (!open) return null

  const s = useStore.getState()
  const pick = (fn: () => void) => { fn(); s.setWelcomeOpen(false) }

  const openFile = async (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    try { s.loadDoc(parseDoc(await f.text())); s.setWelcomeOpen(false) }
    catch (err) { alert('Could not open file: ' + (err as Error).message) }
  }
  const importSpine = async (files: FileList | null) => {
    if (!files?.length) return
    try {
      const { importSpineFiles } = await import('../importSpine')
      const { doc: imported, warnings } = await importSpineFiles(Array.from(files))
      s.loadDoc(imported)
      s.setWelcomeOpen(false)
      if (warnings.length) alert(`Imported “${imported.name}”.\n\nNote (v1 limits):\n• ` + warnings.slice(0, 8).join('\n• '))
    } catch (err) { alert('Could not import that Spine export: ' + (err as Error).message) }
  }
  const customSize = Math.round(Number(custom))
  const customOk = Number.isFinite(customSize) && customSize >= MIN_SYMBOL_SIZE && customSize <= MAX_SYMBOL_SIZE
  const makeCustom = () => { if (customOk) pick(() => s.loadBlankSymbol(customSize)) }
  const isEmpty = (doc.bones?.length ?? 0) <= 1 && !(doc.animations?.length)
  const dismiss = () => { if (isEmpty) s.loadExample(); s.setWelcomeOpen(false) }

  return (
    <div className="modal-overlay welcome-overlay" onPointerDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div className="welcome">
        <div className="welcome-head">
          <div className="welcome-brand"><img className="wb-logo" src="/logo.png" alt="" /> <span className="wb-white">Keyframe</span><span className="wb-gold">.</span><span className="wb-white">it</span></div>
          <div className="welcome-tag">2D skeletal animation for game-ready sprites</div>
        </div>

        <div className="welcome-cols">
          <section>
            <h3>Create</h3>
            <div className="wel-card wel-symbol">
              <div className="wel-card-top"><span>🆕</span><div><b>New Slot Symbol</b><i>Blank cell to drop your art into — bigger authors crisper:</i></div></div>
              <div className="wel-sizes">
                {SYMBOL_SIZES.map((sz) => (
                  <button key={sz} onClick={() => pick(() => s.loadBlankSymbol(sz))} title={`Blank ${sz}×${sz} symbol`}>{sz}²</button>
                ))}
              </div>
              <div className="wel-custom">
                <input
                  type="number" min={MIN_SYMBOL_SIZE} max={MAX_SYMBOL_SIZE} placeholder="custom px"
                  value={custom} onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') makeCustom() }}
                />
                <span className="wel-custom-x">²</span>
                <button disabled={!customOk} onClick={makeCustom} title={`Blank ${customOk ? customSize : '?'}×${customOk ? customSize : '?'} symbol`}>Create</button>
              </div>
            </div>
            <button className="wel-card" onClick={() => pick(() => { if (!isEmpty) s.newDoc() })}>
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
            <button className="wel-card" onClick={() => docInput.current?.click()}>
              <span>📂</span><div><b>Open a file…</b><i>Load a <code>.json</code> project</i></div>
            </button>
            <button className="wel-card" onClick={() => spineInput.current?.click()}>
              <span>🦴</span><div><b>Import Spine…</b><i>A Spine export — .json + .atlas + .png</i></div>
            </button>
            <div className="welcome-hint">Your work autosaves to this browser.</div>
          </section>
        </div>

        {/* Real anchors, visibly rendered: these are the homepage's crawlable internal links to the
            guide pages (the static intro is hidden once the app mounts), and they double as a way in
            for anyone who landed on the editor looking for docs. */}
        <div className="welcome-guides">
          Guides:{' '}
          <a href="/spine-alternative">free Spine alternative</a>
          {' · '}
          <a href="/pixi-spine">animating for pixi-spine</a>
          {' · '}
          <a href="/slot-symbol-animation">slot symbol animation</a>
        </div>

        <button className="welcome-skip" onClick={dismiss}>Skip →</button>

        <input ref={docInput} type="file" accept="application/json,.json" hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => openFile(e.target.files)} />
        <input ref={spineInput} type="file" accept=".json,.atlas,.txt,.png,.jpg,.jpeg,.webp" multiple hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => importSpine(e.target.files)} />
      </div>
    </div>
  )
}
