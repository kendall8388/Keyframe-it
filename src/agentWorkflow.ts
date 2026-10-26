import { useStore } from './store'
import { listProjects, loadProject, saveProject } from './persistence'
import { exportJSON } from './io'
import { boundedNumber, inspectAnimation, prepareAnimation, type ClipSpec } from './agentAnimation'
import { editImageLayers, getImageLayers, getImageLayerPng } from './agentLayers'
import { flushHistory } from './history'
import { trackEvent } from './metrics'

type Expected = { projectId?: string; revision?: number }
const blobUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob)
})

export function createAgentWorkflow(boot: Promise<unknown>) {
  let ready = false, revision = 0
  void boot.then(() => { ready = true }, () => {})
  const unsubscribe = useStore.subscribe((s, prev) => { if (s.doc !== prev.doc || s.projectId !== prev.projectId || s.projectName !== prev.projectName) revision++ })
  const check = (expected: Expected = {}) => {
    const s = useStore.getState()
    if (!ready) throw new Error('Project is restoring; await ready() first')
    if (expected.projectId && expected.projectId !== s.projectId) throw new Error('Active project changed; read sessionInfo before retrying')
    if (expected.revision !== undefined && expected.revision !== revision) throw new Error('Project was edited; read sessionInfo before retrying')
    return s
  }
  const animation = (name?: string) => {
    const s = check(), matches = s.doc.animations.filter(a => name ? a.name === name : a.id === s.activeAnimationId)
    if (matches.length !== 1) throw new Error('Choose one existing animation by name')
    return { s, anim: matches[0] }
  }
  const api = {
    async ready() { await boot; return { ok: true, ...api.sessionInfo() } },
    sessionInfo() {
      const s = useStore.getState()
      return { ready, projectId: s.projectId, projectName: s.projectName, revision, imageEditorOpen: !!s.editorSession,
        capabilities: ['persistent-projects', 'atomic-clips', 'contact-sheet', 'animation-checks', 'artifacts', 'editable-image-layers'] }
    },
    async listProjects() { await boot; return { ok: true, projects: (await listProjects()).map(({ doc: _doc, ...p }) => p), activeProjectId: useStore.getState().projectId } },
    async saveProject() {
      await boot
      const s = useStore.getState()
      await saveProject({ id: s.projectId, name: s.projectName, doc: s.doc, updatedAt: Date.now() })
      return { ok: true, projectId: s.projectId, projectName: s.projectName, revision }
    },
    async openProject(id: string) {
      const initial = check()
      if (initial.editorSession) throw new Error('Apply or close the image editor before switching projects')
      if (id === initial.projectId) {
        await api.saveProject()
        return { ok: true, reused: true, ...api.sessionInfo() }
      }
      const doc = initial.doc
      const rec = await loadProject(id)
      if (!rec) throw new Error('Project not found; call listProjects')
      await api.saveProject()
      if (useStore.getState().projectId !== initial.projectId || useStore.getState().doc !== doc) throw new Error('Project changed while opening; retry')
      useStore.getState().restoreProject(rec.id, rec.name, rec.doc)
      return { ok: true, reused: false, ...api.sessionInfo() }
    },
    buildAnimation(spec: ClipSpec, expected: Expected = {}) {
      const s = check(expected)
      const clip = prepareAnimation(s.doc, spec)
      flushHistory()
      // One immutable document update; mode/playhead never determine which clip receives keys.
      useStore.setState({ doc: { ...s.doc, ...(spec.fps ? { fps: spec.fps } : {}), animations: [...s.doc.animations.filter(a => a.id !== clip.id), clip] },
        activeAnimationId: clip.id, mode: 'animate', playhead: 0, playing: false, welcomeOpen: false })
      flushHistory()
      return { ok: true, animation: clip.name, duration: clip.duration, fps: useStore.getState().doc.fps,
        keyedBones: Object.keys(clip.tracks).length, keys: Object.values(clip.tracks).reduce((n, t) => n + t.keys.length, 0), loopClosed: !!spec.loop, ...api.sessionInfo() }
    },
    configureAnimation(name: string, opts: { duration?: number; fps?: number }, expected: Expected = {}) {
      check(expected)
      const { s, anim } = animation(name)
      if (opts.duration !== undefined) {
        boundedNumber(opts.duration, 'duration', .05, 120)
        const findTimes = (v: unknown): number[] => !v || typeof v !== 'object' ? [] : Object.entries(v).flatMap(([k, x]) => k === 'time' && typeof x === 'number' ? [x] : findTimes(x))
        if (findTimes(anim).some(t => t > opts.duration!)) throw new Error('Duration would cut off existing keys/events')
      }
      if (opts.fps !== undefined) { boundedNumber(opts.fps, 'fps', 1, 60); if (!Number.isInteger(opts.fps)) throw new Error('fps must be an integer') }
      useStore.setState({ doc: { ...s.doc, ...(opts.fps ? { fps: opts.fps } : {}), animations: s.doc.animations.map(a => a.id === anim.id ? { ...a, duration: opts.duration ?? a.duration } : a) } })
      return { ok: true, ...api.sessionInfo(), note: 'FPS is a project-wide setting.' }
    },
    async inspectAnimation(name?: string, opts: { samples?: number } = {}) {
      const { s, anim } = animation(name)
      const { findProblems } = await import('./engine/problems')
      return { ok: true, ...inspectAnimation(s.doc, anim, { ...opts, skinId: s.activeSkinId }), problems: findProblems(s.doc) }
    },
    async renderContactSheet(name?: string, opts: { samples?: number; size?: number } = {}) {
      const { s, anim } = animation(name)
      if (opts.samples !== undefined) boundedNumber(opts.samples, 'samples', 2, 24)
      if (opts.size !== undefined) boundedNumber(opts.size, 'size', 64, 512)
      const { renderContactSheet } = await import('./export')
      return { ok: true, animation: anim.name, ...await renderContactSheet(s.doc, anim, { ...opts, skinId: s.activeSkinId }) }
    },
    async exportArtifact(opts: { format: 'project' | 'gif' | 'spine'; animation?: string; version?: '3.8' | '4.2'; binary?: boolean; size?: number; fps?: number; download?: boolean }) {
      const s = check(), name = (s.projectName || s.doc.name || 'animation').replace(/[^a-z0-9_.-]+/gi, '_')
      let blob: Blob, filename: string
      if (opts.format === 'project') { blob = new Blob([exportJSON(s.doc)], { type: 'application/json' }); filename = `${name}.json` }
      else if (opts.format === 'gif') {
        const { anim } = animation(opts.animation)
        const fps = opts.fps ?? 12, size = opts.size ?? 256
        boundedNumber(fps, 'fps', 1, 60); boundedNumber(size, 'size', 64, 1024)
        if (anim.duration * fps > 1200 || anim.duration * fps * size * size > 64e6) throw new Error('GIF is too large; lower FPS or size')
        const { renderClipGif } = await import('./export')
        const result = await renderClipGif(s.doc, anim, { fps, size, skinId: s.activeSkinId })
        const bytes = Uint8Array.from(atob(result.dataUrl.split(',')[1]), c => c.charCodeAt(0))
        blob = new Blob([bytes], { type: 'image/gif' }); filename = `${name}_${anim.name.replace(/[^a-z0-9_-]/gi, '_')}.gif`
      } else if (opts.format === 'spine') {
        if (opts.version && !['3.8', '4.2'].includes(opts.version)) throw new Error('Spine version must be 3.8 or 4.2')
        if (opts.binary && opts.version === '3.8') throw new Error('Binary export requires Spine 4.2')
        const { buildSpineBundle } = await import('./spineExport')
        const built = await buildSpineBundle(s.doc, 1, opts.version ?? '4.2', { binary: opts.binary })
        blob = built.blob; filename = built.filename
      } else throw new Error('format must be project, gif or spine')
      if (opts.download) {
        const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      const dataUrl = await blobUrl(blob)
      trackEvent('export_success', { format: opts.format, source: 'agent' })
      return { ok: true, projectId: s.projectId, artifact: { name: filename, mimeType: blob.type, bytes: blob.size, dataUrl } }
    },
    getImageLayers,
    getImageLayerPng,
    async editImageLayers(name: string, operations: Parameters<typeof editImageLayers>[1], expected: Expected = {}) { check(expected); return editImageLayers(name, operations) },
  }
  // Every workflow method uses the same machine-readable failure envelope.
  const wrapped = Object.fromEntries(Object.entries(api).map(([name, fn]) => [name, (...args: unknown[]) => {
    try {
      const result = (fn as (...a: unknown[]) => unknown)(...args)
      return result instanceof Promise ? result.catch(e => ({ ok: false, error: String(e?.message ?? e) })) : result
    } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
  }])) as typeof api
  return { api: wrapped, dispose: unsubscribe }
}
