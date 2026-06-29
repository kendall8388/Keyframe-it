import { useState } from 'react'
import { useStore } from '../store'
import {
  AI_MODELS,
  estimateCost,
  generateAnimation,
  generateAnimationPack,
  specToAnimation,
  springsFromSpec,
  SYMBOL_PACK,
} from '../ai'
import type { AnimSpec } from '../ai'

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
  const [mode, setMode] = useState<'single' | 'pack'>('single')
  const [desc, setDesc] = useState('')
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_STORAGE) ?? AI_MODELS[0].id)
  const [thinking, setThinking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  if (!open) return null

  const hasRig = doc.bones.length > 1
  const modelInfo = AI_MODELS.find((m) => m.id === model) ?? AI_MODELS[0]
  const useThink = thinking && modelInfo.canThink
  const one = estimateCost(model, thinking)
  const cost = mode === 'pack'
    ? { low: one.low * SYMBOL_PACK.length, high: one.high * SYMBOL_PACK.length }
    : one

  // Convert a generated spec into a doc animation, apply autosway springs, return bones moved.
  const applySpec = (spec: AnimSpec): number => {
    const anim = specToAnimation(spec, doc)
    const moved = Object.keys(anim.tracks).length
    if (moved === 0) return 0
    importAnimation(anim)
    const springs = springsFromSpec(spec, doc)
    if (springs.length) {
      const st = useStore.getState()
      springs.forEach((s) => st.setBoneSpring(s.boneId, s.spring))
      st.setWind({}) // ensure global wind exists so the springs visibly sway
    }
    return moved
  }

  const saveKey = () => {
    localStorage.setItem(KEY_STORAGE, apiKey.trim())
    localStorage.setItem(MODEL_STORAGE, model)
  }

  const run = async () => {
    if (!apiKey.trim() || !desc.trim()) return
    saveKey()
    setBusy(true)
    setStatus(useThink ? 'Generating animation… (this can take 10–30s)' : 'Generating animation…')
    try {
      const spec = await generateAnimation(apiKey.trim(), doc, desc.trim(), { model, thinking })
      const moved = applySpec(spec)
      if (moved === 0) throw new Error('The model returned no usable keyframes — try rephrasing.')
      useStore.getState().setPlaying(true)
      setStatus(`Created “${spec.name}” — ${moved} bones animated. Playing now.`)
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

  const runPack = async () => {
    if (!apiKey.trim()) return
    saveKey()
    setBusy(true)
    const total = SYMBOL_PACK.length
    setStatus(`Generating symbol pack… 0/${total}`)
    try {
      const results = await generateAnimationPack(
        apiKey.trim(),
        doc,
        { model, thinking },
        (name, i) => setStatus(`Generating “${name}”… ${i + 1}/${total}` + (useThink ? ' (10–30s each)' : '')),
      )
      let made = 0
      const failed: string[] = []
      for (const r of results) {
        if (r.spec && applySpec(r.spec) > 0) made++
        else failed.push(r.name + (r.error ? ` (${r.error})` : ''))
      }
      if (made === 0) throw new Error('No clips were generated — ' + (failed[0] ?? 'try again') + '.')
      useStore.getState().setPlaying(true)
      setStatus(
        `Created ${made}/${total} clips: ${results.filter((r) => r.spec).map((r) => r.name).join(', ')}.` +
          (failed.length ? ` Failed: ${failed.join('; ')}.` : ' Playing now.'),
      )
      if (!failed.length) setTimeout(close, 1600)
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setStatus(/401|api key|authentication/i.test(msg) ? 'Invalid API key. Check it and try again.' : 'Failed: ' + msg)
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

          <div className="ai-mode-tabs">
            <button className={mode === 'single' ? 'on' : ''} onClick={() => setMode('single')}>Single clip</button>
            <button className={mode === 'pack' ? 'on' : ''} onClick={() => setMode('pack')}>🎰 Symbol pack</button>
          </div>
          {mode === 'pack' && (
            <div className="hint hint-tip">
              Generates the full slot-symbol set — <b>{SYMBOL_PACK.map((c) => c.name).join(', ')}</b> — in one go,
              tuned for game symbols (idle loops, win pops, drop lands, destroy fades out to nothing). Each is added as
              its own clip you can refine.
            </div>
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

          {mode === 'single' && (
            <>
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
            </>
          )}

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
            Estimated cost: <b>{fmt(cost.low)}–{fmt(cost.high)}</b>
            {mode === 'pack' ? ` for all ${SYMBOL_PACK.length} clips` : ' per generation'}
            <span className="ai-cost-note"> · billed to your Anthropic key</span>
          </div>

          <div className="export-actions">
            <button onClick={close}>Close</button>
            <button
              className="accent on"
              disabled={busy || !apiKey.trim() || !hasRig || (mode === 'single' && !desc.trim())}
              onClick={mode === 'pack' ? runPack : run}
            >
              {busy ? 'Generating…' : mode === 'pack' ? `🎰 Generate pack (${SYMBOL_PACK.length})` : '✨ Generate'}
            </button>
          </div>
          {status && <div className="export-status">{status}</div>}
        </div>
      </div>
    </div>
  )
}
