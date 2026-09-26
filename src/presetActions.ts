import { useStore } from './store'
import { flushHistory } from './history'
import { buildPresetAnimation, detectRoles, type PresetOptions, type RoleMap } from './motionPresets'

// The bone mapping someone corrected in the presets dialog, per project, for this session.
const memo = new Map<string, RoleMap>()

export function rolesFor(projectId: string): RoleMap {
  const s = useStore.getState()
  const saved = memo.get(projectId)
  if (saved) {
    // drop bones deleted since
    const ids = new Set(s.doc.bones.map((b) => b.id))
    const clean: RoleMap = {}
    for (const [k, v] of Object.entries(saved)) {
      if (Array.isArray(v)) { const t = v.filter((id) => ids.has(id)); if (t.length) clean.tail = t }
      else if (typeof v === 'string' && ids.has(v)) (clean as Record<string, string>)[k] = v
    }
    return clean
  }
  return detectRoles(s.doc)
}
export function rememberRoles(projectId: string, roles: RoleMap) { memo.set(projectId, roles) }

/** Add a preset as a new clip on the open project (one undo step), select it and play it. */
export function addPresetClip(presetId: string, opts: PresetOptions = {}) {
  const s = useStore.getState()
  if (s.editorSession) throw new Error('Apply or close the image editor first')
  const anim = buildPresetAnimation(s.doc, presetId, { roles: rolesFor(s.projectId), ...opts })
  flushHistory()
  useStore.setState({
    doc: { ...s.doc, animations: [...s.doc.animations, anim] },
    activeAnimationId: anim.id, mode: 'animate', playhead: 0, playing: true, welcomeOpen: false,
  })
  flushHistory()
  return anim
}
