import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ToolRunner, toContent, artDataUrl, glbDataUrl } from './runner.mjs'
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
test('PixelForge validates edits and returns a sheet and metadata', async () => {
  const dir = await mkdtemp(join(tmpdir(),'pixel-test-'))
  const calls = []
  const runner = new ToolRunner({openPixelforge: async()=>{}, invokePixelforge:async (method,args)=>{
    calls.push(method)
    if (method==='exportFile') return {name:'art.png',dataUrl:'data:image/png;base64,YWJj',json:{frames:[{duration:220}]}}
    return {ok:true}
  }},dir)
  try {
    assert.ok((await runner.call('pixelforge_frame',{index:0,delay:-1})).isError)
    await runner.call('pixelforge_frame',{index:0,delay:220})
    assert.deepEqual(calls,['editFrame','saveProject'])
    const {structuredContent: files} = await runner.call('pixelforge_export',{kind:'sheet'})
    assert.equal(JSON.parse(await readFile(files.jsonPath)).frames[0].duration,220)
  } finally { await rm(dir,{recursive:true,force:true}) }
})

test('80 tools advertise strict input schemas and reject bad requests before browser use', async () => {
  assert.equal(advertisedTools.length, 80)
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
    assert.equal((await client.listTools()).tools.length, 80)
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

function fakeMeshforge() {
  const calls = [], saves = []
  return { calls, saves, dirty: false, async open() { calls.push('keyframe-open') }, async openPuppeteer() { calls.push('pp-open') },
    async openMeshforge() { calls.push('mf-open'); return { async screenshot() { return Buffer.from('png') } } },
    async saveMeshforge() { saves.push(this.dirty); this.dirty = false }, async meshforgeHandoff() { calls.push('handoff'); return { ok: true, visible: true } },
    async invokeMeshforge(method, args) {
      calls.push(method)
      if (method === 'sessionInfo') return { ok: true, dirty: this.dirty }
      if (method === 'buildAnimation' || method === 'bindRig' || method === 'addProp') this.dirty = true
      if (method === 'saveProject') { this.dirty = false; return { ok: true, model: { id: 'abc123abc123' } } }
      if (method === 'exportFile') return { ok: true, detail: { animations: ['idle'] }, artifact: { name: 'orc.glb', mimeType: 'model/gltf-binary', dataUrl: 'data:model/gltf-binary;base64,Z2xURg==' } }
      if (method === 'renderContactSheet' || method === 'renderRig') return { ok: true, dataUrl: 'data:image/png;base64,iVBORw==' }
      if (method === 'bad') return { ok: false, error: 'Unknown animation' }
      return { ok: true, method, args }
    } }
}
test('MeshForge tools drive their own page, report unsaved changes and save only when asked', async () => {
  const session = fakeMeshforge(), runner = new ToolRunner(session)
  const open = await runner.call('meshforge_open', { model: 'Orc' })
  assert.deepEqual(open.structuredContent.args, ['Orc']); assert.equal(open.structuredContent.handoffTool, 'meshforge_open_result')
  assert.equal((await runner.call('meshforge_open', {})).structuredContent.method, 'getState')
  const spec = { name: 'chop', duration: 1, keys: [{ t: 0, bones: { upper_armR: { rest: true } } }, { t: 0.5, ease: 'easeOut', bones: { upper_armR: { aim: [0, 1, 0] }, spine1: { rot: { pitch: 10 } } }, root: { move: [0, 0.2, 0] } }] }
  const built = await runner.call('meshforge_build_animation', { spec, replace: true })
  assert.deepEqual(built.structuredContent.args, [spec, { replace: true }])
  assert.match(built.structuredContent.unsaved, /meshforge_save/)
  assert.deepEqual(session.saves, [])
  assert.equal((await runner.call('meshforge_contact_sheet', { animation: 'chop' })).content[0].type, 'image')
  const joints = await runner.call('meshforge_set_joints', { joints: { handR: [0.6, 0.9, 0.1] }, mirror: false })
  assert.deepEqual(joints.structuredContent.args, [{ handR: [0.6, 0.9, 0.1] }, { mirror: false }])
  const prop = await runner.call('meshforge_add_prop', { name: 'axe', parent: 'handR', select: { box: { min: [0.5, 1.3, -0.2], max: [1, 1.9, 0.4] } } })
  assert.equal(prop.structuredContent.method, 'addProp')
  assert.equal((await runner.call('meshforge_save', { name: 'Orc rigged' })).structuredContent.model.id, 'abc123abc123')
  assert.equal(session.calls.includes('keyframe-open') || session.calls.includes('pp-open'), false)
  assert.equal((await runner.call('meshforge_call', { method: 'bad' })).isError, true)
  assert.equal((await runner.call('meshforge_screenshot', {})).content[0].type, 'image')
  assert.equal((await runner.call('meshforge_open_result', {})).structuredContent.visible, true)
})
test('MeshForge schemas reject bad input before the browser is touched', async () => {
  const session = fakeMeshforge(), runner = new ToolRunner(session)
  for (const [name, args] of [['meshforge_build_animation', { spec: { name: 'x', duration: 1, keys: [] } }], ['meshforge_build_animation', { spec: { name: 'x', duration: 1, keys: [{ t: 0, bones: { a: { aim: [1, 2] } } }] } }],
    ['meshforge_start_rig', { template: 'octopus' }], ['meshforge_set_joints', { joints: {} }], ['meshforge_render_frame', { view: 'under' }], ['meshforge_export', { format: 'fbx' }],
    ['meshforge_add_prop', { name: 'axe' }], ['meshforge_import_model', {}], ['meshforge_open_model', {}]])
    assert.equal((await runner.call(name, args)).isError, true, name)
  assert.deepEqual(session.calls, [])
})
test('MeshForge exports become .glb files, and models load from disk', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'keyframe-mcp-mf-'))
  try {
    const session = fakeMeshforge(), runner = new ToolRunner(session, folder)
    const glb = await runner.call('meshforge_export', {})
    assert.equal(glb.content[1].type, 'resource_link'); assert.equal(glb.structuredContent.mimeType, 'model/gltf-binary')
    assert.equal((await readFile(glb.structuredContent.path)).toString(), 'glTF')
    const file = join(folder, 'hero.glb'); await writeFile(file, 'glTF')
    assert.equal(await glbDataUrl(file), 'data:model/gltf-binary;base64,Z2xURg==')
    const imported = await runner.call('meshforge_import_model', { path: file })
    assert.equal(imported.structuredContent.method, 'importModel'); assert.deepEqual(imported.structuredContent.args, ['data:model/gltf-binary;base64,Z2xURg==', { name: 'hero.glb' }])
    const notGlb = join(folder, 'hero.fbx'); await writeFile(notGlb, 'x')
    assert.equal((await runner.call('meshforge_import_model', { path: notGlb })).isError, true)
  } finally { await rm(folder, { recursive: true, force: true }) }
})
test('MeshForge opens at /meshforge/ in the same profile and saves on close only when dirty', async () => {
  const gotos = [], evals = []
  let dirty = true
  const makePage = () => { let current = 'about:blank'; return { isClosed: () => false, url: () => current, async goto(url) { gotos.push(url); current = url }, async waitForFunction() {},
    async evaluate(_fn, { global, method }) { evals.push(`${global}.${method}`); if (method === 'sessionInfo') return { ok: true, dirty }; if (method === 'saveProject') { dirty = false; return { ok: true, model: { id: 'm1' } } } return { ok: true } },
    async bringToFront() {} } }
  const chromium = { async launchPersistentContext() { let closeHandler; return { on(_e, cb) { closeHandler = cb }, pages: () => [], newPage: async () => makePage(), async close() { closeHandler() } } } }
  const session = new EditorSession(chromium, { KEYFRAME_URL: 'http://localhost:5173/', KEYFRAME_PROFILE_DIR: join(tmpdir(), 'kf-mf-profile') })
  await session.openMeshforge()
  assert.equal(gotos[0], 'http://localhost:5173/meshforge/')
  assert.ok(evals.includes('meshforge.ready'))
  await session.saveMeshforge(); await session.saveMeshforge()
  assert.equal(evals.filter(e => e === 'meshforge.saveProject').length, 1)
  await session.close()
})
