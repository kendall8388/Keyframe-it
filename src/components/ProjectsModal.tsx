import { useDialogFocus } from './useDialogFocus'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import {
  listProjects,
  deleteProject,
  saveProject,
  type ProjectRecord,
} from '../persistence'
import { exportJSON, toJsonFilename } from '../io'
import { zipSync } from '../zip'

function megabytes(n: number): string {
  return n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
}

/** Every saved project as a .json file, in one zip: the "everything" backup. */
async function backupAll(items: ProjectRecord[]) {
  const seen = new Map<string, number>()
  const enc = new TextEncoder()
  const entries = items.map((p) => {
    let name = toJsonFilename(p.name || 'Untitled')
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    if (n > 1) name = name.replace(/\.json$/i, ` (${n}).json`)
    return { name, data: enc.encode(exportJSON(p.doc)) }
  })
  const bytes = zipSync(entries)
  const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `keyframe-projects-${new Date().toISOString().slice(0, 10)}.zip`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function StorageStatus({ items }: { items: ProjectRecord[] }) {
  const persisted = useStore((s) => s.storagePersisted)
  const [usage, setUsage] = useState('')
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => { if (e.usage) setUsage(`${megabytes(e.usage)} used`) }).catch(() => {})
  }, [items.length])
  const protect = async () => {
    try {
      const ok = await navigator.storage.persist()
      useStore.setState({ storagePersisted: ok })
      if (!ok) useStore.getState().pushToast("This browser didn't agree to keep the site's storage. It decides by how often you use the site; installing Keyframe.it as an app or bookmarking it can help. Keep file copies meanwhile.", 'warn')
    } catch { /* unsupported */ }
  }
  return (
    <div className={'storage-status ' + (persisted ? 'safe' : 'risk')} role="status">
      {persisted ? (
        <span>🔒 This browser has agreed to keep your projects. A file copy (Ctrl+S) is still the best backup.</span>
      ) : (
        <span>
          ⚠ Browsers can clear saved projects when space runs low. Save important work to a file (Ctrl+S), or back up everything below.
          {persisted === false && typeof navigator.storage?.persist === 'function' && <> <button className="linkish" onClick={protect}>Ask to keep them</button></>}
        </span>
      )}
      {usage && <span className="storage-usage">{usage}</span>}
      <button className="mini" disabled={!items.length} onClick={() => void backupAll(items)} title="Download every saved project as .json files in one .zip">
        ⬇ Back up all projects (.zip)
      </button>
    </div>
  )
}

function timeAgo(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export function ProjectsModal() {
  const open = useStore((s) => s.projectsOpen)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog,open)
  const close = () => useStore.getState().setProjectsOpen(false)
  const projectId = useStore((s) => s.projectId)
  const projectName = useStore((s) => s.projectName)
  const setProjectName = useStore((s) => s.setProjectName)
  const restoreProject = useStore((s) => s.restoreProject)
  const newDoc = useStore((s) => s.newDoc)

  const [items, setItems] = useState<ProjectRecord[]>([])

  const refresh = () => listProjects().then(setItems).catch(() => {})
  useEffect(() => {
    if (open) refresh()
  }, [open])

  if (!open) return null

  const saveNow = async () => {
    const s = useStore.getState()
    await saveProject({ id: s.projectId, name: s.projectName, doc: s.doc, updatedAt: Date.now() })
    refresh()
  }

  const load = async (rec: ProjectRecord) => {
    restoreProject(rec.id, rec.name, rec.doc)
    close()
  }

  const remove = async (id: string) => {
    await deleteProject(id)
    refresh()
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} className="modal projects-modal" role="dialog" aria-label="Projects" aria-modal="true" onKeyDown={e => {e.stopPropagation();if(e.key === 'Escape') close()}}>
        <div className="modal-head">
          <span>📁 Projects</span>
          <button className="ob-x" aria-label="Close projects" onClick={close}>✕</button>
        </div>
        <div className="projects-body">
          <div className="hint">
            Your work autosaves to this browser. Open, rename, or start a new project.
          </div>

          <label className="field">
            <span>current</span>
            <input value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          </label>
          <div className="row">
            <button className="mini" onClick={saveNow}>💾 Save now</button>
            <button
              className="mini"
              onClick={() => {
                newDoc()
                close()
              }}
            >
              ＋ New project
            </button>
          </div>

          <StorageStatus items={items} />

          <div className="section-title">Saved projects</div>
          <div className="projects-list">
            {items.length === 0 && <div className="hint">No saved projects yet.</div>}
            {items.map((p) => (
              <div className={'project-row' + (p.id === projectId ? ' current' : '')} key={p.id}>
                <button className="project-open" onClick={() => load(p)} title="Open this project">
                  <span className="pname">{p.name || 'Untitled'}</span>
                  <span className="pmeta">
                    {p.doc.bones.length - 1} bones · {p.doc.animations.length} anims · {timeAgo(p.updatedAt)}
                  </span>
                </button>
                {p.id === projectId && <span className="pcurrent">current</span>}
                <button className="mini danger" onClick={() => remove(p.id)} title="Delete">
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
