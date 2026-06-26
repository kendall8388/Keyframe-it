import { useStore } from './store'
import { saveProject, loadProject, listProjects, getLastProjectId, setLastProjectId } from './persistence'

// Project TABS: several projects open at once, persisted so they reopen on reload. The active tab's
// doc IS the store's `doc`; switching tabs saves the current one and loads another (see store
// switchTab/closeTab/newTab). This module restores the open tabs on boot and keeps the list + the
// active id persisted to localStorage as you work.

type Tab = { id: string; name: string }
const LS = 'kf:openTabs'

/** A tab's display label: the saved project name, falling back to the document's own name. */
function labelOf(s: ReturnType<typeof useStore.getState>): string {
  return s.projectName && s.projectName !== 'Untitled' ? s.projectName : s.doc.name || 'Untitled'
}

function persist() {
  const s = useStore.getState()
  try {
    localStorage.setItem(LS, JSON.stringify({ tabs: s.openTabs, active: s.projectId }))
    setLastProjectId(s.projectId)
  } catch { /* quota / private mode */ }
}

/** Make sure the active project is in the tab list with an up-to-date name. Returns true if changed. */
function syncTab(): boolean {
  const s = useStore.getState()
  const label = labelOf(s)
  const i = s.openTabs.findIndex((t) => t.id === s.projectId)
  if (i < 0) { useStore.setState({ openTabs: [...s.openTabs, { id: s.projectId, name: label }] }); return true }
  if (s.openTabs[i].name !== label) {
    const tabs = s.openTabs.slice(); tabs[i] = { id: s.projectId, name: label }
    useStore.setState({ openTabs: tabs }); return true
  }
  return false
}

export async function initTabs() {
  const welcome = () => useStore.getState().setWelcomeOpen(true)
  let booted = false
  try {
    const parsed = JSON.parse(localStorage.getItem(LS) || 'null') as { tabs?: Tab[]; active?: string } | null
    if (parsed?.tabs?.length) {
      const exist = new Set((await listProjects()).map((p) => p.id)) // drop tabs whose project was deleted
      const open = parsed.tabs.filter((t) => exist.has(t.id))
      if (open.length) {
        const activeId = open.some((t) => t.id === parsed.active) ? parsed.active! : open[0].id
        const rec = await loadProject(activeId)
        if (rec) { useStore.getState().restoreProject(rec.id, rec.name, rec.doc); useStore.setState({ openTabs: open }); booted = true }
      }
    }
  } catch { /* ignore */ }

  if (!booted) {
    const last = getLastProjectId()
    const rec = last ? await loadProject(last).catch(() => undefined) : undefined
    if (rec) {
      useStore.getState().restoreProject(rec.id, rec.name, rec.doc)
      useStore.setState({ openTabs: [{ id: rec.id, name: rec.name }] })
      booted = true
    } else {
      welcome() // first run: keep the single initial tab; Welcome fills it
    }
  }
  persist()

  // keep the tab list synced with the active project (name follows renames / doc loads) + persist
  useStore.subscribe((s, prev) => {
    const idChanged = s.projectId !== prev.projectId
    // the active project changed (new tab / switch / open file) → persist the OUTGOING one so its
    // latest doc isn't lost (the debounced autosave may not have fired yet)
    if (idChanged) {
      saveProject({ id: prev.projectId, name: prev.projectName, doc: prev.doc, updatedAt: Date.now() }).catch(() => {})
    }
    const nameChanged = s.projectName !== prev.projectName
    const docNameChanged = s.doc !== prev.doc && s.doc.name !== prev.doc.name
    if (idChanged || nameChanged || docNameChanged) {
      const changed = syncTab()
      if (idChanged || nameChanged || changed) persist()
    } else if (s.openTabs !== prev.openTabs) {
      persist()
    }
  })
}
