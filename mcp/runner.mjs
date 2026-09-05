import Ajv from 'ajv'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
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
    const metadata = { ok: true, projectId: result.projectId, path, ...resource }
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
