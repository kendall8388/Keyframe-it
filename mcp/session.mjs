import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
export function editorUrl(value) {
  const url = new URL(value)
  if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('Use HTTPS, or HTTP on localhost, for the editor URL')
  return url.href
}
export class EditorSession {
  constructor(chromium, env = process.env) {
    this.chromium = chromium
    this.url = editorUrl(env.KEYFRAME_URL || 'https://www.keyframe.it.com/')
    this.profile = resolve(env.KEYFRAME_PROFILE_DIR || join(homedir(), '.keyframe-mcp', 'profile'))
    this.headless = env.KEYFRAME_HEADLESS !== '0'
    this.context = null
    this.page = null
  }
  async open(url) {
    const target = url ? editorUrl(url) : this.url
    if (this.page && !this.page.isClosed() && this.page.url() !== target) await this.save()
    if (!this.context) {
      this.context = await this.chromium.launchPersistentContext(this.profile, { channel: 'chrome', headless: this.headless, viewport: { width: 1440, height: 900 } })
      this.context.on('close', () => { this.context = null; this.page = null })
    }
    if (!this.page || this.page.isClosed()) this.page = this.context.pages().find(p => p.url() === target) ?? await this.context.newPage()
    if (this.page.url() !== target) await this.page.goto(target, { waitUntil: 'domcontentloaded' })
    this.url = target
    await this.page.waitForFunction(() => !!globalThis.keyframe, undefined, { timeout: 30000 })
    const status = await this.invoke('ready')
    if (status?.ok === false) throw new Error(status.error)
    this.url = this.page.url()
    return this.page
  }
  async invoke(method, args = []) {
    return this.page.evaluate(async ({ method, args }) => {
      const api = globalThis.keyframe
      if (!api || !Object.prototype.hasOwnProperty.call(api, method) || typeof api[method] !== 'function') return { ok: false, error: `Unknown API method ${method}; check keyframe_methods and update the editor if needed` }
      try { return (await api[method](...args)) ?? { ok: true } }
      catch (e) { return { ok: false, error: String(e?.message ?? e) } }
    }, { method, args })
  }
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
  async close() { try { await this.save() } finally { await this.context?.close() } }
}
