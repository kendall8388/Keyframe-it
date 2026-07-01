import { useRef, useState } from 'react'
import { useStore } from '../store'
import { AI_MODELS, estimateCost } from '../aiConfig'
import type { RigMode, RigDetail, SketchJoint } from '../airig'
import { SkeletonSketch } from './SkeletonSketch'
import { ApiKeyField } from './ApiKeyField'
import { loadApiKey, apiKeyRemembered, saveApiKey } from '../apiKey'

type Kind = RigMode | 'scene'

const MODEL_STORAGE = 'spine-studio:ai-model'
const fmt = (v: number) => (v < 0.01 ? '<$0.01' : '$' + v.toFixed(2))

const MODES: { id: RigMode; label: string }[] = [
  { id: 'flat', label: 'One flat image' },
  { id: 'separated', label: 'Parts on transparent bg' },
  { id: 'sheet', label: 'A part sheet' },
]

const DETAILS: { id: RigDetail; label: string }[] = [
  { id: 'basic', label: 'Basic — fewer bones, more reliable' },
  { id: 'rich', label: 'Rich — production skeleton (ambitious)' },
]

export function AiRigModal() {
  const open = useStore((s) => s.aiRigOpen)
  const close = () => useStore.getState().setAiRigOpen(false)
  const loadDoc = useStore((s) => s.loadDoc)
  const sceneSlotCount = useStore((s) => s.doc.slots.length)

  const [apiKey, setApiKey] = useState(loadApiKey)
  const [remember, setRemember] = useState(apiKeyRemembered)
  const changeRemember = (b: boolean) => { setRemember(b); saveApiKey(apiKey, b) }
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_STORAGE) ?? AI_MODELS[0].id)
  const [thinking, setThinking] = useState(true)
  const [mode, setMode] = useState<Kind>('flat')
  const [detail, setDetail] = useState<RigDetail>('basic')
  // off by default: a rigid cutout rig poses cleanly. Opt in for soft skin deformation.
  const [autoWeight, setAutoWeight] = useState(false)
  const [cleanEdges, setCleanEdges] = useState(true)
  const [img, setImg] = useState<{ url: string; el: HTMLImageElement; name: string } | null>(null)
  const [sketchOn, setSketchOn] = useState(false)
  const [sketchJoints, setSketchJoints] = useState<SketchJoint[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  if (!open) return null

  const modelInfo = AI_MODELS.find((m) => m.id === model) ?? AI_MODELS[0]
  const useThink = thinking && modelInfo.canThink
  const isScene = mode === 'scene'
  const cost = estimateCost(model, thinking, isScene ? 0 : 2500) // image adds input tokens

  const onFile = (f: File | undefined) => {
    if (!f || !f.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result as string
      const el = new Image()
      el.onload = () => {
        setImg({ url, el, name: f.name.replace(/\.[^.]+$/, '') })
        setSketchJoints([]) // a new image invalidates any prior sketch
      }
      el.src = url
    }
    reader.readAsDataURL(f)
  }

  const usingSketch = sketchOn && sketchJoints.length >= 2

  const runScene = async () => {
    saveApiKey(apiKey, remember)
    localStorage.setItem(MODEL_STORAGE, model)
    setBusy(true)
    setStatus('Building a skeleton for the scene parts…' + (useThink ? ' (10–40s)' : ''))
    try {
      // airig (and the Anthropic SDK) loads on demand — kept out of the main bundle
      const { getSceneParts, generateSceneRig } = await import('../airig')
      const { parts, bounds } = getSceneParts(useStore.getState().doc)
      if (!parts.length) throw new Error('No parts in the scene to rig.')
      const spec = await generateSceneRig(apiKey.trim(), parts, { model, thinking })
      useStore.getState().applySceneRig(spec, bounds)
      setStatus(`Rigged ${spec.bones.length} bones onto ${parts.length} parts. Refine, then animate.`)
      setTimeout(close, 1400)
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setStatus(/401|api key|authentication/i.test(msg) ? 'Invalid API key.' : 'Failed: ' + msg)
    } finally {
      setBusy(false)
    }
  }

  const run = async () => {
    if (mode === 'scene') return runScene()
    if (!apiKey.trim() || !img) return
    if (sketchOn && sketchJoints.length < 2) {
      setStatus('Place at least 2 joints, or turn off “Sketch the skeleton myself”.')
      return
    }
    saveApiKey(apiKey, remember)
    localStorage.setItem(MODEL_STORAGE, model)
    setBusy(true)
    setStatus(
      (usingSketch ? 'Slicing parts onto your skeleton…' : 'Analyzing the character & rigging…') +
        (useThink ? ' (10–40s)' : ''),
    )
    try {
      const { generateRig, generateRigFromSketch, rigSpecToDoc } = await import('../airig')
      const W = img.el.naturalWidth
      const H = img.el.naturalHeight
      const spec = usingSketch
        ? await generateRigFromSketch(apiKey.trim(), img.url, W, H, mode, sketchJoints, { model, thinking })
        : await generateRig(apiKey.trim(), img.url, W, H, mode, detail, { model, thinking })
      const doc = rigSpecToDoc(spec, img.el, W, H, {
        autoMeshWeight: autoWeight,
        cleanEdges,
        // feathering only makes sense for a flat assembled image, where rectangular part
        // boxes cut through the body; separated/sheet parts keep their crisp silhouettes
        featherSeams: cleanEdges && mode === 'flat',
        name: img.name,
      })
      if (doc.bones.length <= 1) throw new Error('No skeleton was detected — try a clearer image or a different mode.')
      loadDoc(doc)
      setStatus(`Rigged: ${doc.bones.length - 1} bones, ${doc.slots.length} parts. Refine in the editor, then animate.`)
      setTimeout(close, 1400)
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setStatus(/401|api key|authentication/i.test(msg) ? 'Invalid API key.' : 'Failed: ' + msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal ai-modal">
        <div className="modal-head">
          <span>✨ AI rig from image</span>
          <button className="ob-x" onClick={close}>✕</button>
        </div>
        <div className="ai-body">
          <div className="hint">
            Pick a character image. Claude places a skeleton and slices the parts onto it —
            a rough starting rig you then refine and animate. Replaces the current project.
          </div>
          {isScene ? (
            <div className="hint hint-tip">
              ⚡ Rigs the <b>{sceneSlotCount}</b> part{sceneSlotCount === 1 ? '' : 's'} already in
              the scene (e.g. from a PSD import) — Claude places a skeleton at the joints and
              attaches each part to a bone. No image needed; your parts stay put.
            </div>
          ) : (
            <div className="hint hint-tip">
              💡 Best results: one character in a neutral <b>A- or T-pose</b>, facing forward,
              arms and legs <b>apart</b>, on a <b>plain or transparent</b> background. Dynamic
              action poses, overlapping limbs, and busy backgrounds give a rougher rig.
            </div>
          )}

          {!isScene && (
            <>
              <div className="row">
                <button className="mini" onClick={() => fileRef.current?.click()}>
                  {img ? 'Change image…' : 'Choose image…'}
                </button>
                {img && <span className="pmeta">{img.el.naturalWidth}×{img.el.naturalHeight}</span>}
                <input ref={fileRef} type="file" accept="image/*" hidden onClick={(e) => ((e.target as HTMLInputElement).value = '')} onChange={(e) => onFile(e.target.files?.[0])} />
              </div>
              {img && !sketchOn && (
                <div className="ai-rig-preview">
                  <img src={img.url} alt="character" />
                </div>
              )}
              {img && sketchOn && (
                <SkeletonSketch img={img.el} joints={sketchJoints} onChange={setSketchJoints} />
              )}
              {img && (
                <label className="onion-toggle">
                  <input type="checkbox" checked={sketchOn} onChange={(e) => setSketchOn(e.target.checked)} />
                  ✏️ Sketch the skeleton myself (most reliable — you place the joints)
                </label>
              )}
            </>
          )}

          <label className="field">
            <span>kind</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as Kind)}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
              {sceneSlotCount > 0 && <option value="scene">⚡ Parts already in the scene</option>}
            </select>
          </label>
          {!isScene && !sketchOn && (
            <label className="field">
              <span>detail</span>
              <select value={detail} onChange={(e) => setDetail(e.target.value as RigDetail)}>
                {DETAILS.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
            </label>
          )}

          <ApiKeyField value={apiKey} onChange={setApiKey} remember={remember} onRememberChange={changeRemember} />
          <label className="field">
            <span>model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </label>
          <label className="onion-toggle">
            <input type="checkbox" checked={useThink} disabled={!modelInfo.canThink} onChange={(e) => setThinking(e.target.checked)} />
            Higher quality (thinking) {modelInfo.canThink ? '' : '— n/a'}
          </label>
          {!isScene && (
            <>
              <label className="onion-toggle">
                <input type="checkbox" checked={autoWeight} onChange={(e) => setAutoWeight(e.target.checked)} />
                Auto mesh + weight parts (soft skin — off = rigid, poses cleaner)
              </label>
              <label className="onion-toggle">
                <input type="checkbox" checked={cleanEdges} onChange={(e) => setCleanEdges(e.target.checked)} />
                Clean up edges (trim margins, drop solid background)
              </label>
            </>
          )}
          <div className="ai-cost">
            Estimated cost: <b>{fmt(cost.low)}–{fmt(cost.high)}</b> per rig
            <span className="ai-cost-note">
              {isScene ? ' · text-only · billed to your key' : ' · includes the image · billed to your key'}
            </span>
          </div>

          <div className="export-actions">
            <button onClick={close}>Close</button>
            <button
              className="accent on"
              disabled={
                busy ||
                !apiKey.trim() ||
                (isScene ? sceneSlotCount === 0 : !img || (sketchOn && sketchJoints.length < 2))
              }
              onClick={run}
            >
              {busy ? 'Rigging…' : isScene ? '⚡ Rig the scene' : usingSketch ? '✂ Slice onto my skeleton' : '✨ Rig it'}
            </button>
          </div>
          {status && <div className="export-status">{status}</div>}
        </div>
      </div>
    </div>
  )
}
