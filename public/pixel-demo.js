import { DEFAULTS,run } from '/pixelforge/js/core/pipeline.js'
import { LOOKS,applyLook } from '/pixelforge/js/app/presets.js'
import { decodeImage,decodeGifFile } from '/pixelforge/js/app/io.js'
import { frameCanvas,canvasPng,buildSheet } from '/pixelforge/js/app/exporter.js'
import { encodeGif } from '/pixelforge/js/app/gif.js'
import { makeZip } from '/pixelforge/js/app/zip.js'

const form = document.querySelector('#convert')
if (form) {
  const {kind} = form.dataset
  const out = form.querySelector('output')
  const link = form.querySelector('a')
  const preview = form.querySelector('img')
  let urls = []
  form.onchange = () => { link.hidden=true; out.textContent='' }
  form.onsubmit = async event => {
    event.preventDefault()
    const files = [...form.elements.source.files]
    const look = LOOKS.find(l=>l.id===form.elements.look.value)
    const settings = applyLook(DEFAULTS,look)
    settings.size.width = Number(form.elements.width.value)
    form.querySelector('fieldset').disabled = true
    link.hidden=true
    out.textContent='Preparing pixels…'
    try {
      if(files.length>64) throw Error('Choose up to 64 files for this quick preview.')
      const input = []
      let remaining = 16000000
      for (const file of files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))) {
        if (file.size>20e6) throw Error('Use files under 20 MB here.')
        const next = /\.gif$/i.test(file.name) || file.type==='image/gif'
          ? await decodeGifFile(file,remaining) : [await decodeImage(file)]
        for(const f of next) remaining-=f.w*f.h
        if(next.truncated || remaining<0 || input.length+next.length>120 || next.some(f=>f.h>8*f.w)) {
          throw Error('Use the full editor for long animations, tall images or large files.')
        }
        input.push(...next)
      }
      if (!input.length) throw Error('Choose an image to get started.')
      const {frames,palette} = run(input,settings,{animated:input.length>1})
      const delays=input.map(f=>f.delay||100)
      let blob, visual
      if(kind==='sheet'){
        const {canvas,json}=buildSheet(frames.map((f,i)=>({...f,delay:delays[i]})),palette,{image:'sprite.png',fps:10})
        visual=await canvasPng(canvas)
        blob=makeZip([{name:'sprite.png',data:new Uint8Array(await visual.arrayBuffer())},{name:'sprite.json',data:JSON.stringify(json,null,2)}])
      } else if(kind==='gif'){
        visual=blob=new Blob([encodeGif(frames,palette,{delays})],{type:'image/gif'})
      } else {
        visual=blob=await canvasPng(frameCanvas(frames[0],palette))
      }
      urls.forEach(url=>URL.revokeObjectURL(url))
      urls=[URL.createObjectURL(visual),URL.createObjectURL(blob)]
      preview.src=urls[0]
      preview.hidden=false
      link.href=urls[1]
      link.hidden=false
      out.textContent=frames.length+' frame'+(frames.length===1?'':'s')+' · '+frames[0].w+' × '+frames[0].h+' px each'
    } catch(error) {
      out.textContent=error.message
      preview.hidden=true
    } finally { form.querySelector('fieldset').disabled=false }
  }
}

for (const panel of document.querySelectorAll('[data-picker]')) {
  for(const b of panel.querySelectorAll('button')){
    b.onclick=()=>{
      const img=panel.querySelector('img')
      img.src=b.dataset.image
      img.alt=b.textContent
      for(const item of panel.querySelectorAll('button')) item.setAttribute('aria-pressed',String(item===b))
    }
  }
}
