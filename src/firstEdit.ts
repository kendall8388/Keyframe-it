import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useStore } from './store'
import { flushHistory } from './history'
import { trackEvent } from './metrics'

type FirstEditState = {projectId: string | null; edited: boolean; previewed: boolean; exported: boolean}
export const useFirstEdit = create<FirstEditState>()(persist<FirstEditState>(() => ({projectId: null, edited: false, previewed: false, exported: false}), {name:'kf:first-edit'}))
export function startFirstEdit(load = true) {
  if (load) useStore.getState().loadSlotSymbol('gem')
  const s = useStore.getState()
  s.setWelcomeOpen(false); s.setQuickStartOpen(true); s.setActiveAnimation('idle'); s.setMode('animate'); s.setPlaying(false); s.selectBone('symbol'); s.setPlayhead(1.2)
  useFirstEdit.setState({projectId: s.projectId, edited: false, previewed: false, exported: false})
  trackEvent('first_edit_started')
}
export function changeFirstBounce(height: number) {
  const s = useStore.getState()
  if (s.projectId !== useFirstEdit.getState().projectId || !Number.isFinite(height)) return
  if (!s.doc.animations.find(a => a.id === 'idle')?.tracks.symbol) return
  flushHistory()
  useStore.setState({doc: {...s.doc, animations: s.doc.animations.map(a => a.id !== 'idle' ? a : {...a, tracks: {...a.tracks, symbol: {...a.tracks.symbol, keys: a.tracks.symbol.keys.map(k => k.time === 1.2 ? {...k, value: {...k.value, y: -Math.max(5, Math.min(80, height))}} : k)}}})}})
  s.setActiveAnimation('idle'); s.setPlayhead(1.2); s.setPlaying(false)
  useFirstEdit.setState({edited: height !== 5, previewed: false, exported: false})
  flushHistory()
}
export function completeFirstExport(projectId: string) {
  const lesson = useFirstEdit.getState()
  if (lesson.projectId === projectId && lesson.edited && lesson.previewed) {useFirstEdit.setState({exported: true}); trackEvent('first_edit_completed')}
}
