import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ToolRunner, toContent } from './runner.mjs'
import { EditorSession, editorUrl } from './session.mjs'
import { advertisedTools } from './tools.mjs'
import { createServer } from './server.mjs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

function fakeSession() {
  const calls = []
  return { calls, revision: 0, saved: 0, async open() { calls.push('open'); return {} }, async save() { this.saved++ }, async invoke(method, args) {
    calls.push(method)
    if (method === 'sessionInfo') return { projectId: 'p', revision: this.revision }
    if (method === 'buildAnimation') { await new Promise(r => setTimeout(r, 10)); this.revision++; return { ok: true } }
    if (method === 'bad') return { ok: false, error: 'missing bone' }
    return { ok: true, method, args }
  } }
}
test('18 tools advertise strict input schemas and reject bad requests before browser use', async () => {
  assert.equal(advertisedTools.length, 18)
  const session = fakeSession(), runner = new ToolRunner(session)
  const result = await runner.call('keyframe_build_animation', { spec: { name: 'idle', duration: -2, poses: [] } })
  assert.equal(result.isError, true); assert.equal(session.calls.length, 0)
  assert.equal((await runner.call('made_up', {})).isError, true)
})
test('serializes requests and saves each mutation', async () => {
  const session = fakeSession(), runner = new ToolRunner(session)
  const args = { spec: { name: 'idle', duration: 2, poses: [{ time: 0, bones: { root: { x: 2 } } }] } }
  await Promise.all([runner.call('keyframe_build_animation', args), runner.call('keyframe_build_animation', args)])
  assert.equal(session.saved, 2)
  assert.deepEqual(session.calls, ['open', 'sessionInfo', 'buildAnimation', 'sessionInfo', 'open', 'sessionInfo', 'buildAnimation', 'sessionInfo'])
})
test('API errors and persistence failures are MCP errors with useful recovery', async () => {
  const session = fakeSession(), runner = new ToolRunner(session)
  assert.equal((await runner.call('keyframe_call', { method: 'bad' })).isError, true)
  session.save = async () => { throw new Error('quota') }
  const result = await runner.call('keyframe_call', { method: 'buildAnimation' })
  assert.equal(result.isError, true); assert.equal(result.structuredContent.applied, true)
  assert.match(result.structuredContent.error, /keyframe_save/)
  assert.equal(toContent({ ok: true, dataUrl: 'data:image/png;base64,YQ==' }).content[0].type, 'image')
})
test('exports bytes to a local file and only exposes registered resources', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'keyframe-mcp-test-'))
  try {
    const runner = new ToolRunner(fakeSession(), folder)
    const result = await runner.writeArtifact({ ok: true, projectId: 'p', artifact: { name: '../project.json', mimeType: 'application/json', dataUrl: 'data:application/json;base64,eyJhIjoxfQ==' } })
    assert.equal(await readFile(result.structuredContent.path, 'utf8'), '{"a":1}')
    assert.equal(result.content[1].type, 'resource_link')
    assert.equal(runner.resources().length, 1)
    assert.equal((await runner.readResource(result.structuredContent.uri)).contents[0].blob, 'eyJhIjoxfQ==')
    await assert.rejects(() => runner.readResource('file:///private'), /Unknown export/)
  } finally { await rm(folder, { recursive: true, force: true }) }
})
test('MCP client can discover named tools and receives protocol-valid errors', async () => {
  const { server } = createServer(fakeSession())
  const client = new Client({ name: 'test-client', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  try {
    assert.equal((await client.listTools()).tools.length, 18)
    assert.equal((await client.callTool({ name: 'keyframe_call', arguments: { method: 'bad' } })).isError, true)
  } finally { await client.close(); await server.close() }
})
test('persistent sessions wait for readiness and preserve profile through visible handoff', async () => {
  const launches = [], calls = []
  const chromium = { async launchPersistentContext(profile, options) {
    launches.push({ profile, options }); let closeHandler, current = 'about:blank'
    const page = { isClosed: () => false, url: () => current, async goto(url) { current = url }, async waitForFunction() {},
      async evaluate(_fn, { method }) { calls.push(method); return { ok: true, projectId: 'p' } }, async bringToFront() { calls.push('front') } }
    return { on(_event, cb) { closeHandler = cb }, pages: () => [], newPage: async () => page, async close() { closeHandler() } }
  } }
  const session = new EditorSession(chromium, { KEYFRAME_PROFILE_DIR: join(tmpdir(), 'kf-profile-test') })
  await session.open(); await session.handoff()
  assert.equal(launches.length, 2)
  assert.equal(launches[0].profile, launches[1].profile)
  assert.equal(launches[0].options.headless, true); assert.equal(launches[1].options.headless, false)
  assert.ok(calls.indexOf('ready') < calls.indexOf('saveProject'))
  assert.equal(calls.at(-1), 'front')
  await session.close()
  assert.throws(() => editorUrl('file:///private'))
  assert.throws(() => editorUrl('http://example.com'))
})
