import { useStore } from './store'
import { saveProject, loadProject, getLastProjectId } from './persistence'

// Debounced autosave of the current project to IndexedDB, plus restore of the
// last-open project on startup.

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
      await saveProject({
        id: s.projectId,
        name: s.projectName,
        doc: s.doc,
        updatedAt: Date.now(),
      })
    } catch {
      /* ignore quota / private mode */
    } finally {
      saving = false
    }
  }, SAVE_MS)
}

export function initAutosave() {
  // fresh start (no saved project) → open the welcome/start screen to pick an example or template
  const showWelcome = () => useStore.getState().setWelcomeOpen(true)
  const last = getLastProjectId()
  if (last) {
    loadProject(last)
      .then((rec) => {
        if (rec) useStore.getState().restoreProject(rec.id, rec.name, rec.doc)
        else showWelcome()
      })
      .catch(() => showWelcome())
  } else {
    showWelcome()
  }

  useStore.subscribe((s, prev) => {
    if (s.doc !== prev.doc || s.projectName !== prev.projectName) scheduleSave()
  })
}
