import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './App'
import './styles.css'
import { initHistory } from './history'
import { initAutosave } from './autosave'
import { initTabs } from './tabs'
import { useStore } from './store'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installAgentApi } from './agentApi'

initHistory()

// Shareable demo deep links: ?example=noir|monkey|cat|mesh-swap|gem|coin|seven|bell|cherry|blank
// opens that example animating immediately — so a shared link lands in a live demo, not an
// empty editor. Runs AFTER the tab restore and into a FRESH project, so a returning user's
// autosaved work is never overwritten by the example.
const EXAMPLES: Record<string, () => void> = {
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

const boot = initTabs().then(async () => {
  const load = EXAMPLES[exampleParam]
  if (!load) return
  const s = useStore.getState()
  // Each loader creates its own project only after the example is ready.
  await load()
  s.setWelcomeOpen(false)
  // Reloads and connector handoffs should restore edits instead of opening another copy.
  const url = new URL(window.location.href)
  url.searchParams.delete('example')
  window.history.replaceState(null, '', url)
})
installAgentApi(boot) // ready() resolves only after saved projects and any deep-linked example are loaded
initAutosave()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    {/* Vercel Web Analytics — only on the deployed site (it no-ops/logs in dev anyway) */}
    {import.meta.env.PROD && <Analytics />}
  </StrictMode>,
)
