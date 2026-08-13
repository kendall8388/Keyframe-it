import { useState } from 'react'
import { useStore } from '../store'
import { trackEvent } from '../metrics'

const SITE = 'https://www.keyframe.it.com'

// The whole pitch in one paste: where the app is, where the docs are, how to start.
const AGENT_PROMPT = `I'm using Keyframe.it, a browser editor for 2D skeletal animation (game sprites), at ${SITE} — open it in your browser.

It has a scripting API built for AI agents: run \`window.keyframe\` methods in the page console. Read ${SITE}/llms.txt first — it documents every method. Then call keyframe.help() for the live overview and keyframe.recipes() for step-by-step flows (slice a sheet, rig a character, mesh + weights, idle loops, walk cycles, FX).

My task: `

export function UseWithAiModal() {
  const open = useStore((s) => s.useWithAiOpen)
  const close = () => useStore.getState().setUseWithAiOpen(false)
  const [copied, setCopied] = useState(false)

  if (!open) return null

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AGENT_PROMPT)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
      trackEvent('ai_prompt_copied')
    } catch {
      // clipboard denied — the prompt is selectable below
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal use-ai-modal">
        <div className="modal-head">
          <b>🤖 Use Keyframe.it with your AI</b>
          <button className="modal-x" onClick={close}>✕</button>
        </div>

        <p className="uam-lead">
          This editor is <b>agent-ready</b>: any AI that can drive a browser (Claude Code, Claude
          Desktop, Cursor…) can slice sheets, rig bones, weight meshes, keyframe animation and
          export — through a scripting API with 150+ documented methods, recipes and validation.
        </p>

        <div className="uam-step">
          <div className="uam-step-title">1 · Paste this into your agent</div>
          <pre className="uam-prompt">{AGENT_PROMPT}<i>describe what you want rigged or animated…</i></pre>
          <button className="accent" onClick={copyPrompt}>{copied ? '✓ Copied' : '📋 Copy prompt'}</button>
        </div>

        <div className="uam-step">
          <div className="uam-step-title">2 · It reads the docs and drives the editor</div>
          <p>
            The full API reference lives at{' '}
            <a href="/llms.txt" target="_blank" rel="noreferrer" onClick={() => trackEvent('ai_llms_opened')}>
              {SITE.replace('https://', '')}/llms.txt
            </a>
            . Your agent works in this very tab — you watch it pose, key and play in real time, and
            you can undo anything it does (it gets checkpoints, too).
          </p>
        </div>

        <p className="uam-foot">
          Exploring by hand? Open the DevTools console and run <code>keyframe.help()</code>.
          No agent handy? Everything here is doable directly in the editor — and the slot-symbol
          starters on the start screen come with idle, land, anticipation and win clips already
          keyed.
        </p>
      </div>
    </div>
  )
}
