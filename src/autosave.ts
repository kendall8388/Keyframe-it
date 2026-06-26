import { useStore } from './store'
import { saveProject } from './persistence'

// Debounced autosave of the current (active-tab) project to IndexedDB. Boot/restore of the open tabs
// is handled by initTabs() in tabs.ts.

const SAVE_MS = 1200
let timer: number | undefined
let saving = false

function scheduleSave() {
  if (timer) clearTimeout(timer)
  timer = window.setTimeout(async () => {
    if (saving) return
    saving = true
    const s = useStore.getState()
    try {
      await saveProject({ id: s.projectId, name: s.projectName, doc: s.doc, updatedAt: Date.now() })
    } catch {
      /* ignore quota / private mode */
    } finally {
      saving = false
    }
  }, SAVE_MS)
}

export function initAutosave() {
  useStore.subscribe((s, prev) => {
    if (s.doc !== prev.doc || s.projectName !== prev.projectName) scheduleSave()
  })
}
