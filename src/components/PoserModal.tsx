import { useState } from 'react'
import { useStore } from '../store'

export function PoserModal() {
  const open = useStore((s) => s.poserOpen)
  const poses = useStore((s) => s.doc.poses ?? [])
  const mode = useStore((s) => s.mode)
  const close = () => useStore.getState().setPoserOpen(false)

  const [name, setName] = useState('')
  const [dur, setDur] = useState(1.5)
  const [loop, setLoop] = useState(true)
  const [off, setOff] = useState<Record<string, boolean>>({}) // ids explicitly deselected

  if (!open) return null

  const isSel = (id: string) => !off[id]
  const selected = poses.filter((p) => isSel(p.id))

  const capture = () => {
    useStore.getState().capturePose(name.trim() || `pose ${poses.length + 1}`)
    setName('')
  }
  const build = () => {
    if (selected.length < 1) return
    useStore.getState().buildPosesAnimation(selected.map((p) => p.id), Math.max(0.1, dur), loop)
    close()
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal poser-modal">
        <div className="modal-head">
          <span>🤸 Poser</span>
          <button className="ob-x" onClick={close}>✕</button>
        </div>
        <div className="ai-body">
          <div className="hint">
            Arrange the character into a key pose, then <b>Capture</b> it. Capture a few poses,
            then <b>Build animation</b> to interpolate between them — classic pose-to-pose. Pose
            the bones in <b>Setup</b> mode (or scrub an existing animation in Animate mode).
          </div>

          <div className="row">
            <input
              className="poser-name"
              placeholder={`pose ${poses.length + 1}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && capture()}
            />
            <button className="mini accent" onClick={capture}>📸 Capture current pose</button>
          </div>

          {poses.length === 0 ? (
            <div className="poser-empty">No poses yet. Pose the rig, then capture.</div>
          ) : (
            <ul className="poser-list">
              {poses.map((p, i) => (
                <li key={p.id}>
                  <label className="poser-pick">
                    <input
                      type="checkbox"
                      checked={isSel(p.id)}
                      onChange={(e) => setOff((o) => ({ ...o, [p.id]: !e.target.checked }))}
                    />
                    <span className="poser-num">{i + 1}</span>
                    <span className="poser-pname">{p.name}</span>
                  </label>
                  <button className="mini" onClick={() => useStore.getState().applyPose(p.id)} title="Load this pose into the setup pose to view/tweak">
                    Apply
                  </button>
                  <button className="mini danger" onClick={() => useStore.getState().deletePose(p.id)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="poser-build">
            <label className="field">
              <span>duration (s)</span>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={dur}
                onChange={(e) => setDur(parseFloat(e.target.value) || 0.1)}
              />
            </label>
            <label className="onion-toggle">
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
              Loop (return to the first pose)
            </label>
          </div>

          <div className="export-actions">
            <button onClick={close}>Close</button>
            <button className="accent on" disabled={selected.length < 1} onClick={build}>
              🎬 Build animation from {selected.length} pose{selected.length === 1 ? '' : 's'}
            </button>
          </div>
          {mode !== 'setup' && (
            <div className="export-status">Tip: switch to Setup mode to pose bones freely before capturing.</div>
          )}
        </div>
      </div>
    </div>
  )
}
