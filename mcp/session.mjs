import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
export function editorUrl(value) {
  const url = new URL(value)
  if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('Use HTTPS, or HTTP on localhost, for the editor URL')
  return url.href
}
/* Call a method on a page's scripting API (globalThis.keyframe or globalThis.spritePuppeteer). */
function callApi(page, global, method, args) {
  return page.evaluate(async ({ global, method, args }) => {
    const api = globalThis[global]
    if (!api || !Object.prototype.hasOwnProperty.call(api, method) || typeof api[method] !== 'function') return { ok: false, error: `Unknown API method ${method}; check the methods tool and update the page if needed` }
    try { return (await api[method](...args)) ?? { ok: true } }
    catch (e) { return { ok: false, error: String(e?.message ?? e) } }
  }, { global, method, args })
}
/* One persistent Chrome profile with one reusable page per Studio tool. */
export class EditorSession {
  constructor(chromium, env = process.env) {
    this.chromium = chromium
    this.url = editorUrl(env.KEYFRAME_URL || 'https://www.keyframe.it.com/')
    this.profile = resolve(env.KEYFRAME_PROFILE_DIR || join(homedir(), '.keyframe-mcp', 'profile'))
    this.headless = env.KEYFRAME_HEADLESS !== '0'
    this.context = null
    this.page = null
    this.pp = null
    this.mf = null
  }
  async ensureContext() {
    if (!this.context) {
      this.context = await this.chromium.launchPersistentContext(this.profile, { channel: 'chrome', headless: this.headless, viewport: { width: 1440, height: 900 } })
      this.context.on('close', () => { this.context = null; this.page = null; this.pp = null; this.mf = null; this.pf = null })
    }
    return this.context
  }
  async open(url) {
    const target = url ? editorUrl(url) : this.url
    if (this.page && !this.page.isClosed() && this.page.url() !== target) await this.save()
    await this.ensureContext()
    if (!this.page || this.page.isClosed()) this.page = this.context.pages().find(p => p.url() === target) ?? await this.context.newPage()
    if (this.page.url() !== target) await this.page.goto(target, { waitUntil: 'domcontentloaded' })
    this.url = target
    await this.page.waitForFunction(() => !!globalThis.keyframe, undefined, { timeout: 30000 })
    const status = await this.invoke('ready')
    if (status?.ok === false) throw new Error(status.error)
    this.url = this.page.url()
    return this.page
  }
  invoke(method, args = []) { return callApi(this.page, 'keyframe', method, args) }
  async save() {
    if (!this.page || this.page.isClosed()) return
    const saved = await this.invoke('saveProject')
    if (saved?.ok === false) throw new Error(saved.error)
    return saved
  }
  async handoff() {
    await this.open()
    const saved = await this.save()
    if (this.headless) { await this.context.close(); this.headless = false; await this.open() }
    await this.page.bringToFront()
    return { ok: true, ...saved, url: this.url, visible: true, profile: this.profile, note: 'Continue editing in the opened Chrome window. This dedicated profile is separate from your usual browser. Export project JSON to transfer it.' }
  }

  /* ---------- Sprite Puppeteer (same site, /sprite-puppeteer) ---------- */
  puppeteerUrl() { return new URL('/sprite-puppeteer', this.url).href }
  async openPuppeteer() {
    await this.ensureContext()
    const target = this.puppeteerUrl()
    if (!this.pp || this.pp.isClosed()) this.pp = this.context.pages().find(p => p.url().startsWith(target)) ?? await this.context.newPage()
    if (!this.pp.url().startsWith(target)) await this.pp.goto(target, { waitUntil: 'domcontentloaded' })
    await this.pp.waitForFunction(() => !!globalThis.spritePuppeteer, undefined, { timeout: 60000 })
    const status = await this.invokePuppeteer('ready')
    if (status?.ok === false) throw new Error(status.error)
    return this.pp
  }
  invokePuppeteer(method, args = []) { return callApi(this.pp, 'spritePuppeteer', method, args) }
  /* save only when the character changed: a sample nobody touched stays a sample, as it does for people */
  async savePuppeteer() {
    if (!this.pp || this.pp.isClosed()) return
    const info = await this.invokePuppeteer('sessionInfo')
    if (!info?.dirty) return info
    const saved = await this.invokePuppeteer('saveProject')
    if (saved?.ok === false) throw new Error(saved.error)
    return saved
  }
  async puppeteerHandoff() {
    await this.openPuppeteer()
    const saved = await this.savePuppeteer()
    if (this.headless) { await this.context.close(); this.headless = false; await this.openPuppeteer() }
    await this.pp.bringToFront()
    return { ok: true, ...saved, url: this.pp.url(), visible: true, profile: this.profile, note: 'Sprite Puppeteer is open in the connector\'s Chrome window. Its projects live in this dedicated profile; use puppeteer_export {format:"project"} to move a character to your usual browser.' }
  }

  /* ---------- MeshForge (same site, /meshforge/) ---------- */
  meshforgeUrl() { return new URL('/meshforge/', this.url).href }
  async openMeshforge() {
    await this.ensureContext()
    const target = this.meshforgeUrl(), base = target.replace(/\/$/, '')
    if (!this.mf || this.mf.isClosed()) this.mf = this.context.pages().find(p => p.url().startsWith(base)) ?? await this.context.newPage()
    if (!this.mf.url().startsWith(base)) await this.mf.goto(target, { waitUntil: 'domcontentloaded' })
    await this.mf.waitForFunction(() => !!globalThis.meshforge, undefined, { timeout: 60000 })
    const status = await this.invokeMeshforge('ready')
    if (status?.ok === false) throw new Error(status.error)
    return this.mf
  }
  invokeMeshforge(method, args = []) { return callApi(this.mf, 'meshforge', method, args) }
  /* MeshForge saves a whole model (a GLB) into its library: only when something changed */
  async saveMeshforge() {
    if (!this.mf || this.mf.isClosed()) return
    const info = await this.invokeMeshforge('sessionInfo')
    if (!info?.dirty) return info
    const saved = await this.invokeMeshforge('saveProject')
    if (saved?.ok === false) throw new Error(saved.error)
    return saved
  }
  async meshforgeHandoff() {
    await this.openMeshforge()
    const saved = await this.saveMeshforge()
    const model = saved?.model?.id || (await this.invokeMeshforge('sessionInfo'))?.model
    if (this.headless) { await this.context.close(); this.headless = false; await this.openMeshforge(); if (model) await this.invokeMeshforge('openModel', [model]) }
    await this.mf.bringToFront()
    return { ok: true, ...saved, url: this.mf.url(), visible: true, profile: this.profile, note: 'MeshForge is open in the connector\'s Chrome window. Its library lives in this dedicated profile; use meshforge_export to take a model to your usual browser (+ Import GLB).' }
  }
  async openPixelforge() {
    await this.ensureContext()
    const url = new URL('/pixelforge', this.url).href
    const active = p => !p.isClosed() && p.url().split(/[?#]/)[0].replace(/\/$/, '') === url
    if (!this.pf || !active(this.pf)) {
      this.pf = this.context.pages().find(active) || await this.context.newPage()
      if (!active(this.pf)) await this.pf.goto(url, { waitUntil:'domcontentloaded' })
    }
    await this.pf.waitForFunction(() => !!globalThis.pixelforge)
    const status = await this.invokePixelforge('ready')
    if (status?.ok === false) throw Error(status.error)
    return this.pf
  }
  invokePixelforge(method, args = []) { return callApi(this.pf, 'pixelforge', method, args) }
  async close() { try { await this.save(); await this.savePuppeteer(); await this.saveMeshforge() } finally { await this.context?.close() } }
}
