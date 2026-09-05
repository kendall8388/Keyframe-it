import { useStore } from './store'
import type { SkeletonDoc } from './types'

// Undo/redo, scoped PER PROJECT TAB. Every store action produces a NEW immutable `doc` object (old
// ones are never mutated), so we keep plain references on the stacks — no cloning, substructure is
// shared between snapshots. Each open tab (projectId) has its own past/future stacks, swapped in when
// you switch tabs, so Undo always affects the project you're looking at.

const CAP = 80
const COALESCE_MS = 350

type Stack = { past: SkeletonDoc[]; future: SkeletonDoc[]; lastDoc: SkeletonDoc }
const stacks = new Map<string, Stack>()
let cur: Stack
let curId: string
let timer: number | undefined
let applying = false // true while WE set the doc (so we ignore our own change)

function updateFlags() {
  useStore.setState({ canUndo: cur.past.length > 0, canRedo: cur.future.length > 0 })
}

/** Push the previously-committed doc onto the undo stack. */
function commit() {
  timer = undefined
  const doc = useStore.getState().doc
  if (doc === cur.lastDoc) return
  cur.past.push(cur.lastDoc)
  if (cur.past.length > CAP) cur.past.shift()
  cur.future = []
  cur.lastDoc = doc
  updateFlags()
}

function stackFor(id: string, doc: SkeletonDoc): Stack {
  let st = stacks.get(id)
  if (!st) { st = { past: [], future: [], lastDoc: doc }; stacks.set(id, st) }
  else st.lastDoc = doc // re-entering a tab: track its current doc reference
  return st
}

export function initHistory() {
  const s = useStore.getState()
  curId = s.projectId
  cur = stackFor(curId, s.doc)
  useStore.subscribe((state, prev) => {
    if (state.projectId !== prev.projectId) {
      // switched tabs → flush the pending edit on the old tab, then swap stacks
      if (timer) { clearTimeout(timer); commit() }
      curId = state.projectId
      cur = stackFor(curId, state.doc)
      updateFlags()
      return
    }
    if (applying) return
    if (state.doc !== prev.doc) {
      if (timer) clearTimeout(timer)
      timer = window.setTimeout(commit, COALESCE_MS)
    }
  })
}

/** Drop a closed tab's undo stacks (free memory). */
export function dropHistory(id: string) {
  stacks.delete(id)
}

/** Keep a complete scripted command separate from neighboring edits in Undo. */
export function flushHistory() {
  if (cur && timer) { clearTimeout(timer); commit() }
}

function setDoc(doc: SkeletonDoc) {
  applying = true
  useStore.setState({ doc, selectedKey: null })
  applying = false
  cur.lastDoc = doc
}

export function undo() {
  if (timer) { clearTimeout(timer); commit() } // flush pending edit as its own step
  if (!cur.past.length) return
  cur.future.push(useStore.getState().doc)
  setDoc(cur.past.pop()!)
  updateFlags()
}

export function redo() {
  if (!cur.future.length) return
  cur.past.push(useStore.getState().doc)
  setDoc(cur.future.pop()!)
  updateFlags()
}
