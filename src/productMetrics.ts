import { useStore } from './store'
import { trackEvent } from './metrics'
import type { SkeletonDoc } from './types'

export function hasKeyedAnimation(doc: SkeletonDoc): boolean {
  return doc.animations.some(a => Object.values(a.tracks).some(t => t.keys.length > 0))
}

/** Do not treat restored projects, imported docs or example loading as creation. */
export function initProductMetrics() {
  trackEvent('editor_ready')
  const edited = new Set<string>()
  return useStore.subscribe((s, previous) => {
    if (s.doc === previous.doc || s.projectId !== previous.projectId || edited.has(s.projectId)) return
    if (s.doc.animations === previous.doc.animations || !hasKeyedAnimation(s.doc)) return
    edited.add(s.projectId)
    trackEvent('first_animation_edit', { hadAnimation: hasKeyedAnimation(previous.doc) })
  })
}
