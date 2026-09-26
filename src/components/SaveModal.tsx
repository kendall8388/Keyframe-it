import { useDialogFocus } from './useDialogFocus'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { saveDocument, toJsonFilename } from '../io'

const NATIVE = typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'

export function SaveModal() {
  const open = useStore((s) => s.saveOpen)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog,open)
  const close = () => useStore.getState().setSaveOpen(false)
  const projectName = useStore((s) => s.projectName)
  const setProjectName = useStore((s) => s.setProjectName)

  const [name, setName] = useState(projectName)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // refresh the field to the current project name each time the dialog opens
  useEffect(() => {
    if (open) {
      setName(useStore.getState().projectName || 'character')
      setStatus('')
      setTimeout(() => inputRef.current?.select(), 30)
    }
  }, [open])

  if (!open) return null

  const save = async () => {
    const trimmed = name.trim() || 'character'
    setProjectName(trimmed) // keep the project + autosave in sync with the chosen name
    setBusy(true)
    setStatus('Saving…')
    try {
      const r = await saveDocument(useStore.getState().doc, trimmed, useStore.getState().projectId)
      if (r.aborted) {
        setStatus('Cancelled.')
      } else {
        setStatus(`Saved ${r.name}`)
        setTimeout(close, 700)
      }
    } catch (e) {
      setStatus('Failed: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} className="modal save-modal" role="dialog" aria-label="Save document" aria-modal="true" onKeyDown={e => {e.stopPropagation();if(e.key === 'Escape') close()}}>
        <div className="modal-head">
          <span>💾 Save document</span>
          <button className="ob-x" aria-label="Close save document" onClick={close}>✕</button>
        </div>
        <div className="ai-body">
          <label className="field">
            <span>file name</span>
            <input
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !busy && save()}
              placeholder="character"
            />
          </label>
          <div className="hint">
            Saves <b>{toJsonFilename(name)}</b>.{' '}
            {NATIVE
              ? 'Your browser will ask where to put it. After that, Ctrl+S saves straight to that file, even after a reload.'
              : 'It downloads to your default downloads folder.'}{' '}
            This name also becomes the project name.
          </div>
          <div className="export-actions">
            <button onClick={close}>Cancel</button>
            <button className="accent on" disabled={busy || !name.trim()} onClick={save}>
              {busy ? 'Saving…' : '💾 Save'}
            </button>
          </div>
          {status && <div className="export-status">{status}</div>}
        </div>
      </div>
    </div>
  )
}
