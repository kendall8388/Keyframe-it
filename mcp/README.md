# keyframe-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude (Claude Code, Claude
Desktop, or any MCP client) rig and animate 2D characters in
[Keyframe.it](https://www.keyframe.it.com) — no browser extension needed.

It launches your installed Google Chrome, opens the editor, and proxies Keyframe.it's
`window.keyframe` scripting API as tools. Rendered frames, clips and assets come back
as **real images**, so the model sees the art it's working on.

## Requirements

- Node 18+
- Google Chrome installed (no browser download — it drives your Chrome)

## Setup

```bash
cd mcp
npm install
```

### Claude Code

```bash
claude mcp add keyframe -- node /absolute/path/to/Keyframe-it/mcp/server.mjs
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "keyframe": {
      "command": "node",
      "args": ["/absolute/path/to/Keyframe-it/mcp/server.mjs"]
    }
  }
}
```

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `KEYFRAME_URL` | `https://www.keyframe.it.com/` | Editor URL — set `http://localhost:5173` to drive a local dev build |
| `KEYFRAME_HEADLESS` | `1` | Set `0` to watch Claude work in a visible Chrome window |

## Tools

- **keyframe_open** `{url?}` — open the editor (call first); returns the overview
- **keyframe_methods** — list every scripting method with a one-liner
- **keyframe_call** `{method, args?}` — call any `window.keyframe` method; image results
  (renderFrame / renderClip / getAssetPng) return as images
- **keyframe_screenshot** — full editor UI screenshot (rarely needed)

The scripting surface itself is documented in the editor (`window.keyframe.help()`)
and at <https://www.keyframe.it.com/llms.txt>. For multi-step jobs, call
`keyframe_call {method: "recipes"}` first — the recipes encode the right order of
operations for slicing sheets, rigging, meshing, idle loops and walk cycles.
