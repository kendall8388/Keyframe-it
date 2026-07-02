import { useState } from 'react'
import { useStore } from '../store'
import { AI_MODELS, estimateCost, SYMBOL_PACK } from '../aiConfig'
import type { AnimSpec } from '../ai'
import { loadApiKey, apiKeyRemembered, saveApiKey } from '../apiKey'
import { ApiKeyField } from './ApiKeyField'

const MODEL_STORAGE = 'spine-studio:ai-model'

const fmt = (v: number) => (v < 0.01 ? '<$0.01' : '$' + v.toFixed(2))

const EXAMPLES = ['wave hello', 'idle breathing', 'jump', 'big stretch', 'nod yes', 'walk cycle']

export function AiModal() {
  const open = useStore((s) => s.aiOpen)
  const close = () => useStore.getState().setAiOpen(false)
  const doc = useStore((s) => s.doc)
  const importAnimation = useStore((s) => s.importAnimation)

  const [apiKey, setApiKey] = useState(loadApiKey)
  const [remember, setRemember] = useState(apiKeyRemembered)
  const [mode, setMode] = useState<'single' | 'pack'>('single')
  const [desc, setDesc] = useState('')
  const [model, setModel] = useState(() => localStorage.getItem(MODEL_STORAGE) ?? AI_MODELS[0].id)
  const [thinking, setThinking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  // last successful single generation — enables conversational refinement ("make it bouncier")
  const [lastGen, setLastGen] = useState<{ desc: string; spec: AnimSpec; animId: string } | null>(null)
  const [refineText, setRefineText] = useState('')

  if (!open) return null

  const hasRig = doc.bones.length > 1
  const modelInfo = AI_MODELS.find((m) => m.id === model) ?? AI_MODELS[0]
  const useThink = thinking && modelInfo.canThink
  const one = estimateCost(model, thinking)
  const cost = mode === 'pack'
    ? { low: one.low * SYMBOL_PACK.length, high: one.high * SYMBOL_PACK.length }
    : one

  // Convert a generated spec into a doc animation, apply autosway springs, return bones moved
  // and the imported clip's id (so a refinement can replace it). ai.ts (and the Anthropic SDK it
  // pulls in) is dynamic-imported so it stays out of the main bundle until the user generates.
  const applySpec = async (spec: AnimSpec): Promise<{ moved: number; animId: string | null }> => {
    const { specToAnimation, springsFromSpec } = await import('../ai')
    const anim = specToAnimation(spec, doc)
    const moved = Object.keys(anim.tracks).length
    if (moved === 0) return { moved: 0, animId: null }
    importAnimation(anim)
    const springs = springsFromSpec(spec, doc)
    if (springs.length) {
      const st = useStore.getState()
      springs.forEach((s) => st.setBoneSpring(s.boneId, s.spring))
      st.setWind({}) // ensure global wind exists so the springs visibly sway
    }
    return { moved, animId: anim.id }
  }

  const saveKey = () => {
    saveApiKey(apiKey, remember)
    localStorage.setItem(MODEL_STORAGE, model)
  }
  const changeRemember = (b: boolean) => { setRemember(b); saveApiKey(apiKey, b) }

  const run = async () => {
    if (!apiKey.trim() || !desc.trim()) return
    saveKey()
    setBusy(true)
    setLastGen(null)
    setStatus(useThink ? 'Generating animation… (this can take 10–30s)' : 'Generating animation…')
    try {
      const { generateAnimation } = await import('../ai')
      const spec = await generateAnimation(apiKey.trim(), doc, desc.trim(), { model, thinking })
      const { moved, animId } = await applySpec(spec)
      if (moved === 0) throw new Error('The model returned no usable keyframes — try rephrasing.')
      useStore.getState().setPlaying(true)
      if (animId) setLastGen({ desc: desc.trim(), spec, animId })
      setStatus(`Created “${spec.name}” — ${moved} bones animated. Playing now. Not quite right? Refine it below.`)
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

  const runRefine = async () => {
    if (!apiKey.trim() || !lastGen || !refineText.trim()) return
    setBusy(true)
    setStatus(useThink ? 'Refining… (this can take 10–30s)' : 'Refining…')
    try {
      const { refineAnimation } = await import('../ai')
      const spec = await refineAnimation(
        apiKey.trim(), doc,
        { description: lastGen.desc, spec: lastGen.spec },
        refineText.trim(), { model, thinking },
      )
      // the refined clip REPLACES the previous generation
      useStore.getState().deleteAnimation(lastGen.animId)
      const { moved, animId } = await applySpec(spec)
      if (moved === 0) throw new Error('The refinement returned no usable keyframes — try rewording.')
      useStore.getState().setPlaying(true)
      if (animId) setLastGen({ desc: lastGen.desc, spec, animId })
      setRefineText('')
      setStatus(`Refined “${spec.name}” — playing now. Refine again, or close when happy.`)
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setStatus(/401|api key|authentication/i.test(msg) ? 'Invalid API key. Check it and try again.' : 'Refine failed: ' + msg)
    } finally {
      setBusy(false)
    }
  }

  const runPack = async () => {
    if (!apiKey.trim()) return
    saveKey()
    setBusy(true)
    setLastGen(null)
    const total = SYMBOL_PACK.length
    setStatus(`Generating symbol pack… 0/${total}`)
    try {
      const { generateAnimationPack } = await import('../ai')
      const results = await generateAnimationPack(
        apiKey.trim(),
        doc,
        { model, thinking },
        (done, tot, label) => setStatus(
          done >= tot
            ? `Finishing up… ${done}/${tot}`
            : `Generating ${label}… ${done}/${tot} done` + (useThink ? ' (the rest run in parallel)' : ''),
        ),
      )
      let made = 0
      const failed: string[] = []
      for (const r of results) {
        if (r.spec && (await applySpec(r.spec)).moved > 0) made++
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

          <ApiKeyField value={apiKey} onChange={setApiKey} remember={remember} onRememberChange={changeRemember} />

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
          {mode === 'single' && lastGen && doc.animations.some((a) => a.id === lastGen.animId) && (
            <div className="ai-refine" title="Adjust the last generated clip conversationally — the refined version replaces it">
              <input
                placeholder='↻ Refine it… e.g. "bouncier", "slower settle", "less head movement"'
                value={refineText}
                onChange={(e) => setRefineText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !busy && refineText.trim()) runRefine() }}
                disabled={busy}
              />
              <button className="mini accent" disabled={busy || !refineText.trim()} onClick={runRefine}>
                {busy ? '…' : '↻ Refine'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
