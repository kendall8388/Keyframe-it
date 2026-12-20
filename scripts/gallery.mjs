import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'
import { DEFAULTS, run, toRGBA } from '../pixelforge-source/js/core/pipeline.js'
import { LOOKS, applyLook } from '../pixelforge-source/js/app/presets.js'
import { encodeGif } from '../pixelforge-source/js/app/gif.js'
import { makeZip } from '../pixelforge-source/js/app/zip.js'
import { toHex } from '../pixelforge-source/js/core/color.js'

export async function buildGallery() {
  const source = readFileSync('public/starters/sprout-sheet.png')
  const json = readFileSync('public/starters/sprout-sheet.json')
  const sheet = JSON.parse(json)
  const input = await Promise.all(sheet.frames.map(async ({frame:{x,y,w,h}}) => ({
    w,h,data:await sharp(source).extract({left:x,top:y,width:w,height:h}).ensureAlpha().raw().toBuffer()
  })))
  const delays = sheet.frames.map(f=>f.duration)
  mkdirSync('public/gallery', {recursive:true})
  mkdirSync('public/sprout', {recursive:true})
  const variants = []
  for (const [id, note] of [
    ['gameboy','Four greens keep the silhouette readable against a busy background. Try replacing the lightest green with cream to warm up the highlights.'],
    ['pico8','A fixed palette gives other characters in the same level a matching set of colours. Compare the leaf against the body at native size.'],
    ['outlined','A one-pixel border helps the bot stand out against light terrain. Leave a transparent margin when drawing new frames.'],
    ['retro8','Ordered dithering places the texture on a fixed grid. Step between idle frames to check whether the texture distracts from the leaf.']
  ]) {
    const look = LOOKS.find(l=>l.id===id)
    const settings = applyLook(DEFAULTS,look)
    settings.size.width = 32
    const {frames,palette} = run(input,settings,{animated:true})
    const gif = encodeGif(frames,palette,{delays})
    const {w,h} = sheet.meta.size
    const pixels = Buffer.alloc(w*h*4)
    frames.forEach((f,i)=>{
      const {x,y} = sheet.frames[i].frame
      if (f.w!==32 || f.h!==32) throw Error('Unexpected gallery dimensions')
      const rgba = toRGBA(f,palette)
      for(let r=0;r<f.h;r++) pixels.set(rgba.subarray(r*f.w*4,(r+1)*f.w*4),((y+r)*w+x)*4)
    })
    const png = await sharp(pixels,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
    const colours = palette.map(c=>toHex(c))
    const indices = frames.flatMap(f=>Array.from(f.idx).filter(i=>i>=0))
    const name = 'sprout-'+id
    const files = [
      {name:name+'.gif',data:gif}, {name:name+'.png',data:png},
      {name:name+'.json',data:JSON.stringify({...sheet,meta:{...sheet.meta,image:name+'.png'}},null,2)},
      {name:name+'.hex',data:colours.map(c=>c.replace('#','')).join('\n')+'\n'}
    ]
    for(const f of files) writeFileSync('public/sprout/'+f.name,f.data)
    const archive = makeZip([...files,{name:'source/sprout-sheet.png',data:source},{name:'source/sprout-sheet.json',data:json},
      {name:'settings.json',data:JSON.stringify(settings,null,2)},
      {name:'README.txt',data:`Sprout Bot · CC0-1.0 · https://creativecommons.org/publicdomain/zero/1.0/\nOpen the two source files together in PixelForge and select ${look.name} at 32 px. The root PNG and JSON contain the converted animation.\nhttps://www.keyframe.it.com/pixelforge?starter=sprout&look=${id}`}])
    writeFileSync('public/sprout/'+name+'.zip',new Uint8Array(await archive.arrayBuffer()))
    variants.push({id,note,path:'/gallery/'+name,file:'/sprout/'+name,title:'Sprout Bot · '+look.name,look:look.name,
      bytes:gif.byteLength, painted:indices.length,used:new Set(indices.map(i=>colours[i])).size,colours})
  }
  return variants
}
