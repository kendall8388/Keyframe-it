import { decodeShare } from './share'
import { createPlayer } from './runtime'
const status = document.getElementById('share-status')!
async function start() {
  let token = location.hash.startsWith('#v1=') ? location.hash.slice(4) : ''
  if (location.pathname.startsWith('/s/')) {
    const id = location.pathname.split('/')[2]
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid share ID.')
    const response = await fetch(`/api/share?id=${id}&data=1`)
    if (!response.ok) throw new Error('This hosted snapshot is unavailable.')
    token = (await response.json()).token
  }
  const doc = await decodeShare(token)
  document.getElementById('share-title')!.textContent = doc.name || 'Shared animation'
  const player = await createPlayer(document.querySelector('canvas')!, doc, {autoplay:false,padding:.12})
  const play = document.querySelector<HTMLButtonElement>('#share-play')!
  play.disabled = false; play.onclick = ()=>{player.playing?player.pause():player.play();play.textContent=player.playing?'Pause':'Play'}
  const select = document.querySelector<HTMLSelectElement>('#share-clip')!
  doc.animations.forEach(a=>select.add(new Option(a.name,a.id)))
  select.onchange = ()=>player.setAnimation(select.value)
  const remix = document.querySelector<HTMLAnchorElement>('#share-remix')!
  remix.href = `/?remix=1#v1=${token}`; remix.hidden = false
  status.textContent = 'A shared snapshot. Remix opens a new project in the editor.'
  window.addEventListener('pagehide',()=>player.destroy(),{once:true})
  document.addEventListener('visibilitychange',()=>{if(document.hidden){player.pause();play.textContent='Play'}})
}
void start().catch(e=>{status.textContent = 'Could not open this preview. ' + (e instanceof Error?e.message:'Please check the complete link.')})
