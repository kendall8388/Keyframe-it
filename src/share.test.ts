import { describe, expect, it } from 'vitest'
import { encodeShare, decodeShare, validateShareDoc, MAX_SHARE_BYTES } from './share'
import type { SkeletonDoc } from './types'
const transform = {x:0,y:0,rotation:0,scaleX:1,scaleY:1}
const sample = (): SkeletonDoc => ({version:1,name:'A <shared> loop',bones:[{id:'root',name:'root',parentId:null,length:30,setup:transform}],slots:[],images:[],animations:[{id:'idle',name:'idle',duration:2,tracks:{root:{boneId:'root',keys:[{time:0,value:transform,easing:'linear'}]}}}]})
describe('share snapshots',()=>{
  it('round-trips animation data without modifying the original',async()=>{
    const original=sample(), before=JSON.stringify(original)
    expect(await decodeShare(await encodeShare(original))).toEqual(original)
    expect(JSON.stringify(original)).toBe(before)
  })
  it('strips hidden image sources and requires embedded raster artwork',()=>{
    const doc=sample(); doc.images=[{id:'art',name:'art',width:1,height:1,src:'data:image/png;base64,AAAA',themeBase:'secret',psdSource:'private.psd'}]
    const clean=validateShareDoc(JSON.stringify(doc)); expect(clean.images[0]).not.toHaveProperty('themeBase'); expect(clean.images[0]).not.toHaveProperty('psdSource')
    doc.images[0].src='https://example.com/tracker.png'; expect(()=>validateShareDoc(JSON.stringify(doc))).toThrow('embedded')
  })
  it('rejects malformed links, invalid transforms and prototype properties',async()=>{
    await expect(decodeShare('bad!')).rejects.toThrow()
    await expect(decodeShare('aaaa')).rejects.toThrow()
    const doc=sample(); doc.bones[0].setup = null as any; expect(()=>validateShareDoc(JSON.stringify(doc))).toThrow('bone')
    expect(()=>validateShareDoc('{"__proto__":{}}')).toThrow('property')
  })
  it('bounds expanded compressed data before parsing',async()=>{
    const bytes=new Uint8Array(await new Response(new Blob([' '.repeat(MAX_SHARE_BYTES+1)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
    const token=Buffer.from(bytes).toString('base64url')
    await expect(decodeShare(token)).rejects.toThrow('too large')
  })
})
