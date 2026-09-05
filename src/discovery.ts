import { createPlayer, type Player } from './runtime'
import { buildSlotSymbolDoc } from './symbol'
import { inject, track } from '@vercel/analytics'
import { referralSource } from './referral'
const production = location.hostname === 'www.keyframe.it.com' || location.hostname === 'keyframe.it.com'
if (production) inject({ mode: 'production' })
const event = (name: string, data?: Record<string, string>) => { if (production) try { track(name, { ...data, referral: referralSource() }) } catch { /* blocked analytics should not affect previews */ } }
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const saveData = !!(navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData
type PreviewState = {player: Player; playing: boolean}
const players = new Map<HTMLElement, PreviewState>()
const visible = new Set<HTMLElement>()
let disposed = false
const requests = new AbortController()
const docs = new Map<string, Promise<import('./types').SkeletonDoc>>()
function getDoc(key: string, source?: string) {
  if (!docs.has(key)) docs.set(key, source ? fetch(source, {signal:requests.signal}).then(r => {if(!r.ok) throw new Error('Preview could not load');return r.json()}).catch(e => {docs.delete(key);throw e}) : Promise.resolve(buildSlotSymbolDoc(key)))
  return docs.get(key)!
}
function sync(element: HTMLElement, state: PreviewState) {
  state.playing && visible.has(element) && !document.hidden ? state.player.play() : state.player.pause()
  const button = element.querySelector<HTMLButtonElement>('[data-play]')!
  button.textContent = state.playing ? 'Pause' : 'Play'
  button.setAttribute('aria-label', `${button.textContent} ${element.dataset.name} preview`)
}
async function initialize(element: HTMLElement, play = false) {
  if (disposed || element.dataset.loading === 'true') return
  element.dataset.loading = 'true'
  const button = element.querySelector<HTMLButtonElement>('[data-play]')!
  const status = element.querySelector<HTMLElement>('[data-status]')!
  button.disabled = true; status.textContent = 'Loading preview…'
  try {
    const doc = await getDoc(element.dataset.example!,element.dataset.source)
    if (disposed) return
    const player = await createPlayer(element.querySelector('canvas')!,doc,{autoplay:false,animation:element.dataset.animation,padding:.12})
    if (disposed) {player.destroy();return}
    const state = {player,playing:play || (!motion.matches && !saveData)}
    players.set(element,state)
    button.disabled = false
    button.onclick = () => {state.playing = !state.playing;sync(element,state);if(state.playing) event('preview_play',{example:element.dataset.example!})}
    const select = element.querySelector<HTMLSelectElement>('select')
    if (select) {
      select.replaceChildren()
      for (const clip of doc.animations) select.add(new Option(clip.name,clip.id))
      select.value = doc.animations.find(a => a.name === element.dataset.animation || a.id === element.dataset.animation)?.id ?? doc.animations[0]?.id ?? ''
      select.onchange = () => {player.setAnimation(select.value);sync(element,state)}
    }
    status.textContent = ''; sync(element,state)
  } catch {
    if (disposed) return
    status.textContent = 'Preview could not load. Retry here or open the example in the editor.'
    element.dataset.loading = 'false';button.disabled = false;button.textContent = 'Retry preview';button.setAttribute('aria-label',`Retry ${element.dataset.name} preview`);button.onclick = () => {void initialize(element,true)}
  }
}
// Prefetch near the screen, but animate only while actually visible. Hidden cards never run.
const loadObserver = new IntersectionObserver(entries => {for(const entry of entries) if(entry.isIntersecting && !saveData) void initialize(entry.target as HTMLElement)}, {rootMargin:'100px'})
const playObserver = new IntersectionObserver(entries => {for(const entry of entries) {const element = entry.target as HTMLElement;entry.isIntersecting ? visible.add(element) : visible.delete(element);const state = players.get(element);if(state) sync(element,state)}})
document.querySelectorAll<HTMLElement>('[data-example]').forEach(element => {
  loadObserver.observe(element);playObserver.observe(element)
  if(saveData) {const button=element.querySelector<HTMLButtonElement>('[data-play]')!;button.disabled=false;button.onclick=()=>{void initialize(element,true)};element.querySelector<HTMLElement>('[data-status]')!.textContent='Data saving is on. Play to load this preview.'}
})
const onVisibility = () => {for(const [element,state] of players) sync(element,state)}
const onMotion = () => {if(motion.matches) for(const [element,state] of players) {state.playing=false;sync(element,state)}}
document.addEventListener('visibilitychange',onVisibility)
motion.addEventListener('change',onMotion)
document.addEventListener('keyframe:editor-open', () => {
  disposed=true;requests.abort();loadObserver.disconnect();playObserver.disconnect();motion.removeEventListener('change',onMotion);document.removeEventListener('visibilitychange',onVisibility)
  for(const state of players.values()) state.player.destroy()
  players.clear();docs.clear();visible.clear()
},{once:true})

document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el === button)))
  document.querySelectorAll<HTMLElement>('[data-category]').forEach(card => { card.hidden = button.dataset.filter !== 'All' && card.dataset.category !== button.dataset.filter })
}))
document.addEventListener('click', e => { const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-event]'); if (link) event(link.dataset.event!, { example: link.dataset.id ?? '', placement: link.dataset.placement ?? location.pathname }) })
event(document.body.dataset.page === 'gallery' ? 'gallery_view' : document.body.dataset.page === 'example' ? 'example_page_view' : document.body.dataset.page === 'learn' ? 'tutorial_view' : 'landing_view')

const original = document.querySelector<HTMLCanvasElement>('#source-gem')
if (original) {
  void getDoc('gem').then(doc => {
  if(disposed) return
  const asset = doc.images.find(a => a.id === 'sym-body-gem')!
  const image = new Image()
  image.onload = () => {const ctx = original.getContext('2d')!; const scale = Math.min(300/asset.width,300/asset.height); ctx.drawImage(image,200-asset.width*scale/2,200-asset.height*scale/2,asset.width*scale,asset.height*scale)}
  image.src = asset.src
  }).catch(() => {})
}
