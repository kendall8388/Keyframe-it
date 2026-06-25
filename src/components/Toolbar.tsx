import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { fileToAsset } from '../engine/imageCache'
import { parseDoc, quickSave } from '../io'
import { packageProjectZip } from '../zip'
import { undo, redo } from '../history'
import { Menu, MenuItem, MenuDivider } from './Menu'
import { SYMBOL_KINDS, SYMBOL_SIZES } from '../symbol'
import { FX_PACKS } from '../fx'

export function Toolbar() {
  const mode = useStore((s) => s.mode)
  const tool = useStore((s) => s.tool)
  const playing = useStore((s) => s.playing)
  const recording = useStore((s) => s.recording)
  const setMode = useStore((s) => s.setMode)
  const setTool = useStore((s) => s.setTool)
  const gizmoSpace = useStore((s) => s.gizmoSpace)
  const setGizmoSpace = useStore((s) => s.setGizmoSpace)
  const setPlaying = useStore((s) => s.setPlaying)
  const setRecording = useStore((s) => s.setRecording)
  const addImage = useStore((s) => s.addImage)
  const loadDoc = useStore((s) => s.loadDoc)
  const loadExample = useStore((s) => s.loadExample)
  const openSlicer = useStore((s) => s.openSlicer)
  const canUndo = useStore((s) => s.canUndo)
  const canRedo = useStore((s) => s.canRedo)
  const hasAnim = useStore((s) => s.doc.animations.length > 0)
  const psdImportMode = useStore((s) => s.psdImportMode)

  // re-save to the remembered file with no dialog; open the Save dialog if there's no target
  const doQuickSave = async () => {
    const r = await quickSave(useStore.getState().doc)
    if (r.needsDialog) useStore.getState().setSaveOpen(true)
  }

  // global keyboard shortcuts: Ctrl/Cmd+S (save), Ctrl+Z (undo), Ctrl+Shift+Z / Ctrl+Y (redo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the full-screen image editor owns the keyboard while it's the active view
      if (useStore.getState().editorView) return
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      // Save works anywhere, even while a field is focused
      if (k === 's') {
        e.preventDefault()
        void doQuickSave()
        return
      }
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const imgInput = useRef<HTMLInputElement>(null)
  const docInput = useRef<HTMLInputElement>(null)
  const sheetInput = useRef<HTMLInputElement>(null)
  const psdInput = useRef<HTMLInputElement>(null)

  const onPsd = async (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    try {
      const { psdToParts } = await import('../psd')
      const parts = psdToParts(await f.arrayBuffer())
      if (parts.layers.length) useStore.getState().importLayers(parts, undefined, f.name)
      else alert('No visible layers found in that PSD.')
    } catch (err) {
      alert('Could not read that PSD: ' + (err as Error).message)
    }
  }

  const packageProject = () => {
    const d = useStore.getState().doc
    const bytes = packageProjectZip(d)
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(d.name || 'project').replace(/[^a-z0-9_.-]+/gi, '_')}.zip`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const onImages = async (files: FileList | null) => {
    if (!files) return
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue
      addImage(await fileToAsset(f))
    }
  }

  const onOpenDoc = async (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    try {
      loadDoc(parseDoc(await f.text()))
    } catch (err) {
      alert('Could not open file: ' + (err as Error).message)
    }
  }

  const onSheet = (files: FileList | null) => {
    const f = files?.[0]
    if (!f || !f.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => openSlicer(reader.result as string)
    reader.readAsDataURL(f)
  }

  const editorSession = useStore((s) => s.editorSession)
  const editorView = useStore((s) => s.editorView)
  const setEditorView = useStore((s) => s.setEditorView)

  return (
    <div className="toolbar">
      <span className="brand" role="button" title="Start screen" onClick={() => useStore.getState().setWelcomeOpen(true)}>◆ Keyframe.it</span>
      {editorSession && !editorView && (
        <button className="resume-edit" onClick={() => setEditorView(true)} title="Return to the image editor (your edits are still open)">
          🖼 Editing “{editorSession.name}” →
        </button>
      )}

      <Menu label="☰ Menu" title="File, import & export">
        <MenuItem onClick={() => useStore.getState().setWelcomeOpen(true)} title="Start something new — pick an example, template or slot symbol">📄 New…</MenuItem>
        <MenuItem onClick={() => void doQuickSave()} title="Save — re-saves to the same file if you've saved before (Ctrl+S)">
          💾 Save
        </MenuItem>
        <MenuItem onClick={() => useStore.getState().setSaveOpen(true)} title="Save As — choose a new file name / location">
          💾 Save As…
        </MenuItem>
        <MenuItem onClick={() => docInput.current?.click()} title="Open a .json file">📂 Open…</MenuItem>
        <MenuItem onClick={() => useStore.getState().setProjectsOpen(true)} title="Projects (autosaved in this browser)">
          📁 Projects…
        </MenuItem>
        <MenuDivider />
        <MenuItem onClick={() => imgInput.current?.click()}>🖼 Import Images…</MenuItem>
        <MenuItem onClick={() => useStore.getState().setImagesOpen(true)} title="Browse and edit every image asset">
          🖼 Images / Edit…
        </MenuItem>
        <MenuItem onClick={() => sheetInput.current?.click()} title="Import a sprite/part sheet and cut out parts">
          ✂ Slice Sheet…
        </MenuItem>
        <MenuItem onClick={() => psdInput.current?.click()} title="Import a .psd — every layer becomes a part">
          🗂 Import PSD…
        </MenuItem>
        <div className="menu-row" onClick={(e) => e.stopPropagation()}>
          <span>PSD import</span>
          <select
            className="tb-select"
            value={psdImportMode}
            onChange={(e) => useStore.getState().setPsdImportMode(e.target.value as 'parts' | 'bones' | 'rig')}
          >
            <option value="parts">Parts only (rig it myself)</option>
            <option value="bones">A bone per layer (flat)</option>
            <option value="rig">Auto-rig hierarchy</option>
          </select>
        </div>
        <MenuDivider />
        <MenuItem onClick={() => useStore.getState().setExportOpen(true)} title="Export — GIF / sheet / video need an animation; Atlas, HTML & PSD work without one">
          ⬇ Export…
        </MenuItem>
        <MenuItem onClick={packageProject} title="Package Project — bundle the project + all its images into a .zip to share with teammates or clients">
          📦 Package Project (.zip)
        </MenuItem>
      </Menu>

      <div className="group">
        <button
          className={mode === 'setup' ? 'on' : ''}
          onClick={() => setMode('setup')}
          title="Build the rig: bones, images, setup pose"
        >
          Setup
        </button>
        <button
          className={mode === 'animate' ? 'on' : ''}
          onClick={() => (hasAnim ? setMode('animate') : useStore.getState().createAnimation())}
          title={hasAnim ? 'Keyframe the animation' : 'Start animating — creates your first clip'}
        >
          Animate
        </button>
      </div>

      <div className="group">
        <button className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')}>
          ↖ Select
        </button>
        {tool === 'select' && (
          <button
            className="axis-space"
            onClick={() => setGizmoSpace(gizmoSpace === 'world' ? 'local' : 'world')}
            title="Move/scale gizmo axes — World: aligned to the screen (X/Y). Local: aligned to the bone's own rotation. Click to toggle."
          >
            {gizmoSpace === 'world' ? '🌐 World' : '🧭 Local'}
          </button>
        )}
        <button
          className={tool === 'bone' ? 'on' : ''}
          onClick={() => setTool('bone')}
          title="Drag in the canvas from a parent bone to create a child bone"
        >
          🦴 Add Bone
        </button>
        <button
          className={tool === 'origin' ? 'on' : ''}
          onClick={() => setTool('origin')}
          title="Move a bone's pivot/origin without moving the artwork (children stay put)"
        >
          ✛ Origin
        </button>
        <button
          className={tool === 'ik' ? 'on' : ''}
          onClick={() => setTool('ik')}
          title="IK: drag the end bone of a 2-bone limb and the chain follows"
        >
          ⛓ IK
        </button>
        <button
          className={tool === 'mesh' ? 'on' : ''}
          onClick={() => setTool('mesh')}
          title="Mesh / FFD: add a mesh to a slot (in the Inspector), then drag its vertices to bend the image"
        >
          ⬚ Mesh
        </button>
        <button
          className={tool === 'bbox' ? 'on' : ''}
          onClick={() => setTool('bbox')}
          title="Bounding box: hit-detection polygons. Add one from a bone's Inspector, then drag its green vertices"
        >
          ▱ Box
        </button>
        <button
          className={tool === 'path' ? 'on' : ''}
          onClick={() => setTool('path')}
          title="Path: a spline bones can follow. Add one from a bone's Inspector, then drag its purple points"
        >
          ∿ Path
        </button>
        <button
          className={tool === 'clip' ? 'on' : ''}
          onClick={() => setTool('clip')}
          title="Clip: turn a slot into a polygon mask over the slots after it. Add one from a part's Inspector, then drag its purple points"
        >
          ▰ Clip
        </button>
      </div>

      {/* transport is animation-only — hidden entirely in setup mode */}
      {mode === 'animate' && (
        <div className="group">
          <button onClick={() => setPlaying(!playing)} title="Play / pause">
            {playing ? '⏸ Pause' : '▶ Play'}
          </button>
          <button
            className={recording ? 'recording' : ''}
            onClick={() => setRecording(!recording)}
            title={
              recording
                ? 'Recording ON: posing a bone creates a keyframe at the playhead'
                : 'Recording OFF: posing a bone has no effect'
            }
          >
            {recording ? '● REC' : '○ REC'}
          </button>
        </div>
      )}

      <div className="group">
        <button onClick={() => undo()} disabled={!canUndo} title="Undo (Ctrl+Z)">
          ↶
        </button>
        <button onClick={() => redo()} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
          ↷
        </button>
      </div>

      <div className="spacer" />

      <button
        className="studio-btn"
        onClick={() => (editorSession ? setEditorView(true) : useStore.getState().setImagesOpen(true))}
        title="Image Studio — browse, import and edit image assets in the full-screen editor"
      >
        🖼 Image Studio
      </button>

      <Menu label="✨ AI & Create" title="AI tools, poser, templates" align="right">
        <MenuItem onClick={() => useStore.getState().setAiRigOpen(true)} title="Let Claude rig a character (from an image, a part sheet, or the parts in the scene)">
          ✨ AI Rig…
        </MenuItem>
        <MenuItem
          onClick={() => useStore.getState().setAiOpen(true)}
          disabled={!hasAnim && useStore.getState().doc.bones.length <= 1}
          title="Describe a motion and let Claude generate keyframes"
        >
          ✨ AI Animate…
        </MenuItem>
        <MenuDivider />
        <MenuItem onClick={() => useStore.getState().setPoserOpen(true)} title="Capture key poses and build a pose-to-pose animation">
          🤸 Poser…
        </MenuItem>
        <MenuDivider />
        <MenuItem onClick={() => loadExample()} title="Load the built-in Cat — the example character to pose, rig & art-swap">
          🐱 Cat (example character)
        </MenuItem>
        <MenuDivider />
        {SYMBOL_KINDS.map(({ kind, label }) => (
          <MenuItem
            key={kind}
            onClick={() => useStore.getState().loadSlotSymbol(kind)}
            title={`Load the ${label} slot symbol — idle / land / anticipation / win clips, ready to export to pixi-spine`}
          >
            💎 Slot symbol — {label}
          </MenuItem>
        ))}
        <MenuDivider />
        {SYMBOL_SIZES.map((size) => (
          <MenuItem
            key={size}
            onClick={() => useStore.getState().loadBlankSymbol(size)}
            title={`A blank ${size}×${size} symbol cell with a placeholder — drop in your own art, then stack the Win FX packs`}
          >
            🆕 Blank symbol — {size}²
          </MenuItem>
        ))}
        <MenuDivider />
        {FX_PACKS.map((fx) => (
          <MenuItem key={fx.id} onClick={() => useStore.getState().addFx(fx.id)} title={`${fx.desc} — adds to the win clip with default settings (undoable). Tune them in the ✨ Win FX panel.`}>
            {fx.label}
          </MenuItem>
        ))}
      </Menu>

      {/* hidden file inputs (kept mounted so menu clicks can trigger them) */}
      <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => onImages(e.target.files)} />
      <input ref={sheetInput} type="file" accept="image/*" hidden onChange={(e) => onSheet(e.target.files)} />
      <input
        ref={psdInput}
        type="file"
        accept=".psd,.psb,image/vnd.adobe.photoshop"
        hidden
        onChange={(e) => onPsd(e.target.files)}
      />
      <input ref={docInput} type="file" accept="application/json,.json" hidden onChange={(e) => onOpenDoc(e.target.files)} />
    </div>
  )
}
