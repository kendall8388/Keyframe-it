import Ajv from 'ajv'
import { mkdir, writeFile, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, basename, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { definitions } from './tools.mjs'
const ajv = new Ajv({ allErrors: true, strict: false })
const registered = new Map(definitions.map(d => [d.name, { ...d, validate: ajv.compile(d.inputSchema) }]))
export function toContent(result) {
  const image = result?.dataUrl?.match(/^data:(image\/[a-z+]+);base64,(.*)$/s)
  if (image) {
    const { dataUrl, ...metadata } = result
    return { content: [{ type: 'image', mimeType: image[1], data: image[2] }, { type: 'text', text: JSON.stringify(metadata) }], structuredContent: metadata, ...(result.ok === false ? { isError: true } : {}) }
  }
  return { content: [{ type: 'text', text: JSON.stringify(result) ?? 'null' }], ...(result && typeof result === 'object' && !Array.isArray(result) ? { structuredContent: result } : {}), ...(result?.ok === false ? { isError: true } : {}) }
}
/* Sprite Puppeteer loads art from the user's disk: images, Aseprite and PSD only, as a data URL the page can read */
const ART_TYPES = { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.aseprite': 'application/octet-stream', '.ase': 'application/octet-stream', '.psd': 'image/vnd.adobe.photoshop' }
const ART_MAX = 40 * 1024 * 1024
export async function artDataUrl(path) {
  const type = ART_TYPES[extname(path).toLowerCase()]
  if (!type) throw new Error(`Sprite Puppeteer loads ${Object.keys(ART_TYPES).join(', ')} files`)
  const info = await stat(path)
  if (!info.isFile()) throw new Error(`${path} is not a file`)
  if (info.size > ART_MAX) throw new Error('That file is over 40 MB')
  return `data:${type};base64,${(await readFile(path)).toString('base64')}`
}
/* MeshForge imports .glb models from the user's disk */
const GLB_MAX = 200 * 1024 * 1024
export async function glbDataUrl(path) {
  if (extname(path).toLowerCase() !== '.glb') throw new Error('MeshForge imports .glb files')
  const info = await stat(path)
  if (!info.isFile()) throw new Error(`${path} is not a file`)
  if (info.size > GLB_MAX) throw new Error('That file is over 200 MB')
  return `data:model/gltf-binary;base64,${(await readFile(path)).toString('base64')}`
}
export class ToolRunner {
  constructor(session, outputDir = process.env.KEYFRAME_EXPORT_DIR || join(homedir(), '.keyframe-mcp', 'exports')) {
    this.session = session
    this.outputDir = resolve(outputDir)
    this.artifacts = new Map()
    this.pending = Promise.resolve()
  }
  call(name, args) {
    // Serialize requests so a second command cannot switch projects mid-edit.
    const task = this.pending.then(() => this.dispatch(name, args)).catch(e => toContent({ ok: false, error: String(e?.message ?? e) }))
    this.pending = task.then(() => {})
    return task
  }
  async dispatch(name, args) {
    const definition = registered.get(name)
    if (!definition) throw new Error(`Unknown tool: ${name}`)
    if (!definition.validate(args)) throw new Error(`Invalid arguments: ${ajv.errorsText(definition.validate.errors)}`)
    if (definition.target === 'pixelforge') return this.dispatchPixelforge(name,definition,args)
    if (definition.target === 'puppeteer') return this.dispatchPuppeteer(name, definition, args)
    if (definition.target === 'meshforge') return this.dispatchMeshforge(name, definition, args)
    const page = await this.session.open(name === 'keyframe_open' ? args.url : undefined)
    if (name === 'keyframe_open_result') return toContent(await this.session.handoff())
    if (name === 'keyframe_screenshot') return { content: [{ type: 'image', mimeType: 'image/png', data: (await page.screenshot({ type: 'png' })).toString('base64') }] }
    if (name === 'keyframe_open') return toContent({ ...await this.session.invoke('describe'), profile: this.session.profile, visible: !this.session.headless, handoffTool: 'keyframe_open_result' })
    const before = await this.session.invoke('sessionInfo')
    const result = await this.session.invoke(name === 'keyframe_call' ? args.method : definition.method, name === 'keyframe_call' ? args.args ?? [] : definition.args(args))
    const after = await this.session.invoke('sessionInfo')
    if (before.revision !== after.revision || before.projectId !== after.projectId) {
      try { await this.session.save() }
      catch (e) { return toContent({ ok: false, error: `The command changed the project, but saving failed: ${e.message}. Retry keyframe_save before closing the editor.`, applied: true }) }
    }
    if (result?.artifact && result.ok !== false) return this.writeArtifact(result)
    return toContent(result)
  }
  /* Sprite Puppeteer: a second page in the same profile, driven through window.spritePuppeteer */
  async dispatchPuppeteer(name, definition, args) {
    const page = await this.session.openPuppeteer()
    if (name === 'puppeteer_open_result') return toContent(await this.session.puppeteerHandoff())
    if (name === 'puppeteer_screenshot') return { content: [{ type: 'image', mimeType: 'image/png', data: (await page.screenshot({ type: 'png' })).toString('base64') }] }
    let method = definition.method, callArgs
    if (name === 'puppeteer_call') { method = args.method; callArgs = args.args ?? [] }
    else if (name === 'puppeteer_open') { method = args.sample ? 'loadSample' : 'getState'; callArgs = args.sample ? [args.sample] : [] }
    else if (name === 'puppeteer_load_image') callArgs = [await artDataUrl(resolve(args.path)), { name: args.name || basename(args.path) }]
    else callArgs = definition.args(args)
    const result = await this.session.invokePuppeteer(method, callArgs)
    if (result?.ok !== false) {
      try { await this.session.savePuppeteer() }
      catch (e) { return toContent({ ok: false, error: `The command changed the character, but saving failed: ${e.message}. Retry puppeteer_save, or export a project file.`, applied: true }) }
    }
    if (result?.artifact && result.ok !== false) return this.writeArtifact(result)
    return toContent(name === 'puppeteer_open' ? { ...result, profile: this.session.profile, visible: !this.session.headless, handoffTool: 'puppeteer_open_result' } : result)
  }
  /* MeshForge: a third page in the same profile, driven through window.meshforge. Its saves write a
     whole model into the library, so they happen on meshforge_save, on handoff and on close — not
     after every call (results say when there are unsaved changes). */
  async dispatchMeshforge(name, definition, args) {
    const page = await this.session.openMeshforge()
    if (name === 'meshforge_open_result') return toContent(await this.session.meshforgeHandoff())
    if (name === 'meshforge_screenshot') return { content: [{ type: 'image', mimeType: 'image/png', data: (await page.screenshot({ type: 'png' })).toString('base64') }] }
    let method = definition.method, callArgs
    if (name === 'meshforge_call') { method = args.method; callArgs = args.args ?? [] }
    else if (name === 'meshforge_open') { method = args.model ? 'openModel' : 'getState'; callArgs = args.model ? [args.model] : [] }
    else if (name === 'meshforge_import_model') { method = 'importModel'; callArgs = [await glbDataUrl(resolve(args.path)), { name: args.name || basename(args.path) }] }
    else if (name === 'meshforge_generate') { method = 'generateModel'; callArgs = [{ image: await artDataUrl(resolve(args.image)), name: basename(args.image), model: args.model, options: args.options, confirmCost: args.confirmCost }] }
    else callArgs = definition.args(args)
    const result = await this.session.invokeMeshforge(method, callArgs)
    if (result?.artifact && result.ok !== false) return this.writeArtifact(result)
    let out = result
    if (result && typeof result === 'object' && !Array.isArray(result) && result.ok !== false && !result.dataUrl) {
      const info = await this.session.invokeMeshforge('sessionInfo')
      if (info?.dirty) out = { ...result, unsaved: 'Changes are in the viewer only: meshforge_save keeps them in the library.' }
    }
    return toContent(name === 'meshforge_open' ? { ...out, profile: this.session.profile, visible: !this.session.headless, handoffTool: 'meshforge_open_result' } : out)
  }
  async dispatchPixelforge(name, definition, args) {
    await this.session.openPixelforge()
    let method = definition.method || args.method, params = definition.args(args)
    if (name === 'pixelforge_load') {
      const {path,cols,rows,json} = args
      if (!/\.(png|gif|webp|jpe?g)$/i.test(path)) throw Error('Choose a PNG, GIF, WebP or JPEG')
      if (!!cols !== !!rows) throw Error('Supply both columns and rows')
      method = json || cols ? 'loadSheet' : 'loadImage'
      params = [await artDataUrl(path), {name:basename(path,extname(path)), cols,rows,json}]
    }
    const result = await this.session.invokePixelforge(method, params)
    if (result?.ok === false) return toContent(result)
    if (name === 'pixelforge_export') {
      if (!result.dataUrl) throw Error('Export too large for this connector version. Use a smaller scale.')
      const out = await this.writeArtifact({artifact: result})
      if (!result.json) return out
      const meta = await this.writeArtifact({artifact:{name:result.name.replace(/\.png$/,'.json'),dataUrl:'data:application/json;base64,' + Buffer.from(JSON.stringify(result.json)).toString('base64')}})
      out.content.push(...meta.content)
      out.structuredContent.jsonPath = meta.structuredContent.path
      return out
    }
    if (['loadImage','loadFrames','loadSheet','setSettings','applyLook','editFrame','paint','setPalette','useSettingsCode'].includes(method)) {
      const saved = await this.session.invokePixelforge('saveProject')
      if (saved?.ok === false) return toContent({...saved, applied:true})
    }
    if (typeof result === 'string' && result.startsWith('data:image/')) return toContent({dataUrl:result})
    return toContent(result)
  }
  async writeArtifact(result) {
    const artifact = result.artifact
    const match = artifact.dataUrl?.match(/^data:([^;,]*)(?:;[^,]*)?;base64,(.*)$/s)
    if (!match) throw new Error('Export did not return an embedded file')
    const safeName = artifact.name.replace(/[^a-z0-9_.-]/gi, '_').replace(/^\.+/, '') || 'export'
    await mkdir(this.outputDir, { recursive: true })
    const path = join(this.outputDir, `${randomUUID()}-${safeName}`)
    const bytes = Buffer.from(match[2], 'base64')
    await writeFile(path, bytes, { flag: 'wx' })
    const resource = { uri: pathToFileURL(path).href, name: safeName, mimeType: artifact.mimeType || match[1], size: bytes.length }
    this.artifacts.set(resource.uri, { resource, path })
    const metadata = { ok: true, projectId: result.projectId, path, ...resource, ...(result.detail ? { detail: result.detail } : {}) }
    return { content: [{ type: 'text', text: JSON.stringify(metadata) }, { type: 'resource_link', ...resource }], structuredContent: metadata }
  }
  resources() { return [...this.artifacts.values()].map(a => a.resource) }
  async readResource(uri) {
    const artifact = this.artifacts.get(uri)
    if (!artifact) throw new Error('Unknown export resource; only files exported in this session can be read')
    const bytes = await readFile(artifact.path)
    return { contents: [{ uri, mimeType: artifact.resource.mimeType, blob: bytes.toString('base64') }] }
  }
}
