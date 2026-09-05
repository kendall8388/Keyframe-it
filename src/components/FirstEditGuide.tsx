import { useStore } from '../store'
import { changeFirstBounce, useFirstEdit } from '../firstEdit'

export function FirstEditGuide() {
  const lesson = useFirstEdit()
  const doc = useStore(s => s.doc), playing = useStore(s => s.playing)
  const height = -(doc.animations.find(a => a.id === 'idle')?.tracks.symbol?.keys.find(k => k.time === 1.2)?.value.y ?? -5)
  const s = useStore.getState()
  return <section className="quick-start" aria-label="Guided first edit">
    <div className="quick-start-head"><strong>Make your first loop</strong><span>Change → Preview → Export</span><button className="quick-start-close" aria-label="Close guided first edit" onClick={() => {s.setQuickStartOpen(false);useFirstEdit.setState({dismissed:true})}}>×</button></div>
    <div className="quick-start-body"><div className="quick-start-copy"><h2>{lesson.exported ? 'Your first animation is exported.' : !lesson.edited ? 'Give the gem a bigger bounce' : !lesson.previewed ? 'See your new motion' : 'Keep the loop you just made'}</h2>
      <p>The gem has three poses: rest at 0s, raised at 1.2s, and rest at 2.4s. Change the middle pose here, then find the same keys in the timeline.</p>
      <label className="first-bounce">Bounce height <input aria-label="Bounce height" type="range" min={5} max={80} step={5} value={height} onChange={e => changeFirstBounce(Number(e.target.value))}/><output>{height}px</output></label>
      <p>{lesson.exported ? 'Try another clip, edit the artwork, or save a checkpoint before experimenting.' : 'This edits real keyframes. You can undo it or keep adjusting in the editor.'}</p></div>
      <div className="quick-start-actions"><button disabled={!lesson.edited} onClick={() => {s.setActiveAnimation('idle'); s.setMode('animate'); s.setPlaying(!playing); if(!playing) useFirstEdit.setState({previewed: true})}}>{playing ? 'Pause preview' : 'Play my bounce'}</button>
        <button className="on" disabled={!lesson.previewed} onClick={() => {s.setPlaying(false); s.setExportOpen(true)}}>Export my loop…</button>
        {lesson.exported && <button onClick={() => useFirstEdit.setState({projectId: null})}>Explore the full workflow</button>}
      </div></div>
  </section>
}
