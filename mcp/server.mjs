#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { EditorSession } from './session.mjs'
import { ToolRunner } from './runner.mjs'
import { advertisedTools } from './tools.mjs'

export function createServer(session = new EditorSession(chromium)) {
  const runner = new ToolRunner(session)
  const server = new Server({ name: 'keyframe-mcp', version: '0.8.0' }, { capabilities: { tools: {}, resources: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: advertisedTools }))
  server.setRequestHandler(CallToolRequestSchema, req => runner.call(req.params.name, req.params.arguments ?? {}))
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: runner.resources() }))
  server.setRequestHandler(ReadResourceRequestSchema, req => runner.readResource(req.params.uri))
  return { server, runner, session }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, runner, session } = createServer()
  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    try { await runner.pending; await session.close() }
    catch (e) { console.error(`Could not save/close Keyframe: ${e.message}`) }
    finally { await server.close(); process.exit(0) }
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.stdin.on('end', shutdown)
  await server.connect(new StdioServerTransport())
}
