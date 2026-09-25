import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ToolRunner, toContent, artDataUrl } from './runner.mjs'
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
test('36 tools advertise strict input schemas and reject bad requests before browser use', async () => {
  assert.equal(advertisedTools.length, 36)
  assert.ok(advertisedTools.every(t => !('target' in t) && !('method' in t)))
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
    assert.equal((await client.listTools()).tools.length, 36)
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

function fakePuppeteer() {
  const calls = [], saves = []
  return { calls, saves, dirty: false, async open() { calls.push('keyframe-open') }, async openPuppeteer() { calls.push('pp-open'); return { async screenshot() { return Buffer.from('png') } } },
    async savePuppeteer() { saves.push(this.dirty); this.dirty = false }, async puppeteerHandoff() { calls.push('handoff'); return { ok: true, visible: true } },
    async invokePuppeteer(method, args) {
      calls.push(method)
      if (method === 'createMove') this.dirty = true
      if (method === 'exportFile') return { ok: true, detail: '12 frames', artifact: { name: 'orc-idle.gif', mimeType: 'image/gif', dataUrl: 'data:image/gif;base64,R0lGOA==' } }
      if (method === 'renderContactSheet') return { ok: true, move: args[0].move, dataUrl: 'data:image/png;base64,iVBORw==' }
      if (method === 'bad') return { ok: false, error: 'Unknown move' }
      return { ok: true, method, args }
    } }
}
test('Sprite Puppeteer tools drive their own page, never the Keyframe editor, and save only after changes', async () => {
  const session = fakePuppeteer(), runner = new ToolRunner(session)
  const open = await runner.call('puppeteer_open', { sample: 'orc' })
  assert.deepEqual(open.structuredContent.args, ['orc']); assert.equal(open.structuredContent.handoffTool, 'puppeteer_open_result')
  assert.deepEqual((await runner.call('puppeteer_open', {})).structuredContent.method, 'getState')
  const view = await runner.call('puppeteer_set_view', { set: 'iso8', dir: 'S' })
  assert.deepEqual(view.structuredContent.args, [{ set: 'iso8', dir: 'S' }])
  await runner.call('puppeteer_create_move', { spec: { name: 'Kick', dur: 0.8, keys: [{ t: 0, pose: {} }, { t: 0.4, ease: 'snap', pose: { uarmR: -40 } }] } })
  assert.equal(session.calls.includes('keyframe-open'), false)
  assert.deepEqual(session.saves.slice(-1), [true])
  const sheet = await runner.call('puppeteer_contact_sheet', { move: 'walk' })
  assert.equal(sheet.content[0].type, 'image')
  assert.equal((await runner.call('puppeteer_call', { method: 'bad' })).isError, true)
  assert.equal((await runner.call('puppeteer_screenshot', {})).content[0].type, 'image')
  assert.equal((await runner.call('puppeteer_open_result', {})).structuredContent.visible, true)
})
test('Sprite Puppeteer schemas reject bad input before the browser is touched', async () => {
  const session = fakePuppeteer(), runner = new ToolRunner(session)
  for (const [name, args] of [['puppeteer_set_view', {}], ['puppeteer_set_view', { dir: 'UP' }], ['puppeteer_settings', { bg: 'lava' }], ['puppeteer_export', { format: 'mp4' }],
    ['puppeteer_create_move', { spec: { dur: 1, keys: [] } }], ['puppeteer_open', { sample: 'dragon' }], ['puppeteer_load_image', {}]])
    assert.equal((await runner.call(name, args)).isError, true, name)
  assert.deepEqual(session.calls, [])
})
test('Sprite Puppeteer exports become files, and art loads from disk as a data URL', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'keyframe-mcp-pp-'))
  try {
    const session = fakePuppeteer(), runner = new ToolRunner(session, folder)
    const gif = await runner.call('puppeteer_export', { format: 'gif', move: 'idle' })
    assert.equal(gif.content[1].type, 'resource_link'); assert.equal(gif.structuredContent.detail, '12 frames')
    assert.equal((await readFile(gif.structuredContent.path)).toString('base64'), 'R0lGOA==')
    const art = join(folder, 'hero.png'); await writeFile(art, Buffer.from([137, 80, 78, 71]))
    assert.equal(await artDataUrl(art), 'data:image/png;base64,iVBORw==')
    const loaded = await runner.call('puppeteer_load_image', { path: art })
    assert.equal(loaded.structuredContent.method, 'loadImage'); assert.deepEqual(loaded.structuredContent.args, ['data:image/png;base64,iVBORw==', { name: 'hero.png' }])
    const secret = join(folder, 'notes.txt'); await writeFile(secret, 'private')
    assert.equal((await runner.call('puppeteer_load_image', { path: secret })).isError, true)
  } finally { await rm(folder, { recursive: true, force: true }) }
})
test('one profile holds both pages; Sprite Puppeteer opens on the same site and saves only when dirty', async () => {
  const gotos = [], evals = []
  let dirty = true
  const makePage = () => { let current = 'about:blank'; return { isClosed: () => false, url: () => current, async goto(url) { gotos.push(url); current = url }, async waitForFunction() {},
    async evaluate(_fn, { global, method }) { evals.push(`${global}.${method}`); if (method === 'sessionInfo') return { ok: true, dirty }; if (method === 'saveProject') { dirty = false; return { ok: true, projectId: 'p1' } } return { ok: true } },
    async bringToFront() {} } }
  const chromium = { async launchPersistentContext() { let closeHandler; return { on(_e, cb) { closeHandler = cb }, pages: () => [], newPage: async () => makePage(), async close() { closeHandler() } } } }
  const session = new EditorSession(chromium, { KEYFRAME_URL: 'http://localhost:5173/', KEYFRAME_PROFILE_DIR: join(tmpdir(), 'kf-pp-profile') })
  await session.openPuppeteer()
  assert.equal(gotos[0], 'http://localhost:5173/sprite-puppeteer')
  assert.ok(evals.includes('spritePuppeteer.ready'))
  await session.savePuppeteer(); await session.savePuppeteer()
  assert.equal(evals.filter(e => e === 'spritePuppeteer.saveProject').length, 1)
  await session.close()
})
