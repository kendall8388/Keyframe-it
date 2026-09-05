import { useEffect, useRef, useState } from 'react'
import { useDialogFocus } from './useDialogFocus'
import { useStore } from '../store'
import { deleteCheckpoint, listCheckpoints, saveCheckpoint, type Checkpoint } from '../checkpoints'
import { trackEvent } from '../metrics'

export function Checkpoints() {
  const projectId = useStore(s => s.projectId)
  const [open, setOpen] = useState(false)
  return <><button title="Save and restore named project versions" onClick={() => setOpen(true)}>Checkpoints</button>
    {open && <CheckpointDialog key={projectId} projectId={projectId} close={() => setOpen(false)} />}</>
}
function CheckpointDialog({projectId, close}: {projectId: string; close: () => void}) {
  const dialog = useRef<HTMLElement>(null)
  useDialogFocus(dialog,true)
  const [records, setRecords] = useState<Checkpoint[]>([]), [name, setName] = useState(''), [busy, setBusy] = useState(false), [status, setStatus] = useState('')
  useEffect(() => { let live = true; void listCheckpoints(projectId).then(r => { if (live) setRecords(r) }, () => { if (live) setStatus('Checkpoint storage is unavailable. Save a project JSON backup instead.') }); return () => {live = false} }, [projectId])
  async function save() {
    setBusy(true)
    try {
      const record = await saveCheckpoint(projectId, name, useStore.getState().doc)
      setRecords(r => [record, ...r]); setName(''); setStatus('Checkpoint saved in this browser.'); trackEvent('checkpoint_saved')
    } catch (e) { setStatus((e as Error).message) } finally {setBusy(false)}
  }
  return <div className="modal-overlay" onKeyDown={e => {e.stopPropagation(); if (e.key === 'Escape') close()}} onPointerDown={e => {if (e.target === e.currentTarget) close()}}>
    <section ref={dialog} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-labelledby="checkpoint-title" style={{maxWidth:580}} onKeyDown={e => {e.stopPropagation();if (e.key === 'Escape') close()}}>
      <div className="modal-head"><span id="checkpoint-title">Project checkpoints</span><button aria-label="Close checkpoints" onClick={close}>×</button></div>
      <div className="export-body"><p>Save a named version before experimenting. Opening a checkpoint creates a new project tab and keeps your current work.</p>
        <label>Checkpoint name <input autoFocus maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Before changing the walk cycle" onKeyDown={e => {if(e.key === 'Enter' && name.trim() && !busy) void save()}} /></label>
        <button disabled={busy || !name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save checkpoint'}</button>
        <p className="hint">Stored on this device. Clearing browser data removes checkpoints. Save project JSON for a portable backup.</p>
        <div className="checkpoint-list">{records.length === 0 && <p>No checkpoints for this project yet.</p>}{records.map(r => <article key={r.id}>
          <div><strong>{r.name}</strong><br/><small>{new Date(r.createdAt).toLocaleString()}</small></div>
          <button onClick={() => {useStore.getState().loadDoc({...r.doc, name: `${r.doc.name} — ${r.name}`}); trackEvent('checkpoint_restored'); close()}}>Open copy</button>
          <button aria-label={`Delete checkpoint ${r.name}`} onClick={async () => {if(!confirm(`Delete checkpoint “${r.name}”?`)) return; try {await deleteCheckpoint(r.id); setRecords(items => items.filter(i => i.id !== r.id))} catch {setStatus('Could not delete checkpoint.')}}}>Delete</button>
        </article>)}</div><p role="status">{status}</p>
      </div>
    </section>
  </div>
}
