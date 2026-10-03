import { useState } from 'react'
import { useStore } from '../store'
import { trackEvent } from '../metrics'

const SITE = 'https://www.keyframe.it.com'

// The whole pitch in one paste: where the app is, where the docs are, how to start.
const AGENT_PROMPT = `I'm using Keyframe.it, a browser editor for 2D skeletal animation (game sprites), at ${SITE} — open it in your browser.

It has an MCP connector (keyframe-mcp) and a browser scripting API. Read ${SITE}/llms.txt first. With MCP, start with keyframe_open and keyframe_methods. With the browser API, await keyframe.ready(), then read keyframe.help() and keyframe.recipes(). Build complete clips with buildAnimation, review a contact sheet and animation checks, then export the editable project and show me the result with keyframe_open_result. For 3D models, MeshForge at ${SITE}/meshforge has meshforge_* tools (window.meshforge in the page): rig a model, add prop bones, animate from keyframe specs and judge them with contact sheets.

My task: `

// One-liner for MCP clients — the published connector (npmjs.com/package/keyframe-mcp)
// drives the editor in a dedicated, persistent Chrome profile.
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
          export — through documented tools, recipes and validation.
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
            It uses a dedicated Chrome profile that keeps your agent's projects between sessions.
            Rendered frames come back as images, so it can see what it's animating.{' '}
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
            . Ask the agent to open the finished result so you can continue editing in its Chrome
            window. To move it into your usual browser, ask for the editable project JSON and import
            it here. The connector's saved projects are separate from this tab's projects.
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
