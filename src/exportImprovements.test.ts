import { describe, expect, it } from 'vitest'
import { animationBounds } from './engine/bounds'
import { exportChecks } from './exportChecks'
import { buildSpineSkeleton } from './spineExport'
import { buildSpineBinary } from './spineBinary'
import { bone, core, doc, image, parseBinary, parseJson, setup, slot } from './testkit'
import { poseWorld, resolveDeformPosed } from './engine/pose'
import { skinVerticesDeformed } from './engine/skin'
import type { Mesh } from './types'

describe('export reliability', () => {
  it('frames deformed geometry and a fast pose between the old ten samples', () => {
    const d = doc({images:[image('img')],slots:[slot('s','root','img',0)],animations:[{id:'a',name:'a',duration:1,tracks:{root:{boneId:'root',keys:[{time:0,value:setup(),easing:'step'},{time:.05,value:setup({x:500}),easing:'step'},{time:.08,value:setup(),easing:'step'},{time:1,value:setup(),easing:'linear'}]}}}]})
    const bounds = animationBounds(d,d.animations[0],null,60)
    expect(bounds.x + bounds.w).toBeGreaterThanOrEqual(516)
    d.slots[0].mesh = {vertices:[{x:-16,y:-16},{x:220,y:-16},{x:16,y:16}],uvs:[{u:0,v:0},{u:1,v:0},{u:1,v:1}],triangles:[0,1,2],cols:0,rows:0}
    expect(animationBounds(d,null,null).w).toBe(236)
  })
  it('finds missing swap artwork and inverse masks before export', () => {
    const d = doc({slots:[slot('s','root',null,0,{clip:{points:[{x:0,y:0},{x:1,y:0},{x:0,y:1}],inverse:true}})],animations:[{id:'a',name:'a',duration:1,tracks:{},attachmentTracks:{s:{slotId:'s',keys:[{time:0,imageId:'missing'}]}}}]})
    const issues = exportChecks(d,'spine',30,320,'a')
    expect(issues.some(i => i.severity === 'error' && i.message.includes('missing artwork'))).toBe(true)
    expect(issues.some(i => i.message.includes('inverse'))).toBe(true)
  })
  it('weighted FFD matches editor vertices in both the JSON and binary Spine runtime', () => {
    const vertices = [{x:-16,y:-16},{x:16,y:-16},{x:16,y:16}]
    const mesh: Mesh = {vertices,uvs:[{u:0,v:0},{u:1,v:0},{u:1,v:1}],triangles:[0,1,2],cols:0,rows:0,weights:vertices.map(v=>[{boneId:'arm',weight:.6,bindX:v.x,bindY:v.y},{boneId:'root',weight:.4,bindX:v.x+30,bindY:v.y}])}
    const d = doc({bones:[bone('root',null),bone('arm','root',{x:30})],images:[image('img')],slots:[slot('s','arm','img',0,{mesh})],animations:[{id:'a',name:'a',duration:1,tracks:{arm:{boneId:'arm',keys:[{time:0,value:setup({x:30}),easing:'linear'},{time:1,value:setup({x:30,rotation:25}),easing:'linear'}]}},deformTracks:{s:{slotId:'s',keys:[{time:0,vertices,easing:'linear'},{time:1,vertices:vertices.map(v=>({x:v.x+12,y:v.y-8})),easing:'linear'}]}}}]})
    const exported = buildSpineSkeleton(d,'4.2')
    const regions = [{name:'img',w:32,h:32}]
    for (const data of [parseJson(exported,regions),parseBinary(buildSpineBinary(exported),regions)]) {
      const skeleton = new core.Skeleton(data)
      for (const time of [0,.5,1]) {
        skeleton.setToSetupPose()
        data.animations[0].apply(skeleton,0,time,false,[],1,core.MixBlend.replace,core.MixDirection.mixIn)
        skeleton.updateWorldTransform(core.Physics.none)
        const target = skeleton.slots[0], attachment = target.getAttachment() as core.MeshAttachment
        const actual = new Float32Array(attachment.worldVerticesLength)
        attachment.computeWorldVertices(target,0,actual.length,actual,0,2)
        const expected = skinVerticesDeformed(d,d.slots[0],mesh,poseWorld(d,d.animations[0],time),resolveDeformPosed(d,d.animations[0],'s',time,vertices))
        expected.forEach((v,i)=>{expect(actual[i*2]).toBeCloseTo(v.x,1);expect(actual[i*2+1]).toBeCloseTo(-v.y,1)})
      }
    }
  })
  it('a mirrored bone swaying across 0° never flips its children between baked frames', () => {
    // scaleX -1 decomposes to rotation ±180 with a negative scaleY; when the sway crosses 0 that angle
    // crossed ±180 and the runtime swept the bone through 0° between two keys, turning the chain upside down
    const keys = Array.from({length:31},(_,i)=>({time:i/30,value:setup({scaleX:-1,rotation:6*Math.sin(i/30*Math.PI*2)}),easing:'linear' as const}))
    const d = doc({bones:[bone('root',null),bone('wisp','root',{scaleX:-1}),bone('tip','wisp',{x:30})],animations:[{id:'a',name:'a',duration:1,tracks:{wisp:{boneId:'wisp',keys}}}]})
    const data = parseJson(buildSpineSkeleton(d,'4.2'))
    const skeleton = new core.Skeleton(data)
    const tip = skeleton.findBone('tip')!
    for (let i = 0; i <= 120; i++) {
      const time = i/120
      skeleton.setToSetupPose()
      data.animations[0].apply(skeleton,0,time,false,[],1,core.MixBlend.replace,core.MixDirection.mixIn)
      skeleton.updateWorldTransform(core.Physics.none)
      const w = poseWorld(d,d.animations[0],time).get('tip')!
      expect(Math.hypot(tip.worldX - w[4], tip.worldY + w[5])).toBeLessThan(1)
    }
  })
  it('a full spin keeps turning the same way in the export (rotation is unwrapped, not wrapped at ±180)', () => {
    const keys = [0,120,240,360].map((r,i)=>({time:i/3,value:setup({rotation:r}),easing:'linear' as const}))
    const d = doc({bones:[bone('root',null),bone('spin','root'),bone('tip','spin',{x:40})],animations:[{id:'a',name:'a',duration:1,tracks:{spin:{boneId:'spin',keys}}}]})
    const exported = buildSpineSkeleton(d,'4.2')
    const rotate = ((exported.animations as any).a.bones.spin.rotate) as {time?:number;value:number}[]
    for (let i = 1; i < rotate.length; i++) expect(Math.abs(rotate[i].value - rotate[i - 1].value)).toBeLessThan(180)
    const data = parseJson(exported)
    const skeleton = new core.Skeleton(data)
    const tip = skeleton.findBone('tip')!
    for (let i = 0; i <= 120; i++) {
      const time = i/120
      skeleton.setToSetupPose()
      data.animations[0].apply(skeleton,0,time,false,[],1,core.MixBlend.replace,core.MixDirection.mixIn)
      skeleton.updateWorldTransform(core.Physics.none)
      const w = poseWorld(d,d.animations[0],time).get('tip')!
      expect(Math.hypot(tip.worldX - w[4], tip.worldY + w[5])).toBeLessThan(1)
    }
  })
})
