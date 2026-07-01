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
      // a previous failure may have left a sticky warning up — clear it on the next good save
      useStore.getState().dismissToast('autosave-fail')
    } catch (err) {
      // Don't let a save failure pass silently — for an all-local tool, silent data loss is the
      // worst outcome. A quota error usually means the browser is out of storage for this site.
      const quota = err instanceof DOMException && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
      useStore.getState().pushToast(
        quota
          ? "Autosave failed — this browser is out of storage for the site. Export your project (Menu → Export or Package Project) to avoid losing work, then free up space."
          : "Autosave failed — your recent changes aren't saved locally. Export or Package your project to keep a copy.",
        'error',
        { id: 'autosave-fail', sticky: true },
      )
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
