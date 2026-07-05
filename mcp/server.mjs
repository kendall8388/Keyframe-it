#!/usr/bin/env node
// keyframe-mcp — MCP server that drives the Keyframe.it editor through its window.keyframe
// scripting API. Launches the user's installed Chrome (playwright-core `channel: 'chrome'`,
// no browser download) and proxies API calls as tools. Results carrying an image data URL
// (renderFrame, renderClip, getAssetPng) come back as real MCP image content, so the model
// SEES the art, not a base64 wall.
//
// Env: KEYFRAME_URL (default https://www.keyframe.it.com/), KEYFRAME_HEADLESS=0 to watch.
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { chromium } from 'playwright-core'

const DEFAULT_URL = process.env.KEYFRAME_URL || 'https://www.keyframe.it.com/'
let browser = null
let page = null

async function ensurePage(url) {
  if (page && !page.isClosed()) return page
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: process.env.KEYFRAME_HEADLESS !== '0',
    })
  }
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url || DEFAULT_URL, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!globalThis.keyframe, undefined, { timeout: 30000 })
  return page
}

const text = (s) => ({ content: [{ type: 'text', text: typeof s === 'string' ? s : JSON.stringify(s, null, 1) }] })

/** JSON result → MCP content; a data-URL image field becomes real image content. */
function toContent(result) {
  if (result && typeof result === 'object' && typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/')) {
    const m = result.dataUrl.match(/^data:(image\/[a-z+]+);base64,(.*)$/s)
    if (m) {
      const { dataUrl, ...rest } = result
      return {
        content: [
          { type: 'image', mimeType: m[1], data: m[2] },
          { type: 'text', text: JSON.stringify({ ...rest, dataUrl: `(shown above, ${Math.round(m[2].length / 1366)}kB)` }, null, 1) },
        ],
      }
    }
  }
  return text(result)
}

const TOOLS = [
  {
    name: 'keyframe_open',
    description:
      'Open the Keyframe.it editor (launches Chrome on first use; reuses the tab afterwards). Optional url overrides the default (e.g. a local dev server). Returns the editor overview. Call this first.',
    inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'editor URL (default: keyframe.it.com or $KEYFRAME_URL)' } } },
  },
  {
    name: 'keyframe_methods',
    description: 'List every window.keyframe API method with a one-line description. Call once after keyframe_open, before other calls.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'keyframe_call',
    description:
      "Call a window.keyframe API method by name, e.g. {method: 'getState'} or {method: 'poseBone', args: ['armL', {rotation: 20}]}. Results that contain an image (renderFrame, renderClip, getAssetPng) are returned as an actual image. Read keyframe_methods (and the matching recipes() entry for multi-step tasks) first.",
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'API method name, e.g. getState, applyPose, renderFrame' },
        args: { type: 'array', description: 'positional arguments for the method (JSON values)' },
      },
      required: ['method'],
    },
  },
  {
    name: 'keyframe_screenshot',
    description: 'Screenshot the whole editor UI (rarely needed — prefer keyframe_call renderFrame/getAssetPng for art, getState for data).',
    inputSchema: { type: 'object', properties: {} },
  },
]

const server = new Server({ name: 'keyframe-mcp', version: '0.1.0' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params
  try {
    if (name === 'keyframe_open') {
      const p = await ensurePage(args.url)
      const overview = await p.evaluate(() => globalThis.keyframe.describe())
      return text(overview)
    }
    if (name === 'keyframe_methods') {
      const p = await ensurePage()
      return text(await p.evaluate(() => globalThis.keyframe.help()))
    }
    if (name === 'keyframe_call') {
      const p = await ensurePage()
      const result = await p.evaluate(async ({ method, callArgs }) => {
        const fn = globalThis.keyframe?.[method]
        if (typeof fn !== 'function') {
          return { ok: false, error: `no method "${method}" — see keyframe_methods` }
        }
        try {
          const r = await fn.apply(globalThis.keyframe, callArgs)
          return r === undefined ? { ok: true } : r
        } catch (e) {
          return { ok: false, error: String(e?.message ?? e) }
        }
      }, { method: args.method, callArgs: Array.isArray(args.args) ? args.args : [] })
      return toContent(result)
    }
    if (name === 'keyframe_screenshot') {
      const p = await ensurePage()
      const buf = await p.screenshot({ type: 'png' })
      return { content: [{ type: 'image', mimeType: 'image/png', data: buf.toString('base64') }] }
    }
    return { ...text(`unknown tool "${name}"`), isError: true }
  } catch (e) {
    return { ...text(`error: ${String(e?.message ?? e)}`), isError: true }
  }
})

process.on('SIGINT', async () => {
  await browser?.close().catch(() => {})
  process.exit(0)
})

await server.connect(new StdioServerTransport())
