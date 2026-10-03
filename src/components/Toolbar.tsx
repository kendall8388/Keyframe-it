import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { fileToAsset } from '../engine/imageCache'
import { linkOpenedFile, parseDoc, pickDocumentFile } from '../io'
import { saveToFile } from '../backup'
import { packageProjectZip } from '../zip'
import { undo, redo } from '../history'
import { Menu, MenuItem, MenuDivider } from './Menu'
import { Icon } from './Icon'
import { ProblemsMenu } from './ProblemsMenu'
import { SupportMenu } from './SupportMenu'
import { trackEvent } from '../metrics'
import { resolvedTheme, setThemeMode, themeMode, type ThemeMode } from '../uiTheme'

// The built-in AI Rig / AI Animate tools sit below "Use with your AI" in the menu: agents
// driving the scripting API are the headline path, but these were briefly hidden and real
// users asked for them back, so they stay. Flip to `false` to hide them again — and if you
// do, re-check the AI claims in index.html, /spine-alternative, llms.txt and HelpModal,
// which describe these features.
const SHOW_BUILTIN_AI = true

/** Where this project is saved: only the browser, a file with unsaved changes, or a file that's
 * up to date. Clicking saves (Ctrl+S). */
export function FileChip() {
  const link = useStore((s) => s.fileLink)
  const dirty = useStore((s) => s.fileDirty)
  const persisted = useStore((s) => s.storagePersisted)
  const state = !link ? 'none' : dirty ? 'dirty' : 'saved'
  const icon = state === 'none' ? '💾' : state === 'dirty' ? '●' : '✓'
  const label = state === 'none' ? 'Save a copy' : link!.name
  const title =
    state === 'none'
      ? `This project is autosaved in this browser${persisted ? '' : ', which can clear site data when space runs low'}. Save a copy to your computer (Ctrl+S).`
      : state === 'dirty'
        ? `Changes since you last saved ${link!.name}. Press Ctrl+S to write them to the file.`
        : `Saved to ${link!.name}. Ctrl+S saves again; Ctrl+Shift+S saves as a new file.`
  return (
    <button className={'file-chip ' + state} onClick={() => void saveToFile()} title={title} aria-label={title}>
      <span className="file-chip-icon" aria-hidden="true">{icon}</span>
      <span className="file-chip-label">{label}</span>
    </button>
  )
}

/** Follows the shared light/dark setting (public/theme.js), including changes made in other tabs. */
function useTheme() {
  const [state, setState] = useState(() => ({ mode: themeMode(), theme: resolvedTheme() }))
  useEffect(() => {
    const on = () => setState({ mode: themeMode(), theme: resolvedTheme() })
    window.addEventListener('keyframe:theme', on)
    return () => window.removeEventListener('keyframe:theme', on)
  }, [])
  return state
}

/** The Keyframe.it Studio switcher (public/studio.js): the four tools, docs and FAQ, the same in every tool.
 * Compact here (dots + caret) because the editor's toolbar is full. */
function StudioSwitch() {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const w = window as unknown as { KeyframeStudio?: { mount: (el: HTMLElement, current: string) => void } }
    const mount = () => { if (ref.current && w.KeyframeStudio) w.KeyframeStudio.mount(ref.current, 'keyframe') }
    mount()
    if (!w.KeyframeStudio) window.addEventListener('load', mount, { once: true })
  }, [])
  return <button ref={ref} className="studio-compact" data-studio-compact aria-label="Keyframe.it Studio: switch tools, docs and FAQ" />
}

export function Toolbar() {
  const theme = useTheme()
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
  const openSlicer = useStore((s) => s.openSlicer)
  const canUndo = useStore((s) => s.canUndo)
  const canRedo = useStore((s) => s.canRedo)
  const hasAnim = useStore((s) => s.doc.animations.length > 0)
  const psdImportMode = useStore((s) => s.psdImportMode)

  // re-save to the project's file with no dialog; open the Save dialog if there's no file yet
  const doQuickSave = () => saveToFile()
  // Open: the native picker keeps the file's handle, so Ctrl+S later saves back into the same file
  const openDoc = async () => {
    try {
      const r = await pickDocumentFile()
      if (r === 'cancelled') return
      if (!r) { docInput.current?.click(); return }
      loadDoc(r.doc)
      await linkOpenedFile(useStore.getState().projectId, r.handle)
    } catch (err) {
      alert('Could not open file: ' + (err as Error).message)
    }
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
        if (e.shiftKey) useStore.getState().setSaveOpen(true)
        else void doQuickSave()
        return
      }
      if (k === 'o' && !e.shiftKey) {
        e.preventDefault()
        void openDoc()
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
  const spineInput = useRef<HTMLInputElement>(null)

  const onSpine = async (files: FileList | null) => {
    if (!files?.length) return
    try {
      const { importSpineFiles } = await import('../importSpine')
      const { doc, warnings } = await importSpineFiles(Array.from(files))
      loadDoc(doc)
      if (warnings.length) {
        alert(
          `Imported “${doc.name}” — ${doc.bones.length - 1} bones, ${doc.slots.length} parts, ${doc.animations.length} clips.\n\n` +
            `Note (v1 limitations):\n• ` + warnings.slice(0, 8).join('\n• ') +
            (warnings.length > 8 ? `\n…and ${warnings.length - 8} more.` : ''),
        )
      }
    } catch (err) {
      alert('Could not import that Spine export: ' + (err as Error).message)
    }
  }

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
      try {
        addImage(await fileToAsset(f))
      } catch {
        // undecodable (truncated, mislabelled, unsupported format) — say so, don't vanish
        useStore.getState().pushToast(`Couldn't read “${f.name}” — the file may be corrupt or an unsupported image format.`, 'error')
      }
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
      <span className="brand" role="button" title="Start screen" onClick={() => useStore.getState().setWelcomeOpen(true)}>
        <img className="brand-logo" src="/logo.png" alt="" /> <span className="brand-w">Keyframe</span><span className="brand-mark">.</span><span className="brand-w">it</span>
      </span>
      <StudioSwitch />
      {editorSession && !editorView && (
        <button className="resume-edit" onClick={() => setEditorView(true)} title="Return to the image editor (your edits are still open)">
          🖼 Editing “{editorSession.name}” →
        </button>
      )}

      <Menu label={<Icon name="menu" />} title="Menu — file, import & export">
        <MenuItem onClick={() => useStore.getState().setWelcomeOpen(true)} title="Start something new — pick an example, template or slot symbol">📄 New…</MenuItem>
        <MenuItem onClick={() => void doQuickSave()} title="Save — re-saves to the same file if you've saved before (Ctrl+S)">
          💾 Save
        </MenuItem>
        <MenuItem onClick={() => useStore.getState().setSaveOpen(true)} title="Save As — choose a new file name / location (Ctrl+Shift+S)">
          💾 Save As…
        </MenuItem>
        <MenuItem onClick={() => void openDoc()} title="Open a .json project file (Ctrl+O)">📂 Open…</MenuItem>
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
        <MenuItem onClick={() => spineInput.current?.click()} title="Import a Spine export — select its .json, .atlas and .png together">
          🦴 Import Spine…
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
        <MenuItem onClick={() => useStore.getState().setPresetsOpen(true)} title="Motion presets: add a ready-made walk, run, jump, attack, idle, bounce… to your rig as an editable clip">
          🎬 Motion Presets… <span className="new-badge">New</span>
        </MenuItem>
        <MenuDivider />
        <MenuItem onClick={() => useStore.getState().setExportOpen(true)} title="Export — GIF / sheet / video need an animation; Atlas, HTML & PSD work without one">
          ⬇ Export…
        </MenuItem>
        <MenuItem onClick={packageProject} title="Package Project — bundle the project + all its images into a .zip to share with teammates or clients">
          📦 Package Project (.zip)
        </MenuItem>
        <MenuDivider />
        <MenuItem
          onClick={() => useStore.getState().setPuppeteerOpen(true, 'puppeteer')}
          disabled={!hasAnim}
          title={hasAnim ? 'Render your clips as sprite sheets and open the character in Sprite Puppeteer, to play-test it in the arena and export for Godot, Unity or GameMaker' : 'Make an animation clip first (Motion Presets can add one)'}
        >
          🕹 Send to Sprite Puppeteer… <span className="new-badge">New</span>
        </MenuItem>
        <MenuItem
          onClick={() => useStore.getState().setPuppeteerOpen(true, 'pixelforge')}
          disabled={!hasAnim}
          title={hasAnim ? 'Render your clips as sprite sheets and turn them into pixel art in PixelForge: one palette for every frame, no flicker' : 'Make an animation clip first (Motion Presets can add one)'}
        >
          🔨 Send to PixelForge… <span className="new-badge">New</span>
        </MenuItem>
        <MenuItem
          onClick={() => { trackEvent('sprite_puppeteer_open', { placement: 'menu' }); window.open('/sprite-puppeteer', '_blank', 'noopener') }}
          title="Sprite Puppeteer — rig and animate pixel-art sprites, then play-test them in an arena. Opens in a new tab."
        >
          🕹 Sprite Puppeteer <span className="new-badge">New</span>
        </MenuItem>
        <MenuItem
          onClick={() => { trackEvent('meshforge_open', { placement: 'menu' }); window.open('/meshforge', '_blank', 'noopener') }}
          title="MeshForge — image or prompt to a textured 3D model with your own fal.ai key; rig, animate and render sprite sheets. Opens in a new tab."
        >
          ◆ MeshForge (image → 3D) <span className="new-badge">New</span>
        </MenuItem>
        <MenuItem
          onClick={() => { trackEvent('pixelforge_open', { placement: 'menu' }); window.open('/pixelforge', '_blank', 'noopener') }}
          title="PixelForge — turn pictures, renders, GIFs and sprite sheets into pixel art: palettes, dithering, outlines, flicker-free animation. Opens in a new tab."
        >
          🔨 PixelForge (picture → pixel art) <span className="new-badge">New</span>
        </MenuItem>
        <MenuItem onClick={() => useStore.getState().setHelpOpen(true)} title="Help & documentation — how features work, usage tips, and answers to common questions">
          ❓ Help &amp; Docs…
        </MenuItem>
        <MenuItem onClick={() => window.open('/docs/keyframe-it', '_blank', 'noopener')} title="The full Keyframe.it guide and FAQ on the website (new tab)">
          📖 Online docs &amp; FAQ ↗
        </MenuItem>
        <MenuItem onClick={() => { trackEvent('coffee_open', { placement: 'menu' }); window.open('https://buymeacoffee.com/0daygames', '_blank', 'noopener') }} title="Keyframe.it Studio is free. Optional donations pay for hosting and new features.">
          ☕ Buy me a coffee ↗
        </MenuItem>
        <MenuDivider />
        <div className="menu-row" onClick={(e) => e.stopPropagation()} title="Shared with the home page, Sprite Puppeteer and MeshForge">
          <span>Theme</span>
          <select
            className="tb-select"
            value={theme.mode}
            onChange={(e) => { setThemeMode(e.target.value as ThemeMode); trackEvent('theme_set', { mode: e.target.value }) }}
          >
            <option value="system">Match system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </Menu>

      <Menu label={<Icon name="ai" />} title="AI — drive the editor with your own agent, or use the built-in tools">
        <MenuItem
          onClick={() => { trackEvent('ai_use_with_ai_open'); useStore.getState().setUseWithAiOpen(true) }}
          title="Claude Code, Cursor & co. can rig and animate here through a scripting API built for agents"
        >
          🤖 Use with your AI…
        </MenuItem>
        {SHOW_BUILTIN_AI && (
          <>
            <MenuDivider />
            <MenuItem onClick={() => { trackEvent('ai_rig_open'); useStore.getState().setAiRigOpen(true) }} title="Built-in: let Claude rig a character (from an image, a part sheet, or the parts in the scene) — uses your Anthropic API key">
              ✨ AI Rig…
            </MenuItem>
            <MenuItem
              onClick={() => { trackEvent('ai_animate_open'); useStore.getState().setAiOpen(true) }}
              disabled={!hasAnim && useStore.getState().doc.bones.length <= 1}
              title="Built-in: describe a motion and let Claude generate keyframes — uses your Anthropic API key"
            >
              ✨ AI Animate…
            </MenuItem>
          </>
        )}
      </Menu>

      <div className="group icon-group">
        <button
          className="icon-btn studio-btn"
          onClick={() => (editorSession ? setEditorView(true) : useStore.getState().setImagesOpen(true))}
          title="Image Studio — browse, import and edit image assets in the full-screen editor"
          aria-label="Image Studio"
        >
          <Icon name="imageStudio" />
        </button>
        <button
          className={'icon-btn' + (mode === 'setup' ? ' on' : '')}
          onClick={() => setMode('setup')}
          title="Setup — build the rig: bones, images, setup pose"
          aria-label="Setup"
        >
          <Icon name="studio" />
        </button>
        <button
          className={'icon-btn' + (mode === 'animate' ? ' on' : '')}
          onClick={() => (hasAnim ? setMode('animate') : useStore.getState().createAnimation())}
          title={hasAnim ? 'Animate — keyframe the animation' : 'Animate — start animating (creates your first clip)'}
          aria-label="Animate"
        >
          <Icon name="animate" />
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
          title="Bounding box: hit-detection polygons. Add one from a bone's Inspector, then drag its green vertices · click an edge to add a point · Alt-click a point to remove it"
        >
          ▱ Box
        </button>
        <button
          className={tool === 'path' ? 'on' : ''}
          onClick={() => setTool('path')}
          title="Path: a spline bones can follow. Add one from a bone's Inspector, then drag its purple points · click an edge to add a point · Alt-click a point to remove it"
        >
          ∿ Path
        </button>
        <button
          className={tool === 'clip' ? 'on' : ''}
          onClick={() => setTool('clip')}
          title="Clip: turn a slot into a polygon mask over the slots after it. Add one from a part's Inspector, then drag its purple points · click an edge to add a point · Alt-click a point to remove it"
        >
          ▰ Clip
        </button>
        <button
          className={tool === 'point' ? 'on' : ''}
          onClick={() => setTool('point')}
          title="Point: drop an anchor point on the selected bone (muzzle flash / spawn / trail origin). Click to place, drag to move, set facing in the Inspector. Exported to Spine."
        >
          ⌖ Point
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

      {/* Sprite Puppeteer: a separate static tool, published from sprite-puppeteer-source/ by
          scripts/sync-sprite-puppeteer.mjs. A real <a href> (not a button) so it's also a crawlable
          internal link; a new tab so the project open here stays open. */}
      <a
        className="tb-new-tool"
        href="/sprite-puppeteer"
        target="_blank"
        rel="noopener"
        onClick={() => trackEvent('sprite_puppeteer_open', { placement: 'toolbar' })}
        title="Sprite Puppeteer — rig and animate pixel-art sprites, then play-test them in an arena. Sample golem, orc and knight included. Opens in a new tab."
      >
        <span aria-hidden="true">🕹</span>
        <span className="tb-new-tool-label">Sprite Puppeteer</span>
        <span className="new-badge">New</span>
      </a>
      {/* MeshForge: image → 3D model → rig → sprites, with the visitor's own fal.ai key. Published
          from meshforge-source/ by scripts/sync-meshforge.mjs; also a new tab. */}
      <a
        className="tb-new-tool tb-meshforge"
        href="/meshforge"
        target="_blank"
        rel="noopener"
        onClick={() => trackEvent('meshforge_open', { placement: 'toolbar' })}
        title="MeshForge — turn a photo or a prompt into a textured 3D model (with your own fal.ai key), rig and animate it, then render sprite sheets. Opens in a new tab."
      >
        <span aria-hidden="true">◆</span>
        <span className="tb-new-tool-label">MeshForge</span>
        <span className="new-badge">New</span>
      </a>
      {/* PixelForge: pictures and animations → pixel art. Published from pixelforge-source/ by
          scripts/sync-pixelforge.mjs; also a new tab. */}
      <a
        className="tb-new-tool tb-pixelforge"
        href="/pixelforge"
        target="_blank"
        rel="noopener"
        onClick={() => trackEvent('pixelforge_open', { placement: 'toolbar' })}
        title="PixelForge — turn a picture, render, GIF or sprite sheet into pixel art: palettes, dithering, outlines and flicker-free animation. Opens in a new tab."
      >
        <span aria-hidden="true">🔨</span>
        <span className="tb-new-tool-label">PixelForge</span>
        <span className="new-badge">New</span>
      </a>

      <button
        className="icon-btn theme-btn"
        onClick={() => setThemeMode(theme.theme === 'light' ? 'dark' : 'light')}
        title={theme.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        aria-label={theme.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      >
        {theme.theme === 'light' ? '☾' : '☀'}
      </button>
      <button
        className="icon-btn help-btn"
        onClick={() => useStore.getState().setHelpOpen(true)}
        title="Help & documentation — how features work, usage tips, and answers to common questions"
        aria-label="Help & documentation"
      >
        ?
      </button>

      <ProblemsMenu />
      <SupportMenu />

      {/* hidden file inputs (kept mounted so menu clicks can trigger them). Clear the value on click
          so re-picking the SAME file still fires onChange (otherwise re-slicing/re-importing the
          same file silently does nothing). */}
      <input ref={imgInput} type="file" accept="image/*" multiple hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => onImages(e.target.files)} />
      <input ref={sheetInput} type="file" accept="image/*" hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => onSheet(e.target.files)} />
      <input
        ref={psdInput}
        type="file"
        accept=".psd,.psb,image/vnd.adobe.photoshop"
        hidden
        onClick={(e) => ((e.target as HTMLInputElement).value = '')}
        onChange={(e) => onPsd(e.target.files)}
      />
      <input ref={docInput} type="file" accept="application/json,.json" hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => onOpenDoc(e.target.files)} />
      {/* .spine/.skel are accepted only so picking them yields a helpful error instead of nothing */}
      <input ref={spineInput} type="file" accept=".json,.atlas,.txt,.png,.jpg,.jpeg,.webp,.spine,.skel" multiple hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => onSpine(e.target.files)} />
    </div>
  )
}
