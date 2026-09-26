import { useStore } from './store'
import { onFileSaved, quickSave } from './io'
import { getFileLink } from './fileLinks'

// Keeping people's work safe. Projects autosave to IndexedDB, which a browser may clear when the
// disk fills up or the site hasn't been visited for a while. So:
//  1. ask the browser to keep this site's storage (navigator.storage.persist) once the user starts
//     editing (Chrome decides quietly; Firefox asks once),
//  2. track whether the project is saved to a real file (Ctrl+S) and whether it changed since,
//  3. every so often, nudge people who have only the browser copy to save a file.

const BURST_MS = 2000 // edits closer together than this count as one
const FIRST_NUDGE = { edits: 25, ms: 8 * 60_000 } // an unsaved project: first reminder
const LATER_NUDGE = { edits: 40, ms: 30 * 60_000 } // and after that
const DIRTY_NUDGE = { edits: 40, ms: 20 * 60_000 } // a linked file with changes not written yet

type Tally = { edits: number; lastEdit: number; since: number; nudged: number }
const tallies = new Map<string, Tally>()
const tally = (id: string): Tally => {
  let t = tallies.get(id)
  if (!t) { t = { edits: 0, lastEdit: 0, since: Date.now(), nudged: 0 }; tallies.set(id, t) }
  return t
}

/** Ctrl+S: write the linked file, or open the Save dialog when there isn't one. */
export async function saveToFile(): Promise<void> {
  const s = useStore.getState()
  const r = await quickSave(s.doc, s.projectId)
  if (r.needsDialog) useStore.getState().setSaveOpen(true)
  else if (r.ok) useStore.getState().pushToast(`Saved to ${r.name}`, 'info', { id: 'file-saved' })
}

async function persistStorage(ask: boolean) {
  const storage = navigator.storage as (StorageManager & { persist?: () => Promise<boolean>; persisted?: () => Promise<boolean> }) | undefined
  if (!storage?.persisted) return
  try {
    let ok = await storage.persisted()
    if (!ok && ask && storage.persist) ok = await storage.persist()
    useStore.setState({ storagePersisted: ok })
  } catch { /* unsupported: stays unknown */ }
}

async function loadLink(projectId: string) {
  const link = await getFileLink(projectId)
  if (useStore.getState().projectId !== projectId) return
  useStore.setState({ fileLink: link ? { name: link.name, savedAt: link.savedAt } : null, fileDirty: false })
}

function nudge(projectId: string) {
  const s = useStore.getState()
  const t = tally(projectId)
  const now = Date.now()
  if (s.editorSession || s.welcomeOpen || s.saveOpen) return
  if (!s.fileLink) {
    const rule = t.nudged ? LATER_NUDGE : FIRST_NUDGE
    if (t.edits < rule.edits || now - t.since < rule.ms) return
    s.pushToast(
      s.storagePersisted
        ? `“${s.projectName}” is saved in this browser only. Keep a copy on your computer too.`
        : `“${s.projectName}” is saved in this browser only, and browsers can clear site data. Save a copy to your computer.`,
      'warn',
      { id: 'backup-reminder', sticky: true, action: { label: 'Save a copy…', run: () => useStore.getState().setSaveOpen(true) } },
    )
  } else {
    if (!s.fileDirty || t.edits < DIRTY_NUDGE.edits || now - Math.max(t.since, s.fileLink.savedAt) < DIRTY_NUDGE.ms) return
    s.pushToast(`Changes since you saved ${s.fileLink.name} aren't in the file yet.`, 'info', {
      id: 'backup-reminder', sticky: true, action: { label: 'Save (Ctrl+S)', run: () => void saveToFile() },
    })
  }
  t.nudged++
  t.edits = 0
  t.since = now
}

export function initBackup() {
  void persistStorage(false)
  void loadLink(useStore.getState().projectId)
  let asked = false
  onFileSaved((projectId, name, at) => {
    const t = tally(projectId)
    t.edits = 0
    t.since = at
    if (useStore.getState().projectId === projectId) {
      useStore.setState({ fileLink: { name, savedAt: at }, fileDirty: false })
      useStore.getState().dismissToast('backup-reminder')
    }
  })
  useStore.subscribe((state, prev) => {
    if (state.projectId !== prev.projectId) {
      useStore.setState({ fileLink: null, fileDirty: false })
      void loadLink(state.projectId)
      return
    }
    if (state.doc === prev.doc) return
    if (!state.fileDirty) useStore.setState({ fileDirty: true })
    if (!asked) { asked = true; void persistStorage(true) }
    const t = tally(state.projectId)
    const now = Date.now()
    if (now - t.lastEdit > BURST_MS) t.edits++
    t.lastEdit = now
    nudge(state.projectId)
  })
}
