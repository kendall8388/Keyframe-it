import { useStore } from './store'
import type { SkeletonDoc } from './types'

// Undo/redo. Every store action produces a NEW immutable `doc` object (old ones
// are never mutated), so we can keep plain references on the stacks — no cloning,
// and substructure is shared between snapshots, keeping memory low.

const CAP = 80
const COALESCE_MS = 350

let past: SkeletonDoc[] = []
let future: SkeletonDoc[] = []
let lastDoc: SkeletonDoc
let timer: number | undefined
let applying = false // true while WE set the doc (so we ignore our own change)

function updateFlags() {
  useStore.setState({ canUndo: past.length > 0, canRedo: future.length > 0 })
}

/** Push the previously-committed doc onto the undo stack. */
function commit() {
  timer = undefined
  const cur = useStore.getState().doc
  if (cur === lastDoc) return
  past.push(lastDoc)
  if (past.length > CAP) past.shift()
  future = []
  lastDoc = cur
  updateFlags()
}

export function initHistory() {
  lastDoc = useStore.getState().doc
  useStore.subscribe((state, prev) => {
    if (applying) return
    if (state.doc !== prev.doc) {
      if (timer) clearTimeout(timer)
      timer = window.setTimeout(commit, COALESCE_MS)
    }
  })
}

function setDoc(doc: SkeletonDoc) {
  applying = true
  useStore.setState({ doc, selectedKey: null })
  applying = false
  lastDoc = doc
}

export function undo() {
  // flush any pending edit so it becomes its own undo step
  if (timer) {
    clearTimeout(timer)
    commit()
  }
  if (!past.length) return
  future.push(useStore.getState().doc)
  setDoc(past.pop()!)
  updateFlags()
}

export function redo() {
  if (!future.length) return
  past.push(useStore.getState().doc)
  setDoc(future.pop()!)
  updateFlags()
}
