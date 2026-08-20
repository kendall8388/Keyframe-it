import { useState } from 'react'
import { useStore } from '../store'
import { trackEvent } from '../metrics'

const SITE = 'https://www.keyframe.it.com'

// The whole pitch in one paste: where the app is, where the docs are, how to start.
const AGENT_PROMPT = `I'm using Keyframe.it, a browser editor for 2D skeletal animation (game sprites), at ${SITE} — open it in your browser.

It has a scripting API built for AI agents: run \`window.keyframe\` methods in the page console. Read ${SITE}/llms.txt first — it documents every method. Then call keyframe.help() for the live overview and keyframe.recipes() for step-by-step flows (slice a sheet, rig a character, mesh + weights, idle loops, walk cycles, FX).

My task: `

// One-liner for MCP clients — the published connector (npmjs.com/package/keyframe-mcp)
// drives this editor in the user's own Chrome and exposes the scripting API as tools.
const MCP_INSTALL = 'claude mcp add keyframe -- npx -y keyframe-mcp'

export function UseWithAiModal() {
  const open = useStore((s) => s.useWithAiOpen)
  const close = () => useStore.getState().setUseWithAiOpen(false)
  const [copied, setCopied] = useState(false)
  const [copiedMcp, setCopiedMcp] = useState(false)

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

  const copyMcp = async () => {
    try {
      await navigator.clipboard.writeText(MCP_INSTALL)
      setCopiedMcp(true)
      setTimeout(() => setCopiedMcp(false), 1600)
      trackEvent('ai_mcp_copied')
    } catch {
      // clipboard denied — the command is selectable above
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
          <div className="uam-step-title">1 · Easiest: install the MCP server</div>
          <p>
            For Claude Code, Claude Desktop, Cursor — anything that speaks{' '}
            <a href="https://modelcontextprotocol.io" target="_blank" rel="noreferrer">MCP</a>. One line,
            no clone:
          </p>
          <pre className="uam-prompt">{MCP_INSTALL}</pre>
          <button onClick={copyMcp}>{copiedMcp ? '✓ Copied' : '📋 Copy command'}</button>
          <p className="uam-note">
            It opens this editor in your Chrome and hands your agent the whole API as tools — rendered
            frames come back as real images, so it can see what it's animating.{' '}
            <a href="https://www.npmjs.com/package/keyframe-mcp" target="_blank" rel="noreferrer" onClick={() => trackEvent('ai_mcp_npm_opened')}>
              keyframe-mcp on npm
            </a>
          </p>
        </div>

        <div className="uam-step">
          <div className="uam-step-title">2 · Or just paste this into any browser-driving agent</div>
          <pre className="uam-prompt">{AGENT_PROMPT}<i>describe what you want rigged or animated…</i></pre>
          <button className="accent" onClick={copyPrompt}>{copied ? '✓ Copied' : '📋 Copy prompt'}</button>
        </div>

        <div className="uam-step">
          <div className="uam-step-title">3 · It reads the docs and drives the editor</div>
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
          No agent handy? <b>✨ AI Rig</b> and <b>✨ AI Animate</b> are right here in this menu
          (they use your own Anthropic API key), and the slot-symbol starters on the start screen
          arrive with idle, land, anticipation and win clips already keyed.
        </p>
      </div>
    </div>
  )
}
