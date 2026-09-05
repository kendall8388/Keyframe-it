import { useEffect, useRef, useState } from 'react'
import type { SkeletonDoc } from '../types'
import type { ExportIssue } from '../exportChecks'
export function ExportReview({doc, animationId, skinId, issues}: {doc: SkeletonDoc; animationId: string | null; skinId: string | null; issues: ExportIssue[]}) {
  const [preview,setPreview] = useState(''), [status,setStatus] = useState(''), [busy,setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(() => {generation.current++;setPreview('');setStatus('');setBusy(false);return () => {generation.current++}},[doc,animationId,skinId])
  const anim = doc.animations.find(a => a.id === animationId) ?? doc.animations[0]
  return <details className="export-review" open><summary>Before you export</summary>
    {issues.length ? <ul>{issues.map((issue,i) => <li key={i}><b>{issue.severity === 'error' ? 'Fix required: ' : 'Check: '}</b>{issue.message}</li>)}</ul> : <p>No missing image references or invalid export settings found.</p>}
    <p className="hint">Inspect 12 sampled poses for empty frames and artwork touching the edges. This is a sample check, not a guarantee for every frame or the target game runtime.</p>
    <button disabled={busy || !anim} onClick={async () => {const current = ++generation.current;setBusy(true); setStatus('Checking artwork and rendering poses…'); try {const {renderContactSheet} = await import('../export'); const result = await renderContactSheet(doc,anim,{samples:12,size:180,skinId}); if(current !== generation.current) return; setPreview(result.dataUrl); setStatus(`${result.edgeFrames.length} sampled poses touch the edge; ${result.emptyFrames.length} are empty. ${result.edgeFrames.length ? 'Inspect possible clipping.' : 'Review the poses below.'}`)} catch(e) {if(current === generation.current) setStatus((e as Error).message)} finally {if(current === generation.current) setBusy(false)}}}>{busy ? 'Checking…' : 'Check preview frames'}</button>
    <p role="status">{status}</p>{preview && <img src={preview} alt="Twelve sampled animation poses with timestamps for export review" style={{width:'100%',height:'auto'}}/>}
  </details>
}
