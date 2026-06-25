import { useStore } from '../store'
import { InfoDot } from './InfoDot'
import type { SliderProperty } from '../types'

const PROPS: SliderProperty[] = ['rotation', 'x', 'y', 'scaleX', 'scaleY']

/** Sliders dock panel — constraints that apply a frame of another animation on top of the
 *  pose (manual, bone-driven, or keyed). Lives as a tab beside the Inspector. */
export function SlidersPanel() {
  const sliders = useStore((s) => s.doc.sliders ?? [])
  const animations = useStore((s) => s.doc.animations)
  const bones = useStore((s) => s.doc.bones)
  const mode = useStore((s) => s.mode)
  const addSlider = useStore((s) => s.addSlider)
  const deleteSlider = useStore((s) => s.deleteSlider)
  const updateSlider = useStore((s) => s.updateSlider)
  const keySliderFrame = useStore((s) => s.keySliderFrame)

  return (
    <div className="panel tool-panel">
      <div className="sliders-body">
        <div className="im-actions">
          <button className="mini" onClick={addSlider} disabled={!animations.length}>＋ Add slider</button>
          {!animations.length && <span className="pmeta">Create an animation first</span>}
          <InfoDot>
            A <b>slider</b> applies a specific frame of another animation on top of your pose. Set the frame by
            hand, drive it with a control bone, or key it in an animation to reuse motion without copy-pasting keys.
          </InfoDot>
        </div>
        {sliders.length === 0 ? (
          <div className="im-empty">No sliders yet.</div>
        ) : (
          sliders.map((sl) => {
            const src = animations.find((a) => a.id === sl.animationId)
            const dur = src?.duration ?? 0
            return (
              <div className="slider-card" key={sl.id}>
                <div className="slider-card-h">
                  <input className="slider-name" value={sl.name} onChange={(e) => updateSlider(sl.id, { name: e.target.value })} />
                  <button className="mini danger" onClick={() => deleteSlider(sl.id)} title="Delete slider">✕</button>
                </div>
                <label className="field"><span>animation</span>
                  <select value={sl.animationId} onChange={(e) => updateSlider(sl.id, { animationId: e.target.value })}>
                    <option value="">(none)</option>
                    {animations.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
                  </select>
                </label>
                <label className="field"><span>frame</span>
                  <input type="range" min={0} max={Math.max(0.001, dur)} step={0.01} value={Math.min(sl.frame, dur)} onChange={(e) => updateSlider(sl.id, { frame: +e.target.value })} disabled={!!sl.boneId} />
                  <span className="range-val">{sl.frame.toFixed(2)}s</span>
                </label>
                <label className="field"><span>mix</span>
                  <input type="range" min={0} max={1} step={0.05} value={sl.mix} onChange={(e) => updateSlider(sl.id, { mix: +e.target.value })} />
                  <span className="range-val">{Math.round(sl.mix * 100)}%</span>
                </label>
                <label className="field"><span>drive bone</span>
                  <select value={sl.boneId ?? ''} onChange={(e) => updateSlider(sl.id, { boneId: e.target.value || undefined })}>
                    <option value="">— manual —</option>
                    {bones.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
                  </select>
                </label>
                {sl.boneId && (
                  <>
                    <label className="field"><span>property</span>
                      <select value={sl.property ?? 'rotation'} onChange={(e) => updateSlider(sl.id, { property: e.target.value as SliderProperty })}>
                        {PROPS.map((p) => (<option key={p} value={p}>{p}</option>))}
                      </select>
                    </label>
                    <div className="ie-group">
                      <label className="field tiny"><span>in min</span><input className="ie-num" type="number" value={sl.inMin ?? 0} onChange={(e) => updateSlider(sl.id, { inMin: +e.target.value })} /></label>
                      <label className="field tiny"><span>in max</span><input className="ie-num" type="number" value={sl.inMax ?? 360} onChange={(e) => updateSlider(sl.id, { inMax: +e.target.value })} /></label>
                    </div>
                    <div className="slider-hint">{sl.property ?? 'rotation'} {sl.inMin ?? 0}→{sl.inMax ?? 360} maps to frame 0→{dur.toFixed(2)}s</div>
                  </>
                )}
                {mode === 'animate' && (
                  <button className="mini wide" onClick={() => keySliderFrame(sl.id)} title="Key this slider's frame at the playhead of the current animation">
                    ◆ Key frame at playhead
                  </button>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
