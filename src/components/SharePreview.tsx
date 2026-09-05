import { useEffect, useRef, useState } from 'react'
import type { SkeletonDoc } from '../types'
import { encodeShare } from '../share'
import { trackEvent } from '../metrics'
export function SharePreview({doc}: {doc: SkeletonDoc}) {
  const [consent,setConsent] = useState(false), [link,setLink] = useState(''), [status,setStatus] = useState(''), [busy,setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(()=>{ generation.current++; setLink(''); setStatus(''); setBusy(false); setConsent(false); return ()=>{generation.current++} },[doc])
  async function create() {
    const current = ++generation.current; setBusy(true); setStatus('Creating link…')
    try {
      const token = await encodeShare(doc)
      if (current !== generation.current) return
      setLink(`${location.origin}/share#v1=${token}`); setStatus('Link ready. Copy it or open the preview.'); trackEvent('share_created')
    } catch (e) { if (current === generation.current) setStatus(e instanceof Error ? e.message : 'Could not create link.') }
    finally { if (current === generation.current) setBusy(false) }
  }
  return <details className="share-preview"><summary>Share an animation preview</summary>
    <p>Create a snapshot link that anyone with the link can view and remix. It includes all clips and optimized preview artwork (up to 512px), with image layers flattened. Nothing is uploaded; the project travels inside the link. Use project JSON to share original-quality artwork and layers.</p>
    <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} /> Allow anyone with this link to view and remix this snapshot.</label>
    <p><button onClick={create} disabled={!consent || busy}>{busy?'Creating…':'Create share link'}</button></p>
    {link && <><input aria-label="Share preview link" readOnly value={link} onFocus={e=>e.target.select()} style={{width:'100%'}} /><p><button onClick={async()=>{try{await navigator.clipboard.writeText(link);setStatus('Link copied.')}catch{setStatus('Select the link above and copy it manually.')}}}>Copy link</button> <a href={link} target="_blank" rel="noopener">Open preview ↗</a></p><p className="hint">This is a fixed snapshot. Some messaging apps shorten long links. Existing copies cannot be revoked.</p></>}
    <p role="status">{status}</p>
  </details>
}
