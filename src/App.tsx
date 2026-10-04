import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from './store'
import {
  type Zone, type Dock, flatDock, normalizeDock,
  pull, moveToZoneEnd, joinGroup, splitGroup, activateInGroup, closeOthersInGroup,
} from './dock'
import { Toolbar, FileChip } from './components/Toolbar'
import { Hierarchy } from './components/Hierarchy'
import { Outliner } from './components/Outliner'
import { Inspector } from './components/Inspector'
import { Viewport } from './components/Viewport'
import { Timeline } from './components/Timeline'
import { GraphEditor } from './components/GraphEditor'
import { ExportModal } from './components/ExportModal'
import { FxPanel } from './components/FxModal'
import { WelcomeModal } from './components/WelcomeModal'
import { ProjectsModal } from './components/ProjectsModal'
import { AiModal } from './components/AiModal'
import { UseWithAiModal } from './components/UseWithAiModal'
import { AiRigModal } from './components/AiRigModal'
import { SaveModal } from './components/SaveModal'
import { MotionPresetsModal } from './components/MotionPresetsModal'
import { PuppeteerModal } from './components/PuppeteerModal'
import { PoserPanel } from './components/PoserModal'
import { TransitionsPanel } from './components/TransitionsPanel'
import { ProjectTabs } from './components/ProjectTabs'
import { ImagesModal } from './components/ImagesModal'
import { SlidersPanel } from './components/SlidersModal'
import { TransformPanel } from './components/TransformConstraintsModal'
import { MetricsPanel } from './components/MetricsPanel'
import { Toasts } from './components/Toasts'
import { QuickStartGuide } from './components/QuickStartGuide'
import { DeferredTools } from './components/DeferredTools'

const clampW = (w: number) => Math.max(160, Math.min(760, w))
const clampH = (h: number) => Math.max(120, Math.min(window.innerHeight - 180, h))
const loadW = (key: string, def: number) => clampW(Number(localStorage.getItem(key)) || def)

// ---- small dockable panel wrappers ----
function GraphPanel() {
  const anim = useStore((s) => s.doc.animations.find((a) => a.id === s.activeAnimationId) ?? null)
  return <div className="panel graph-panel">{anim ? <GraphEditor anim={anim} /> : <div className="hint" style={{ padding: 14 }}>No animation — create or select one in the Timeline.</div>}</div>
}
function AssetsPanel() {
  const images = useStore((s) => s.doc.images)
  const setImagesOpen = useStore((s) => s.setImagesOpen)
  return (
    <div className="panel assets-panel">
      <div className="panel-head"><span>🖼 Assets ({images.length})</span><button className="mini" onClick={() => setImagesOpen(true)}>Manage…</button></div>
      <div className="assets-grid">
        {images.map((img) => (
          <div key={img.id} className="asset-thumb" title={img.psdSource ? `${img.name}\nfrom ${img.psdSource}` : img.name}>
            <img src={img.src} alt={img.name} />
            {img.psdSource && <span className="asset-psd" title={`from ${img.psdSource}`}>🗂</span>}
            <span>{img.name}</span>
          </div>
        ))}
        {!images.length && <div className="hint" style={{ padding: 10 }}>No images yet.</div>}
      </div>
    </div>
  )
}
// ---- dockable panel registry + layout (model lives in ./dock) ----
const PANELS: Record<string, { title: string; render: () => ReactNode }> = {
  hierarchy: { title: '🌳 Hierarchy', render: () => <Hierarchy /> },
  outliner: { title: '🗂 Outliner', render: () => <Outliner /> },
  inspector: { title: '✦ Inspector', render: () => <Inspector /> },
  assets: { title: '🖼 Assets', render: () => <AssetsPanel /> },
  sliders: { title: '🎚 Sliders', render: () => <SlidersPanel /> },
  transforms: { title: '🔗 Transform', render: () => <TransformPanel /> },
  timeline: { title: '🎬 Timeline / Dope Sheet', render: () => <Timeline /> },
  graph: { title: '◠ Graph', render: () => <GraphPanel /> },
  fx: { title: '✨ Win FX', render: () => <FxPanel /> },
  poser: { title: '🤸 Poser', render: () => <PoserPanel /> },
  transitions: { title: '🔀 Transitions', render: () => <TransitionsPanel /> },
  metrics: { title: '📊 Metrics', render: () => <MetricsPanel /> },
}
const ALL_PANELS = Object.keys(PANELS)
// where a closed panel re-opens when toggled back on from the Panels menu
const DEFAULT_ZONE: Record<string, Zone> = { hierarchy: 'left', outliner: 'left', assets: 'left', inspector: 'right', sliders: 'right', transforms: 'right', fx: 'right', poser: 'right', transitions: 'right', metrics: 'right', timeline: 'bottom', graph: 'bottom' }
const DEFAULT_DOCK: Dock = {
  left: [{ gid: 'd-left', ids: ['hierarchy', 'outliner', 'assets'], active: 'hierarchy' }],
  right: [{ gid: 'd-right', ids: ['inspector', 'fx', 'transitions', 'sliders', 'transforms'], active: 'inspector' }],
  bottom: [{ gid: 'd-bottom', ids: ['timeline', 'graph'], active: 'timeline' }],
  known: ALL_PANELS,
}
const loadDock = (): Dock => { try { return normalizeDock(JSON.parse(localStorage.getItem('spine-studio:dock') || 'null'), ALL_PANELS, DEFAULT_ZONE, DEFAULT_DOCK) } catch { return DEFAULT_DOCK } }

function Resizer({ onDrag, vertical }: { onDrag: (d: number) => void; vertical?: boolean }) {
  const start = useRef(0)
  const down = (e: React.PointerEvent) => { start.current = vertical ? e.clientY : e.clientX; (e.target as HTMLElement).setPointerCapture(e.pointerId); e.preventDefault() }
  const move = (e: React.PointerEvent) => { if (!(e.buttons & 1)) return; const p = vertical ? e.clientY : e.clientX; onDrag(p - start.current); start.current = p }
  return <div className={vertical ? 'panel-resizer vert' : 'panel-resizer'} onPointerDown={down} onPointerMove={move} title="Drag or use arrow keys to resize" role="separator" aria-label={vertical ? 'Resize timeline' : 'Resize side panel'} aria-orientation={vertical ? 'horizontal' : 'vertical'} tabIndex={0} onKeyDown={e => { const delta = e.key === (vertical ? 'ArrowDown' : 'ArrowRight') ? 16 : e.key === (vertical ? 'ArrowUp' : 'ArrowLeft') ? -16 : 0; if(delta){e.preventDefault();e.stopPropagation();onDrag(delta)} }} />
}

/** Live count badge on a tab — currently just the Problems panel's problem tally. */

function DockZone({ zone, dock, style, maximized, onMoveZone, onActivate, onClose, onToggleMax, onCtx, onReorder, onSplit, onJoinBody }: {
  zone: Zone; dock: Dock; style: React.CSSProperties; maximized: boolean
  onMoveZone: (id: string, to: Zone) => void
  onActivate: (z: Zone, gid: string, id: string) => void
  onClose: (id: string) => void
  onToggleMax: (z: Zone) => void
  onCtx: (z: Zone, gid: string, id: string, x: number, y: number) => void
  onReorder: (z: Zone, gid: string, draggedId: string, targetId: string, before: boolean) => void
  onSplit: (z: Zone, gid: string, where: 'above' | 'below', id: string) => void
  onJoinBody: (z: Zone, gid: string, id: string) => void
}) {
  const groups = dock[zone]
  const [dropOn, setDropOn] = useState<{ gid: string; id: string; before: boolean } | null>(null)
  const [bodyHint, setBodyHint] = useState<{ gid: string; region: 'above' | 'below' | 'mid' } | null>(null)
  const leadingHalf = (e: React.DragEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); return e.clientX < r.left + r.width / 2 }
  // drop in the top/bottom ~28% of a panel body → split a new group above/below; middle → join as a tab
  const regionOf = (e: React.DragEvent): 'above' | 'below' | 'mid' => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const f = (e.clientY - r.top) / r.height; return f < 0.28 ? 'above' : f > 0.72 ? 'below' : 'mid' }
  if (!groups.length) return <div className={'dock-zone empty ' + zone} style={style} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/panel'); if (id) onMoveZone(id, zone) }} title="Drop a panel tab here">＋</div>
  return (
    <div className={'dock-zone grouped ' + zone + (maximized ? ' maximized' : '')} style={style}>
      {groups.map((g) => {
        const ids = g.ids.filter((id) => PANELS[id]) // tolerate stray ids (e.g. a removed panel in a saved layout)
        if (!ids.length) return null
        const active = ids.includes(g.active) ? g.active : ids[0]
        return (
          <div className="dock-group" key={g.gid}>
            <div className="dock-tabs">
              {ids.map((id) => (
                <div key={id}
                  className={'dock-tab' + (id === active ? ' on' : '') + (dropOn?.gid === g.gid && dropOn.id === id ? (dropOn.before ? ' drop-before' : ' drop-after') : '')} draggable
                  onDragStart={(e) => { e.dataTransfer.setData('text/panel', id); e.dataTransfer.effectAllowed = 'move' }}
                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDropOn({ gid: g.gid, id, before: leadingHalf(e) }) }}
                  onDragLeave={() => setDropOn((d) => (d?.id === id ? null : d))}
                  onDragEnd={() => setDropOn(null)}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const dragged = e.dataTransfer.getData('text/panel'); if (dragged && dragged !== id) onReorder(zone, g.gid, dragged, id, leadingHalf(e)); setDropOn(null) }}

                  onContextMenu={(e) => { e.preventDefault(); onActivate(zone, g.gid, id); onCtx(zone, g.gid, id, e.clientX, e.clientY) }}
                  title={`${PANELS[id].title} — drag onto a tab to join · onto the top/bottom of a panel to split · double-click to maximize · right-click for options`}>
                  <button className="dock-tab-select" aria-pressed={id === active} aria-label={PANELS[id].title} onClick={() => onActivate(zone,g.gid,id)} onDoubleClick={() => onToggleMax(zone)} onKeyDown={e => {if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){e.preventDefault();e.stopPropagation();const next = ids[(ids.indexOf(id)+(e.key === 'ArrowRight'?1:ids.length-1))%ids.length];onActivate(zone,g.gid,next);const buttons = e.currentTarget.closest('.dock-tabs')?.querySelectorAll<HTMLButtonElement>('.dock-tab-select'); buttons?.[ids.indexOf(next)]?.focus()} if(e.key === 'F10' && e.shiftKey){e.preventDefault(); const r=e.currentTarget.getBoundingClientRect();onCtx(zone,g.gid,id,r.left,r.bottom)}}}>
                  <span className="dock-tab-icon">{PANELS[id].title.slice(0, PANELS[id].title.indexOf(' '))}</span>
                  {id === active && <span className="dock-tab-label">{PANELS[id].title.slice(PANELS[id].title.indexOf(' ') + 1)}</span>}
                  </button>
                  <button className="dock-x" aria-label={`Close ${PANELS[id].title} panel`} title="Close panel" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onClose(id) }}>×</button>
                </div>
              ))}
            </div>
            <div className="dock-body"
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setBodyHint({ gid: g.gid, region: regionOf(e) }) }}
              onDragLeave={() => setBodyHint((h) => (h?.gid === g.gid ? null : h))}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const dragged = e.dataTransfer.getData('text/panel'); const region = regionOf(e); if (dragged) { if (region === 'mid') onJoinBody(zone, g.gid, dragged); else onSplit(zone, g.gid, region, dragged) } setBodyHint(null) }}>
              {bodyHint?.gid === g.gid && bodyHint.region !== 'mid' && <div className={'dock-split-hint ' + bodyHint.region} />}
              {PANELS[active].render()}
            </div>
          </div>
        )
      })}
    </div>
  )
}

type Layout = { dock: Dock; hierW: number; inspW: number; bottomH: number }
const loadPresets = (): Record<string, Layout> => { try { return JSON.parse(localStorage.getItem('spine-studio:presets') || '{}') } catch { return {} } }

export default function App() {
  // The static landing content in index.html is the homepage's only crawlable copy, and it holds
  // the only internal links to the /spine-alternative, /pixi-spine and /slot-symbol-animation
  // guides. Googlebot indexes the RENDERED DOM, so remove() made the homepage look empty and
  // link-less to Google: Search Console reported 0 internal links, and the two guide pages sat at
  // "URL is unknown to Google" for a month despite being in the sitemap. Hide it in place instead —
  // the app still owns the viewport, but the markup and its links stay in the rendered DOM.
  // `inert` + aria-hidden keep it out of the tab order and the accessibility tree.
  // Mount effect (not rAF/timers): it fires on commit even in a backgrounded tab.
  useEffect(() => {
    const intro = document.getElementById('static-intro')
    if (!intro) return
    intro.style.display = 'none'
    intro.setAttribute('inert', '')
    intro.setAttribute('aria-hidden', 'true')
  }, [])

  const [hierW, setHierW] = useState(() => loadW('spine-studio:hierW', 240))
  const [inspW, setInspW] = useState(() => loadW('spine-studio:inspW', 250))
  const [bottomH, setBottomHRaw] = useState(() => clampH(Number(localStorage.getItem('spine-studio:bottomH')) || 240))
  const persistW = (setter: (n: number) => void, key: string, clamp: (n: number) => number) => (w: number) => { const v = clamp(w); setter(v); localStorage.setItem(key, String(v)) }
  const setHier = persistW(setHierW, 'spine-studio:hierW', clampW)
  const setInsp = persistW(setInspW, 'spine-studio:inspW', clampW)
  const setBottomH = persistW(setBottomHRaw, 'spine-studio:bottomH', clampH)

  const [compactPanel, setCompactPanel] = useState<'canvas' | Zone>('canvas')
  const [dock, setDock] = useState<Dock>(loadDock)
  const mode = useStore((s) => s.mode)
  const quickStartOpen = useStore((s) => s.quickStartOpen)
  // the timeline/graph are animation tools → hide the bottom zone in setup mode when it holds only
  // those (reclaiming viewport height for rigging). The Animate button creates the first clip itself,
  // so the timeline is never the only way in. A custom panel docked to the bottom keeps it visible.
  const bottomIds = dock.bottom.flatMap((g) => g.ids)
  const showBottom = dock.bottom.length > 0 && !(mode === 'setup' && bottomIds.every((id) => id === 'timeline' || id === 'graph'))
  useEffect(() => {if(compactPanel !== 'canvas' && (compactPanel === 'bottom' ? !showBottom : !dock[compactPanel].length)) setCompactPanel('canvas')},[compactPanel,dock,showBottom])
  const saveDock = (d: Dock) => { localStorage.setItem('spine-studio:dock', JSON.stringify(d)); return d }
  const moveToZone = (id: string, to: Zone) => { if (PANELS[id]) setDock((d) => saveDock(moveToZoneEnd(d, to, id))) }
  const activate = (zone: Zone, gid: string, id: string) => setDock((d) => saveDock(activateInGroup(d, zone, gid, id)))
  const closePanel = (id: string) => setDock((d) => saveDock(pull(d, id)))
  const placed = new Set(flatDock(dock))
  const togglePanel = (id: string) => (placed.has(id) ? closePanel(id) : moveToZone(id, DEFAULT_ZONE[id] ?? 'right'))
  const closeOthers = (zone: Zone, gid: string, keepId: string) => setDock((d) => saveDock(closeOthersInGroup(d, zone, gid, keepId)))
  // drop a tab onto another tab → join that group at the target position; onto a panel body edge → split
  const reorderPanel = (zone: Zone, gid: string, draggedId: string, targetId: string, before: boolean) => { if (PANELS[draggedId]) setDock((d) => saveDock(joinGroup(d, zone, gid, draggedId, targetId, before))) }
  const splitPanel = (zone: Zone, gid: string, where: 'above' | 'below', id: string) => { if (PANELS[id]) setDock((d) => saveDock(splitGroup(d, zone, gid, where, id))) }
  const joinBody = (zone: Zone, gid: string, id: string) => { if (PANELS[id]) setDock((d) => saveDock(joinGroup(d, zone, gid, id))) }

  // ---- maximize a zone (double-click a tab) — persisted across reloads ----
  const loadMax = (): { zone: Zone; pre: number } | null => { try { return JSON.parse(localStorage.getItem('spine-studio:maxZone') || 'null') } catch { return null } }
  const [maxZone, setMaxZone] = useState<Zone | null>(() => loadMax()?.zone ?? null)
  const preMax = useRef<number>(loadMax()?.pre ?? 0)
  const persistMax = (z: Zone | null) => { if (z) localStorage.setItem('spine-studio:maxZone', JSON.stringify({ zone: z, pre: preMax.current })); else localStorage.removeItem('spine-studio:maxZone'); setMaxZone(z) }
  const sizeOf = (z: Zone) => (z === 'left' ? hierW : z === 'right' ? inspW : bottomH)
  const setSizeOf = (z: Zone, v: number) => (z === 'left' ? setHier : z === 'right' ? setInsp : setBottomH)(v)
  const defSize = (z: Zone) => (z === 'bottom' ? 240 : 250)
  const bigSize = (z: Zone) => (z === 'bottom' ? Math.round(window.innerHeight * 0.7) : Math.round(Math.min(window.innerWidth * 0.55, 760)))
  const toggleMax = (zone: Zone) => {
    if (maxZone === zone) { setSizeOf(zone, preMax.current || defSize(zone)); persistMax(null) }
    else {
      if (maxZone) setSizeOf(maxZone, preMax.current || defSize(maxZone)) // restore a previously-maxed zone first
      preMax.current = sizeOf(zone)
      setSizeOf(zone, bigSize(zone))
      persistMax(zone)
    }
  }

  // ---- per-tab right-click menu ----
  const [ctx, setCtx] = useState<{ zone: Zone; gid: string; id: string; x: number; y: number } | null>(null)
  const openCtx = (zone: Zone, gid: string, id: string, x: number, y: number) => setCtx({ zone, gid, id, x, y })
  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCtx(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', onKey) }
  }, [ctx])

  // ---- layout presets ----
  const [presets, setPresets] = useState<Record<string, Layout>>(loadPresets)
  const [presetSel, setPresetSel] = useState('')
  const savePresets = (p: Record<string, Layout>) => { localStorage.setItem('spine-studio:presets', JSON.stringify(p)); setPresets(p) }
  const applyLayout = (l: Layout) => { setDock(saveDock(normalizeDock(l.dock, ALL_PANELS, DEFAULT_ZONE, DEFAULT_DOCK))); setHier(l.hierW); setInsp(l.inspW); setBottomH(l.bottomH); persistMax(null) }
  const resetLayout = () => { applyLayout({ dock: DEFAULT_DOCK, hierW: 240, inspW: 250, bottomH: 240 }); setPresetSel('') }
  const onPreset = (name: string) => {
    setPresetSel(name)
    if (name === '__default__') applyLayout({ dock: DEFAULT_DOCK, hierW: 240, inspW: 250, bottomH: 240 })
    else if (presets[name]) applyLayout(presets[name])
  }
  const saveCurrentPreset = () => {
    const name = window.prompt('Save current layout as:')?.trim()
    if (name) { savePresets({ ...presets, [name]: { dock, hierW, inspW, bottomH } }); setPresetSel(name) }
  }
  const deletePreset = () => {
    if (presetSel && presets[presetSel]) { const { [presetSel]: _drop, ...rest } = presets; void _drop; savePresets(rest); setPresetSel('') }
  }

  return (
    <div className="app" data-compact-panel={compactPanel}>
      <Toolbar />
      <div className="layout-presets">
        <details className="panels-menu">
          <summary title="Show or hide panels">▦ Panels</summary>
          <div className="panels-menu-list">
            {Object.keys(PANELS).map((id) => (
              <label key={id} className="panels-menu-item">
                <input type="checkbox" checked={placed.has(id)} onChange={() => togglePanel(id)} />
                {PANELS[id].title}
              </label>
            ))}
          </div>
        </details>
        <ProjectTabs />
        <FileChip />
        <button className="mini" aria-expanded={quickStartOpen} aria-controls="quick-start-guide" onClick={() => useStore.getState().setQuickStartOpen(!quickStartOpen)}>Quick start</button>
        <select className="layout-select" value={presetSel} onChange={(e) => onPreset(e.target.value)} title="Switch workspace layout (panel arrangement — not your project)">
          <option value="">Layout…</option>
          <option value="__default__">Default</option>
          {Object.keys(presets).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button className="mini layout-save" onClick={saveCurrentPreset} title="Save the current PANEL LAYOUT as a workspace preset. This does NOT save your project — projects autosave, and files export from the 💾 menu.">＋ save layout</button>
        {presetSel && presets[presetSel] && <button className="mini danger layout-save" onClick={deletePreset} title="Delete this layout preset">✕</button>}
      </div>
      <nav className="compact-panels" aria-label="Editor panels">
        {(['canvas','left','right','bottom'] as const).filter(zone => zone === 'canvas' || (zone === 'bottom' ? showBottom : dock[zone].length > 0)).map(zone => <button key={zone} aria-pressed={compactPanel === zone} onClick={() => setCompactPanel(zone)}>{({canvas:'Canvas',left:'Hierarchy',right:'Inspector',bottom:'Timeline'})[zone]}</button>)}
      </nav>
      <QuickStartGuide />
      <div className="main">
        <DockZone zone="left" dock={dock} style={{ width: hierW }} maximized={maxZone === 'left'} onMoveZone={moveToZone} onActivate={activate} onClose={closePanel} onToggleMax={toggleMax} onCtx={openCtx} onReorder={reorderPanel} onSplit={splitPanel} onJoinBody={joinBody} />
        {dock.left.length > 0 && <Resizer onDrag={(dx) => setHier(hierW + dx)} />}
        <Viewport />
        {dock.right.length > 0 && <Resizer onDrag={(dx) => setInsp(inspW - dx)} />}
        <DockZone zone="right" dock={dock} style={{ width: inspW }} maximized={maxZone === 'right'} onMoveZone={moveToZone} onActivate={activate} onClose={closePanel} onToggleMax={toggleMax} onCtx={openCtx} onReorder={reorderPanel} onSplit={splitPanel} onJoinBody={joinBody} />
      </div>
      {showBottom && <Resizer vertical onDrag={(dy) => setBottomH(bottomH - dy)} />}
      {showBottom && <DockZone zone="bottom" dock={dock} style={{ height: bottomH }} maximized={maxZone === 'bottom'} onMoveZone={moveToZone} onActivate={activate} onClose={closePanel} onToggleMax={toggleMax} onCtx={openCtx} onReorder={reorderPanel} onSplit={splitPanel} onJoinBody={joinBody} />}
      {ctx && createPortal(
        <div className="dock-ctx" style={{ left: Math.min(ctx.x, window.innerWidth - 180), top: Math.min(ctx.y, window.innerHeight - 200) }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="dock-ctx-title">{PANELS[ctx.id]?.title}</div>
          {(['left', 'right', 'bottom'] as Zone[]).filter((z) => z !== ctx.zone).map((z) => (
            <button key={z} className="dock-ctx-item" onClick={() => { moveToZone(ctx.id, z); setCtx(null) }}>
              Move to {z === 'left' ? 'left' : z === 'right' ? 'right' : 'bottom'}
            </button>
          ))}
          <button className="dock-ctx-item" onClick={() => { toggleMax(ctx.zone); setCtx(null) }}>
            {maxZone === ctx.zone ? 'Restore zone size' : 'Maximize zone'}
          </button>
          <div className="dock-ctx-sep" />
          <button className="dock-ctx-item" disabled={(dock[ctx.zone].find((g) => g.gid === ctx.gid)?.ids.length ?? 0) < 2} onClick={() => { closeOthers(ctx.zone, ctx.gid, ctx.id); setCtx(null) }}>
            Close others in group
          </button>
          <button className="dock-ctx-item danger" onClick={() => { closePanel(ctx.id); setCtx(null) }}>
            Close panel
          </button>
          <div className="dock-ctx-sep" />
          <button className="dock-ctx-item" onClick={() => { resetLayout(); setCtx(null) }}>
            Reset layout
          </button>
        </div>,
        document.body,
      )}
      <ExportModal />
      <WelcomeModal />
      <ProjectsModal />
      <AiModal />
      <AiRigModal />
      <UseWithAiModal />
      <SaveModal />
      <MotionPresetsModal />
      <PuppeteerModal />
      <ImagesModal />
      <DeferredTools />
      <Toasts />
    </div>
  )
}
