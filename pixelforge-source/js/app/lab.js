import {run} from '../core/pipeline.js'
import {parseHex,toHex} from '../core/color.js'
import {PALETTES} from '../core/palettes.js'
import {cut,MAX_PIXELS,guessGrid} from './io.js'
import {LOOKS,applyLook} from './presets.js'
import {frameCanvas,canvasPng,download,buildSheet,blobBytes} from './exporter.js'
import {makeZip} from './zip.js'

const $ = id => document.getElementById(id)
export const duration = (f,fps) => Number.isFinite(+f.delay) && +f.delay>0 ? +f.delay : Math.round(1000/(fps||12))
export function shiftFrame(f,src) {
  const {x=0,y=0}=src
  if (!x && !y) return f
  const {w,h}=f, idx=new Int16Array(w*h).fill(-1)
  for(let i=0;i<h;i++) for(let j=0;j<w;j++) {
    if(i+y>=0 && i+y<h && j+x>=0 && j+x<w) idx[(i+y)*w+j+x]=f.idx[i*w+j]
  }
  return {idx,w,h}
}

export async function editFrame(api,{index,delay,x,y,duplicate=false,to=index}) {
  const {S,ready,setDoc,setFrame,stopPlay}=api
  stopPlay()
  await ready()
  const d=S.doc, frames=d.frames.slice(), n=frames.length
  if (![index,to].every(i=>Number.isInteger(i)&&i>=0&&i<n)) throw Error('Choose a frame in this animation.')
  if (duplicate && (n>=4096 || frames.reduce((a,f)=>a+f.w*f.h,0)+frames[index].w*frames[index].h>MAX_PIXELS)) throw Error('Too many pixels to duplicate.')
  if (delay!=null && (!Number.isInteger(delay)||delay<10||delay>60000)) throw Error('Hold must be 10–60,000 ms.')
  if ([x,y].some(v=>v!=null && (!Number.isInteger(v)||Math.abs(v)>1024))) throw Error('Use whole pixel offsets within ±1024.')
  const frame={...frames[index]}
  if (delay!=null) frame.delay=delay
  if (x!=null) frame.x=x
  if (y!=null) frame.y=y
  frames[index]=frame
  const order=frames.map((_,i)=>i)
  // Clip ranges are timeline slots. Duplication expands the containing clip.
  if (duplicate) { to=index+1; order.splice(to,0,-1) }
  else order.splice(to,0,...order.splice(index,1))
  const expand=list=>(list||[]).map(t=>duplicate?{...t,from:t.from+Number(t.from>index),to:t.to+Number(t.to>=index)}:t)
  const doc={...d,frames:order.map(i=>i<0?{...frame}:frames[i]),tags:expand(d.tags),groups:expand(d.groups)}
  if (duplicate) doc.kind='animation'
  const copy=duplicate && structuredClone(S.editStore[index])
  const inverse=new Map(order.map((v,i)=>[v,i]))
  await setDoc(doc,{remap:i=>inverse.get(i),preserveSize:true})
  if (copy) S.editStore[to]=copy
  await api.settled()
  setFrame(to)
}

// Find regularly spaced transparent gutters. Prefer unpadded and conventional cell sizes when ambiguous.
export function detectSheet(f) {
  const base=guessGrid(f)
  const xs=new Uint32Array(f.w),ys=new Uint32Array(f.h)
  for(let p=0;p<f.w*f.h;p++) if(f.data[p*4+3]>8){xs[p%f.w]++;ys[Math.floor(p/f.w)]++}
  function candidates(hist) {
    const n=hist.length,sum=[0],out=[]
    for(const v of hist) sum.push(sum.at(-1)+v)
    for(let m=0;m<=Math.min(12,n/2);m++) for(let g=0;g<=12;g++){
      if(sum[m] || sum[n]!==sum[n-m]) continue
      for(let k=1;k<=Math.min(128,n/4);k++){
        const size=(n-2*m+g)/k-g
        if(size<4||!Number.isInteger(size)) continue
        let score=0,used=0
        for(let i=0;i<k;i++){
          const a=m+i*(size+g),b=a+size
          if(i && sum[a]!==sum[a-g]){score=-Infinity;break}
          if(sum[b]>sum[a]){used++;score+=(!hist[a]&&!hist[b-1])?1:-.7}
        }
        if(used) out.push({k,m,g,size,s:score/k+Math.log2(used)*.32+(size%8===0?.28:0)-(m+g)*.018})
      }
    }
    return out
  }
  let best={...base,gap:0,margin:0},top=0
  const yy=candidates(ys)
  for(const x of candidates(xs)) for(const y of yy) {
    if(x.m!==y.m||x.g!==y.g||x.k*y.k>4096)continue
    const score=x.s+y.s+(x.size===y.size?.3:0)
    if(score>top){top=score;best={cols:x.k,rows:y.k,gap:x.g,margin:x.m}}
  }
  return best
}

export function sliceDialog(f,source,done,toast) {
  const dlg=$('sliceDlg'),g=detectSheet(f)
  for(const [id,val] of Object.entries({slCols:g.cols,slRows:g.rows,pfMargin:g.margin,pfGap:g.gap,slCount:0,pfNames:''})) $(id).value=val
  let cells=[],timer,paused=false,t=0
  $('pfPause').textContent='Pause'
  $('sliceNote').textContent='Check the suggested grid. Set Frames to 0 to skip blank cells.'
  const preview=()=>{
    const list=cells.filter(c=>c.row===+$('pfRow').value),ctx=$('pfClip').getContext('2d')
    ctx.clearRect(0,0,100,100)
    if(!list.length)return
    const {x,y,w,h}=list[t++%list.length],k=98/Math.max(w,h)
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(source,x,y,w,h,50-w*k/2,50-h*k/2,w*k,h*k)
  }
  const draw=()=>{
    const [cols,rows,m,gap,count]=['slCols','slRows','pfMargin','pfGap','slCount'].map(id=>+$(id).value)
    const w=(f.w-m*2-gap*(cols-1))/cols,h=(f.h-m*2-gap*(rows-1))/rows
    const c=$('slPreview'),ctx=c.getContext('2d'),k=Math.min(c.width/f.w,c.height/f.h)
    ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(source,0,0,f.w*k,f.h*k)
    cells=[];$('slOk').disabled=true
    if(![cols,rows,m,gap,count,w,h].every(Number.isInteger)||Math.min(cols,rows,w,h)<1||Math.min(m,gap,count)<0||cols*rows>4096||count>cols*rows){
      $('pfCells').textContent='Use whole cells, up to 4096. Check margins and spacing.';preview();return
    }
    const prev=$('pfRow').selectedIndex
    $('pfRow').replaceChildren(...Array.from({length:rows},(_,i)=>new Option(String(i+1),i)))
    $('pfRow').selectedIndex=Math.max(0,Math.min(rows-1,prev))
    const blanks=[]
    for(let i=0;i<cols*rows;i++){
      const row=Math.floor(i/cols),x=m+i%cols*(w+gap),y=m+row*(h+gap)
      let used=false
      for(let j=y;j<y+h&&!used;j++) for(let a=x;a<x+w;a++) if(f.data[(j*f.w+a)*4+3]>8){used=true;break}
      if(!used)blanks.push(i+1)
      ctx.strokeStyle=used?'#e15591':'#a29883';ctx.strokeRect(x*k,y*k,w*k,h*k)
      if(count?i<count:used)cells.push({x,y,w,h,row})
    }
    $('pfCells').textContent=w+' × '+h+' px · '+cells.length+' frames · '+(blanks.length?'Blank cells '+blanks.slice(0,16).join(', '):'No blank cells')
    $('slOk').disabled=cells.length<2;preview()
  }
  for(const id of ['slCols','slRows','slCount','pfMargin','pfGap']) $(id).oninput=draw
  $('pfPause').onclick=()=>{paused=!paused;$('pfPause').textContent=paused?'Play':'Pause'}
  $('pfRow').onchange=preview
  dlg.returnValue='';draw();dlg.showModal()
  timer=setInterval(()=>{if(!paused)preview()},125)
  dlg.onclose=async()=>{
    clearInterval(timer)
    for(const id of ['slCols','slRows','slCount','pfMargin','pfGap']) $(id).oninput=null
    $('pfPause').onclick=$('pfRow').onchange=dlg.onclose=null
    if(dlg.returnValue!=='ok'||cells.length<2)return
    const names=$('pfNames').value.split(',').map(s=>s.trim()), tags=[]
    const frames=cells.map(({x,y,w,h,row},i)=>{
      const name=names[row]||'move_'+(row+1)
      if(!i||cells[i-1].row!==row)tags.push({name,from:i,to:i})
      else tags.at(-1).to=i
      return {...cut(f,x,y,w,h),name:name+'_'+i}
    })
    try {await done(frames,tags)}catch(e){toast(e.message)}
  }
}

// Mirror sampling makes opposite edges identical, including transparency.
export function seamless(f,n) {
  const idx=new Int16Array(n*n)
  const reflect=(v,size)=>Math.round(Math.min(v,n-1-v)*(size-1)/(n/2-1))
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)idx[y*n+x]=f.idx[reflect(y,f.h)*f.w+reflect(x,f.w)]
  return {w:n,h:n,idx}
}
export async function tileFile(f,palette,base) {
  const tile=seamless(f,+$('pfTileSize').value)
  return {name:base+'_tile.png',blob:await canvasPng(frameCanvas(tile,palette))}
}
function terrain(tile,pal) {
  const n=tile.w,c=document.createElement('canvas');c.width=c.height=n*4
  const ctx=c.getContext('2d'),source=frameCanvas(tile,pal)
  const [light,dark]=({Grass:['#a9d66a','#447550'],Stone:['#bec4ce','#636583'],Sand:['#ffd585','#b46838'],Snow:['#ffffff','#89b4ce']})[$('pfLand').value]
  for(let mask=0;mask<16;mask++){
    ctx.save();ctx.translate(mask%4*n,Math.floor(mask/4)*n);ctx.drawImage(source,0,0)
    for(let d=0;d<4;d++){
      if(mask&(1<<d))for(let i=0;i<n;i++){
        const depth=2+(i*17%5<2?1:0)
        ctx.fillStyle=dark;ctx.fillRect(i,0,1,depth+1)
        ctx.fillStyle=light;ctx.fillRect(i,0,1,depth)
      }
      ctx.translate(n,0);ctx.rotate(Math.PI/2)
    }
    ctx.restore()
  }
  return c
}
const colors=(pal,tint,weight)=>pal.map(c=>c.map((v,i)=>Math.round(v*(1-weight)+tint[i]*weight)))
export function installLab(api,edit){
  const {S,stopPlay,viewer,change,toast,finalFrame,finalFrames}=api
  // A click can arrive while the previous selection is still converting.
  // Keep the scripting API in sync with the queued controls as well as the worker.
  api.controls = Promise.resolve()
  const click=(id,fn)=>$(id).onclick=()=>{
    stopPlay()
    api.controls=api.controls.then(async()=>{await api.ready();await fn()})
      .catch(e=>toast(e.message,4500,true))
  }
  for(const id of ['pfHold','pfX','pfY'])$(id).onfocus=stopPlay
  click('pfApply',()=>edit({index:S.cur,delay:+$('pfHold').value,x:+$('pfX').value,y:+$('pfY').value}))
  click('pfDup',()=>edit({index:S.cur,duplicate:true}))
  click('pfLeft',()=>edit({index:S.cur,to:S.cur-1}))
  click('pfRight',()=>edit({index:S.cur,to:S.cur+1}))
  click('pfUniform',()=>{
    for(const f of S.doc.frames)delete f.delay
    for(const g of S.doc.groups||[])g.fps=S.doc.fps
    S.docVer++;api.setFrame(S.cur)
  })
  $('pfGhost').onchange=()=>{stopPlay();viewer.draw()}
  const dlg=$('pfDialog'),choices=$('pfChoices')
  $('pfClose').onclick=()=>dlg.close()
  function open(title,text,tiles=false){
    $('pfTitle').textContent=title;$('pfExplain').textContent=text
    $('pfTileTools').hidden=!tiles;choices.replaceChildren();dlg.showModal()
  }
  function option(label,image,action){
    const b=document.createElement('button'), c=document.createElement('canvas')
    c.width=image.width;c.height=image.height;c.getContext('2d').drawImage(image,0,0)
    b.className='btn';b.append(c,label);b.onclick=()=>{action();dlg.close()};choices.append(b)
  }
  click('pfCompare',async()=>{
    open('Compare looks','Quick previews use the current source frame. Choose a look to convert the whole project.')
    const frame=S.doc.frames[S.cur]
    for(const look of LOOKS){
      await new Promise(resolve=>setTimeout(resolve,0))
      if(!dlg.open)return
      const settings=applyLook(S.settings,look)
      settings.size.width=Math.min(128,settings.size.width);settings.size.height=Math.min(128,settings.size.height)
      settings.palette.mapColors={}
      const result=run([frame],settings)
      option(look.name,frameCanvas(result.frames[0],result.palette),()=>{
        S.look=look.id
        change(s=>{Object.assign(s,applyLook(s,look));s.palette.mapColors={}},'look')
      })
    }
  })
  const remap=palette=>change(s=>{
    s.palette.mapColors=Object.fromEntries(S.result.base.map((c,i)=>[toHex(c),toHex(palette[i])]))
  },'recolour')
  click('pfReplace',()=>remap(S.result.palette.map((c,i)=>i===S.sel?parseHex($('pfColor').value):c)))
  click('pfRamp',()=>{
    const base=S.result.palette[S.sel], list=S.result.palette.map(toHex)
    if(!base||list.length>252)throw Error('Choose a swatch in a palette of up to 252 colours.')
    for(const v of [.25,.5])for(const tone of [0,255])list.push(toHex(colors([base],[tone,tone,tone],v)[0]))
    change(s=>Object.assign(s.palette,{mode:'custom',custom:[...new Set(list)],mapColors:{}}))
  })
  click('pfSwap',()=>{
    open('Swap palette','Choose a palette to replace colours by brightness. Pixel positions stay fixed.')
    const light=c=>c[0]*.3+c[1]*.59+c[2]*.11
    const frame=finalFrame(S.cur)
    for(const preset of PALETTES){
      const sorted=[...preset.colors].sort((a,b)=>light(a)-light(b))
      const pal=S.result.palette.map(c=>sorted[Math.round(light(c)/255*(sorted.length-1))])
      option(preset.name,frameCanvas(frame,pal),()=>remap(pal))
    }
    option('Original',frameCanvas(frame,S.result.base),()=>change(s=>{s.palette.mapColors={}}))
  })
  click('pfVariants',async()=>{
    const files=[],frames=finalFrames(),d=S.doc,pal=S.result.palette
    for(const [name,tint] of Object.entries({warm:[255,120,24],cool:[25,175,255],dusk:[136,55,185]})){
      const {canvas,json}=buildSheet(frames,colors(pal,tint,.32),{name,tags:d.tags,fps:d.fps})
      files.push({name:name+'.png',data:await blobBytes(await canvasPng(canvas))},{name:name+'.json',data:JSON.stringify(json)})
    }
    download(makeZip(files),'variants.zip')
  })
  function updateTile(){
    const n=+$('pfTileSize').value, pal=S.result.palette,t=seamless(finalFrame(S.cur),n)
    const img=frameCanvas(t,pal),repeat=$('pfRepeat'),atlas=$('pfTerrain')
    repeat.width=repeat.height=n*3;atlas.width=atlas.height=n*4
    const ctx=repeat.getContext('2d');ctx.fillStyle=ctx.createPattern(img,'repeat');ctx.fillRect(0,0,n*3,n*3)
    atlas.getContext('2d').drawImage(terrain(t,pal),0,0)
  }
  click('pfTiles',()=>{open('Tileset creator','Use a square texture for best results. Mirror the current frame to join opposite edges, then choose a terrain border.',true);updateTile()})
  $('pfTileSize').onchange=$('pfLand').onchange=updateTile
  click('pfGetTile',async()=>download((await tileFile(finalFrame(S.cur),S.result.palette,'surface')).blob,'surface.png'))
  click('pfGetTerrain',async()=>download(makeZip([
    {name:'terrain.png',data:await blobBytes(await canvasPng($('pfTerrain')))},
    {name:'terrain.json',data:JSON.stringify({tileSize:+$('pfTileSize').value,columns:4,rows:4,order:'row-major, zero-based mask of exposed edges',bits:{north:1,east:2,south:4,west:8}})}
  ]),'terrain.zip'))
}
