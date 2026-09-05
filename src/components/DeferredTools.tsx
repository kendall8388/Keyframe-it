import { Component, lazy, Suspense, type ReactNode } from 'react'
import { useStore } from '../store'

const ImageEditor = lazy(() => import('./ImageEditor').then(m => ({default:m.ImageEditor})))
const ImageSlicer = lazy(() => import('./ImageSlicer').then(m => ({default:m.ImageSlicer})))
const HelpModal = lazy(() => import('./HelpModal').then(m => ({default:m.HelpModal})))
class ToolBoundary extends Component<{children: ReactNode}, {failed:boolean}> {
  state = {failed:false}
  static getDerivedStateFromError() {return {failed:true}}
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="modal-overlay"><section className="tool-loading" role="alert"><p>This tool could not load. Your project is still open.</p><p>Close this message, save a project backup, then reload and try again.</p><button autoFocus onClick={() => {const s=useStore.getState();s.closeImageEditor();s.closeSlicer();s.setHelpOpen(false)}}>Back to project</button></section></div>
  }
}

/** Subscribe only to dialog visibility; these tools aren't part of the initial editor download. */
export function DeferredTools() {
  const editor = useStore(s => !!s.editorSession)
  const slicer = useStore(s => !!s.slicerSrc)
  const help = useStore(s => s.helpOpen)
  return <ToolBoundary key={String(editor || slicer || help)}><Suspense fallback={<div className="modal-overlay"><p className="tool-loading" role="status">Loading tool…</p></div>}>
    {editor && <ImageEditor />}{slicer && <ImageSlicer />}{help && <HelpModal />}
  </Suspense></ToolBoundary>
}
