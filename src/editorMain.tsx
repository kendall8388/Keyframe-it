import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './App'
import './styles.css'
import { initHistory } from './history'
import { initAutosave } from './autosave'
import { initBackup } from './backup'
import { initTabs } from './tabs'
import { useStore } from './store'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installAgentApi } from './agentApi'
import { initProductMetrics } from './productMetrics'
import { trackEvent } from './metrics'

initHistory()

// Shareable demo deep links: ?example=noir|monkey|cat|mesh-swap|gem|coin|seven|bell|cherry|blank
// opens that example animating immediately — so a shared link lands in a live demo, not an
// empty editor. Runs AFTER the tab restore and into a FRESH project, so a returning user's
// autosaved work is never overwritten by the example.
const EXAMPLES: Record<string, () => void | boolean | Promise<void | boolean>> = {
  noir: () => useStore.getState().loadNoirExample(),
  monkey: () => useStore.getState().loadMonkeyExample(),
  cat: () => useStore.getState().loadExample(),
  'mesh-swap': () => useStore.getState().loadMeshSwapExample(),
  gem: () => useStore.getState().loadSlotSymbol('gem'),
  coin: () => useStore.getState().loadSlotSymbol('coin'),
  seven: () => useStore.getState().loadSlotSymbol('seven'),
  bell: () => useStore.getState().loadSlotSymbol('bell'),
  cherry: () => useStore.getState().loadSlotSymbol('cherry'),
  blank: () => useStore.getState().loadBlankSymbol(),
}
const exampleParam = new URLSearchParams(window.location.search).get('example')?.toLowerCase() ?? ''

/** A rigged character sent from Sprite Puppeteer ("Open in Keyframe.it"), as Spine files. */
async function openFromPuppeteer() {
  let h: import('./handoff').Handoff | null = null
  try {
    const { takeHandoff, completeHandoff } = await import('./handoff')
    h = await takeHandoff('spine')
    if (!h) throw new Error('nothing was waiting. Use “Open in Keyframe.it” in Sprite Puppeteer again.')
    const files = h.files.map((f) => new File([f.data], f.path.slice(f.path.lastIndexOf('/') + 1), { type: f.type }))
    const { importSpineFiles } = await import('./importSpine')
    const { doc } = await importSpineFiles(files)
    const s = useStore.getState()
    s.loadDoc({ ...doc, name: h.name || doc.name })
    s.setWelcomeOpen(false)
    if (doc.animations.length) useStore.setState({ mode: 'animate', activeAnimationId: doc.animations[0].id, playing: true })
    const imported = useStore.getState(), { saveProject } = await import('./persistence')
    await saveProject({ id: imported.projectId, name: imported.projectName, doc: imported.doc, updatedAt: Date.now() })
    await completeHandoff(h, { projectId: imported.projectId })
    s.pushToast(`“${h.name}” is here from Sprite Puppeteer: ${doc.bones.length - 1} bones, ${doc.animations.length} moves. It's a new project; your other work is in Projects.`, 'info')
    trackEvent('sprite_puppeteer_import')
  } catch (e) {
    if (h) { const { failHandoff } = await import('./handoff'); await failHandoff(h, e).catch(() => {}) }
    useStore.getState().pushToast('Could not finish the Sprite Puppeteer transfer: ' + (e instanceof Error ? e.message : String(e)) + ' Your transfer is kept in Studio → Transfers for retry.', 'error', { sticky: true })
  }
  const url = new URL(location.href); url.searchParams.delete('from'); url.searchParams.delete('transfer'); history.replaceState(null, '', url)
}

const boot = initTabs().then(async () => {
  const project = new URLSearchParams(location.search).get('project')
  if (project) {
    try {
      const { loadProject } = await import('./persistence')
      const record = await loadProject(project)
      if (!record) throw new Error('That project is no longer in this browser. Your other projects are safe.')
      await useStore.getState().switchTab(project)
      useStore.getState().setWelcomeOpen(false)
    } catch (error) { useStore.getState().pushToast(error instanceof Error ? error.message : 'Could not open that project.', 'error') }
    const url = new URL(location.href); url.searchParams.delete('project'); history.replaceState(null, '', url)
    return
  }
  if (new URLSearchParams(location.search).get('from') === 'puppeteer') return openFromPuppeteer()
  if (new URLSearchParams(location.search).has('remix')) {
    try {
      const { decodeShare } = await import('./share')
      const doc = await decodeShare(location.hash.startsWith('#v1=') ? location.hash.slice(4) : '')
      useStore.getState().loadDoc({ ...doc, name: `${doc.name} — remix` })
      useStore.getState().setWelcomeOpen(false)
      trackEvent('remix_opened')
    } catch (e) { window.alert('Could not open the shared project: ' + (e instanceof Error ? e.message : String(e))) }
    const url = new URL(location.href); url.searchParams.delete('remix'); url.hash = ''; history.replaceState(null,'',url)
    return
  }
  const load = EXAMPLES[exampleParam]
  if (!load) {
    const { resumeFirstEdit } = await import('./firstEdit')
    resumeFirstEdit()
    return
  }
  const s = useStore.getState()
  // Each loader creates its own project only after the example is ready.
  if (await load() === false) return
  trackEvent('example_loaded', { example: exampleParam })
  s.setWelcomeOpen(false)
  if (exampleParam === 'gem' && new URLSearchParams(location.search).get('lesson') === 'gem') {
    const { startFirstEdit } = await import('./firstEdit')
    startFirstEdit(false)
  }
  // Reloads and connector handoffs should restore edits instead of opening another copy.
  const url = new URL(window.location.href)
  url.searchParams.delete('example')
  url.searchParams.delete('lesson')
  window.history.replaceState(null, '', url)
})
installAgentApi(boot) // ready() resolves only after saved projects and any deep-linked example are loaded
void boot.then(initProductMetrics, () => {})
initAutosave()
initBackup()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    {/* Vercel Web Analytics — only on the deployed site (it no-ops/logs in dev anyway) */}
    {import.meta.env.PROD && <Analytics />}
  </StrictMode>,
)
