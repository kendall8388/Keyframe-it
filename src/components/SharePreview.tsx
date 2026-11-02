import { useEffect, useRef, useState } from 'react'
import type { SkeletonDoc } from '../types'
import { decodeShare, encodeShare } from '../share'
import { trackEvent } from '../metrics'
import { managedShareUrl, prepareManagedShare, rememberManagedShare } from '../shareManagement'
export function SharePreview({doc}: {doc: SkeletonDoc}) {
  const [consent,setConsent] = useState(false), [link,setLink] = useState(''), [status,setStatus] = useState(''), [busy,setBusy] = useState(false)
  const generation = useRef(0)
  const [hosted,setHosted] = useState(true)
  useEffect(()=>{ generation.current++; setLink(''); setStatus(''); setBusy(false); setConsent(false); return ()=>{generation.current++} },[doc])
  async function create() {
    const current = ++generation.current; setBusy(true); setStatus('Creating link…')
    try {
      const token = await encodeShare(doc)
      if (current !== generation.current) return
      let url = `${location.origin}/share#v1=${token}`
      if (hosted) {
        const snapshot = await decodeShare(token)
        const { renderFramePng } = await import('../export')
        const anim = snapshot.animations[0] ?? null
        const thumbnail = await renderFramePng(snapshot,anim,anim ? anim.duration / 2 : 0,600)
        if (current !== generation.current) return
        const management = await prepareManagedShare(snapshot.name || 'Shared animation')
        const response = await fetch('/api/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,thumbnail:thumbnail.dataUrl,managementToken:management.managementToken})})
        if (!response.ok) {let error = 'Hosted sharing is unavailable here. Choose a snapshot link below, or try on the live site.'; try {error = (await response.json()).error || error} catch {} throw new Error(error)}
        const published = await response.json()
        if (published.id !== management.id || published.url !== managedShareUrl(management) || !published.managed) throw new Error('The sharing service could not confirm this link’s management key. Check Shared links before trying again.')
        rememberManagedShare({ ...management, status: 'published' })
        url = published.url
      }
      if (current !== generation.current) return
      setLink(url); setStatus('Link ready. Copy it or open the preview.'); trackEvent('share_created',{kind:hosted?'hosted':'snapshot'})
    } catch (e) { if (current === generation.current) setStatus(e instanceof Error ? e.message : 'Could not create link.') }
    finally { if (current === generation.current) setBusy(false) }
  }
  return <details className="share-preview"><summary>Share an animation preview</summary>
    <p>Share all clips and optimized preview artwork (up to 512px), with image layers flattened. Use project JSON to share original-quality artwork and layers.</p>
    <label>Link type <select disabled={busy} value={hosted?'hosted':'snapshot'} onChange={e=>{generation.current++;setHosted(e.target.value === 'hosted');setConsent(false);setLink('');setStatus('')}}><option value="hosted">Short link with social thumbnail</option><option value="snapshot">Long snapshot link — no upload</option></select></label>
    <p>{hosted ? 'Uploads a fixed, publicly accessible snapshot and thumbnail to Keyframe.it hosting. Anyone with the link can view, copy and remix it. Only share artwork you have permission to publish.' : 'Nothing is uploaded. The project travels inside the link, which some messaging apps may truncate.'}</p>
    {hosted && <p className="hint">You can unpublish new hosted links from <a href="/shares" target="_blank" rel="noopener">Your shared links ↗</a>. Back up the private management keys there before clearing browser storage.</p>}
    <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} /> Allow anyone with this link to view and remix this snapshot.</label>
    <p><button onClick={create} disabled={!consent || busy}>{busy?'Creating…':'Create share link'}</button></p>
    {link && <><input aria-label="Share preview link" readOnly value={link} onFocus={e=>e.target.select()} style={{width:'100%'}} /><p><button onClick={async()=>{try{await navigator.clipboard.writeText(link);setStatus('Link copied.')}catch{setStatus('Select the link above and copy it manually.')}}}>Copy link</button> <a href={link} target="_blank" rel="noopener">Open preview ↗</a></p><p className="hint">This is a fixed snapshot, not a live project. {hosted ? 'Unpublishing stops the Studio link; existing copies and remixes cannot be recalled.' : 'Existing copies cannot be revoked.'}</p></>}
    <p role="status">{status}</p>
  </details>
}
