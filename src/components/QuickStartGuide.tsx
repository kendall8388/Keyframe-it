import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { fileToAsset } from '../engine/imageCache'
import { quickStartProgress } from '../quickStart'
import { startFirstEdit, useFirstEdit } from '../firstEdit'
import { FirstEditGuide } from './FirstEditGuide'

const STEPS = ['Artwork', 'Rig', 'Animate', 'Export']

export function QuickStartGuide() {
  const open = useStore((s) => s.quickStartOpen)
  const projectId = useStore((s) => s.projectId)
  const lessonId = useFirstEdit(s => s.projectId)
  return open ? lessonId === projectId ? <FirstEditGuide /> : <ProjectGuide key={projectId} /> : null
}

function ProjectGuide() {
  const doc = useStore((s) => s.doc)
  const activeAnimationId = useStore((s) => s.activeAnimationId)
  const playing = useStore((s) => s.playing)
  const progress = useMemo(() => quickStartProgress(doc, activeAnimationId), [doc, activeAnimationId])
  const [step, setStep] = useState(progress.nextStep)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const done = [progress.hasArtwork, progress.hasRig, progress.hasKeyedClip, false]
  const s = useStore.getState()

  const importArtwork = async (files: FileList | null) => {
    if (!files?.length || busy) return
    const projectId = s.projectId
    setBusy(true)
    setMessage('')
    let added = 0
    const failed: string[] = []
    try {
      for (const file of Array.from(files)) {
        try {
          const asset = await fileToAsset(file)
          const current = useStore.getState()
          if (current.projectId !== projectId) return // never send a late import into a different project
          const root = current.doc.bones.find((bone) => !bone.parentId)
          if (!root) { failed.push(file.name); continue }
          current.setMode('setup')
          current.addImage(asset)
          current.selectSlot(current.addSlot(root.id, asset.id, asset.name))
          added++
        } catch { failed.push(file.name) }
      }
      setMessage(`${added} image${added === 1 ? '' : 's'} added to the scene.${failed.length ? ` Could not read: ${failed.join(', ')}.` : ''}`)
    } finally { setBusy(false) }
  }

  const rigArtwork = () => {
    s.setMode('setup')
    for (const part of progress.unrigged) {
      const boneId = s.addBoneForSlot(part.id)
      const image = doc.images.find((asset) => asset.id === part.imageId)
      // Give beginners a visible handle; a zero-length bone has no tip to grab.
      if (boneId) s.setBoneLength(boneId, Math.max(20, Math.min(120, (image?.width ?? 180) * Math.abs(part.offset.scaleX) / 3)))
    }
    const part = useStore.getState().doc.slots.find((slot) => slot.id === progress.parts[0]?.id)
    if (part) s.selectBone(part.boneId)
    s.setTool('origin')
    setMessage('Each part has a bone. Drag its origin to the joint, then parent bones in the Hierarchy to connect limbs.')
  }

  const animate = () => {
    if (progress.animation) s.setActiveAnimation(progress.animation.id)
    else s.createAnimation()
    s.setMode('animate')
    s.setTool('select')
    s.setRecording(true)
    s.setPlaying(false)
    if (!progress.hasKeys) {
      const boneId = progress.parts[0]?.boneId
      if (boneId) {
        s.selectBone(boneId)
        s.setPlayhead(0)
        s.insertKeyframe(boneId, 0)
        setMessage('First key saved at 0s. Move the playhead to 1s, then rotate this bone to create the second pose.')
      }
    }
  }

  const choose = (next: number) => { setStep(next); setMessage('') }
  const details = [
    { title: 'Bring your artwork onto the canvas', text: 'Import separate images for the parts you want to move. They start centered; drag them into place in Setup. For layered PSDs, use Menu → Import PSD.' },
    { title: 'Give each part a pivot', text: 'Add a bone to each part, then use the Origin tool to move its pivot to a joint. Drag bone rows onto their parents in the Hierarchy to connect a limb.' },
    { title: 'Make two poses, then watch them move', text: 'Set a first key at 0s. Move the timeline playhead to 1s, then rotate a bone. Keep REC on so your second pose gets a keyframe. Press Play to preview.' },
    { title: 'Take your animation with you', text: 'Choose GIF for a quick preview, a sprite sheet for frame-based games, or Spine for a skeletal rig. Menu → Save keeps an editable project backup.' },
  ][step]

  return (
    <section className="quick-start" id="quick-start-guide" aria-label="Quick start guide">
      <div className="quick-start-head">
        <strong>Your first animation</strong>
        <button onClick={() => startFirstEdit()}>Try a guided gem edit</button>
        <nav aria-label="Animation workflow">
          {STEPS.map((label, index) => <button key={label} className={step === index ? 'active' : ''}
            aria-current={step === index ? 'step' : undefined} onClick={() => choose(index)}>
            <span className={done[index] ? 'complete' : ''} aria-hidden="true">{done[index] ? '✓' : index + 1}</span>
            {label}{done[index] && <span className="sr-only"> — ready</span>}
          </button>)}
        </nav>
        <button className="quick-start-close" aria-label="Close quick start guide" title="Reopen with Quick start beside the project tabs" onClick={() => s.setQuickStartOpen(false)}>×</button>
      </div>
      <div className="quick-start-body">
        <div className="quick-start-copy">
          <h2>{details.title}</h2>
          <p>{details.text}</p>
          <div className="quick-start-progress">
            {step === 0 && `${progress.parts.length} image part${progress.parts.length === 1 ? '' : 's'} in the scene`}
            {step === 1 && (progress.hasArtwork ? `${progress.parts.length - progress.unrigged.length} of ${progress.parts.length} parts attached to movable bones` : 'Add artwork first to rig a part.')}
            {step === 2 && (progress.hasKeyedClip ? `“${progress.animation!.name}” has keys at two or more times. Preview it before exporting.` : progress.hasKeys ? 'First key in place. Add a second pose at a different time.' : 'An empty clip needs keyframes before it can move.')}
            {step === 3 && (!progress.hasArtwork ? 'Add artwork before exporting.' : !progress.hasKeyedClip ? 'You can export a static rig now, or add keyframes for motion.' : 'Your keyed clip is ready to preview and export.')}
          </div>
        </div>
        <div className="quick-start-actions">
          {step === 0 && <>
            <button className="on" disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? 'Importing…' : 'Import artwork…'}</button>
            <button onClick={() => s.setImagesOpen(true)}>Use library images</button>
          </>}
          {step === 1 && <button className="on" disabled={!progress.hasArtwork} onClick={rigArtwork}>{progress.unrigged.length ? 'Add bones to artwork' : 'Adjust pivots'}</button>}
          {step === 2 && <>
            <button className="on" disabled={!progress.hasArtwork} onClick={animate}>{progress.hasKeys ? 'Continue animating' : 'Set first keyframe'}</button>
            {progress.hasKeys && <button onClick={() => { s.setActiveAnimation(progress.animation!.id); s.setMode('animate'); s.setPlaying(!playing) }}>{playing ? 'Pause preview' : 'Play preview'}</button>}
          </>}
          {step === 3 && <>
            <button className="on" disabled={!progress.hasArtwork} onClick={() => s.setExportOpen(true)}>Open export…</button>
            <button onClick={() => s.setSaveOpen(true)}>Save project backup…</button>
          </>}
          {step < 3 && <button disabled={!done[step]} onClick={() => choose(step + 1)}>Next: {STEPS[step + 1]} →</button>}
        </div>
      </div>
      {message && !(step === 2 && progress.hasKeyedClip) && <p className="quick-start-message" role="status">{message}</p>}
      <input ref={fileInput} type="file" accept="image/*" multiple hidden
        onClick={(event) => { event.currentTarget.value = '' }} onChange={(event) => { void importArtwork(event.target.files) }} />
    </section>
  )
}
