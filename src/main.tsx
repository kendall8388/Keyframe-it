import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './App'
import './styles.css'
import { initHistory } from './history'
import { initAutosave } from './autosave'
import { initTabs } from './tabs'
import { ErrorBoundary } from './components/ErrorBoundary'

initHistory()
initTabs()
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
