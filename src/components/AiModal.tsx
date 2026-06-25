import { useState } from 'react'
import { useStore } from '../store'
import { AI_MODELS, estimateCost, generateAnimation, specToAnimation, springsFromSpec } from '../ai'

const KEY_STORAGE = 'spine-studio:anthropic-key'
const MODEL_STORAGE = 'spine-studio:ai-model'

const fmt = (v: number) => (v < 0.01 ? '<$0.01' : '$' + v.toFixed(2))

const EXAMPLES = ['wave hello', 'idle breathing', 'jump', 'big stretch', 'nod yes', 'walk cycle']

export function AiModal() {
  const open = useStore((s) => s.aiOpen)
  const close = () => useStore.getState().setAiOpen(false)
  const doc = useStore((s) => s.doc)
  const importAnimation = useStore((s) => s.importAnimation)

  const [apiKey, setApiKey] = useState(() => localStorage.getItem(KEY_STORAGE) ?? '')
  const [desc, setDesc] = useState('')
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_STORAGE) ?? AI_MODELS[0].id)
  const [thinking, setThinking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  if (!open) return null

  const hasRig = doc.bones.length > 1
  const modelInfo = AI_MODELS.find((m) => m.id === model) ?? AI_MODELS[0]
  const useThink = thinking && modelInfo.canThink
  const cost = estimateCost(model, thinking)

  const run = async () => {
    if (!apiKey.trim() || !desc.trim()) return
    localStorage.setItem(KEY_STORAGE, apiKey.trim())
    localStorage.setItem(MODEL_STORAGE, model)
    setBusy(true)
    setStatus(useThink ? 'Generating animation… (this can take 10–30s)' : 'Generating animation…')
    try {
      const spec = await generateAnimation(apiKey.trim(), doc, desc.trim(), { model, thinking })
      const anim = specToAnimation(spec, doc)
      const moved = Object.keys(anim.tracks).length
      if (moved === 0) throw new Error('The model returned no usable keyframes — try rephrasing.')
      importAnimation(anim)
      // autosway: apply any springs the model assigned to secondary bones
      const springs = springsFromSpec(spec, doc)
      if (springs.length) {
        const st = useStore.getState()
        springs.forEach((s) => st.setBoneSpring(s.boneId, s.spring))
        st.setWind({}) // ensure global wind exists so the springs visibly sway
      }
      useStore.getState().setPlaying(true)
      setStatus(`Created “${anim.name}” — ${moved} bones animated${springs.length ? `, ${springs.length} with autosway` : ''}. Playing now.`)
      setTimeout(close, 1200)
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setStatus(
        /401|api key|authentication/i.test(msg)
          ? 'Invalid API key. Check it and try again.'
          : 'Failed: ' + msg,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal ai-modal">
        <div className="modal-head">
          <span>✨ AI animate</span>
          <button className="ob-x" onClick={close}>✕</button>
        </div>
        <div className="ai-body">
          {!hasRig && (
            <div className="hint">Build or load a rig first (try 🧍 Idle Template), then describe a motion.</div>
          )}
          <label className="field">
            <span>API key</span>
            <input
              type="password"
              placeholder="sk-ant-…"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </label>
          <div className="hint">
            Your Anthropic API key is stored only in this browser and used to call Claude directly.
            Get one at <b>console.anthropic.com</b>.
          </div>

          <label className="field" style={{ alignItems: 'flex-start' }}>
            <span>describe</span>
            <textarea
              rows={2}
              placeholder="e.g. wave hello, then drop the arm"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </label>
          <div className="ai-examples">
            {EXAMPLES.map((ex) => (
              <button key={ex} className="mini" onClick={() => setDesc(ex)}>
                {ex}
              </button>
            ))}
          </div>

          <label className="field">
            <span>model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="onion-toggle" title={modelInfo.canThink ? 'Adaptive thinking — better motion, costs more' : 'This model does not support the thinking boost'}>
            <input
              type="checkbox"
              checked={useThink}
              disabled={!modelInfo.canThink}
              onChange={(e) => setThinking(e.target.checked)}
            />
            Higher quality (thinking) {modelInfo.canThink ? '' : '— n/a for this model'}
          </label>
          <div className="ai-cost">
            Estimated cost: <b>{fmt(cost.low)}–{fmt(cost.high)}</b> per generation
            <span className="ai-cost-note"> · billed to your Anthropic key</span>
          </div>

          <div className="export-actions">
            <button onClick={close}>Close</button>
            <button
              className="accent on"
              disabled={busy || !apiKey.trim() || !desc.trim() || !hasRig}
              onClick={run}
            >
              {busy ? 'Generating…' : '✨ Generate'}
            </button>
          </div>
          {status && <div className="export-status">{status}</div>}
        </div>
      </div>
    </div>
  )
}
