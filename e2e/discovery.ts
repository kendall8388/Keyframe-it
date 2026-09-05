import '../src/main'
import { buildSlotSymbolDoc } from '../src/symbol'
import { encodeShare, decodeShare } from '../src/share'
const results=document.querySelector('#results')!
const log=(message:string)=>{results.textContent+='\n'+message}
document.querySelector('#run')!.addEventListener('click',async()=>{
  results.textContent='Running…'
  try {
    const before=(window as any).keyframe
    const result=await before.ready()
    if (!result.ok || (window as any).keyframe===before || typeof (window as any).keyframe.buildAnimation!=='function') throw new Error('Lazy agent bootstrap failed')
    log('PASS root ready() hands over to complete agent API')
    const doc=buildSlotSymbolDoc('gem'), token=await encodeShare(doc), decoded=await decodeShare(token)
    if (JSON.stringify(doc.animations)!==JSON.stringify(decoded.animations) || decoded.images.length!==doc.images.length) throw new Error('Snapshot changed')
    log(`PASS gem snapshot round-trip (${token.length} URL characters)`)
    const link=document.querySelector<HTMLAnchorElement>('#snapshot')!; link.href='/share#v1='+token; link.hidden=false
    log('PASS preview link ready for browser check')
  }catch(e){log('FAIL '+(e instanceof Error?e.message:String(e)))}
})
