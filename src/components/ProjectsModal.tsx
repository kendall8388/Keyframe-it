import { useDialogFocus } from './useDialogFocus'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import {
  listProjects,
  deleteProject,
  saveProject,
  type ProjectRecord,
} from '../persistence'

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
