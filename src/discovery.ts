import { createPlayer, type Player } from './runtime'
import { buildSlotSymbolDoc } from './symbol'
import { inject, track } from '@vercel/analytics'
import { referralSource } from './referral'
import { initializeSponsorBanner } from './sponsorBanner'
import { initializeBannerCarousel } from './bannerCarousel'
import { initializeContributorBoard } from './contributorBoard'
const production = location.hostname === 'www.keyframe.it.com' || location.hostname === 'keyframe.it.com'
if (production) inject({ mode: 'production' })
const event = (name: string, data?: Record<string, string>) => { if (production) try { track(name, { ...data, referral: referralSource() }) } catch { /* blocked analytics should not affect previews */ } }
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const saveData = !!(navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData
const disposeBanners = [
  ...Array.from(document.querySelectorAll<HTMLElement>('[data-sponsor-banner]')).map(initializeSponsorBanner),
  ...Array.from(document.querySelectorAll<HTMLElement>('[data-crew-carousel]')).map(root => initializeBannerCarousel(root, { prefix: 'crew', pauseLabel: 'Pause membership image rotation', startLabel: 'Start membership image rotation', itemLabel: 'Membership image' })),
]
type PreviewState = {player: Player; playing: boolean}
const players = new Map<HTMLElement, PreviewState>()
const visible = new Set<HTMLElement>()
let disposed = false
const requests = new AbortController()
initializeContributorBoard(requests.signal)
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
  for (const dispose of disposeBanners) dispose()
  disposed=true;requests.abort();loadObserver.disconnect();playObserver.disconnect();motion.removeEventListener('change',onMotion);document.removeEventListener('visibilitychange',onVisibility)
  for(const state of players.values()) state.player.destroy()
  players.clear();docs.clear();visible.clear()
},{once:true})

document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el === button)))
  document.querySelectorAll<HTMLElement>('[data-category]').forEach(card => { card.hidden = button.dataset.filter !== 'All' && card.dataset.category !== button.dataset.filter })
}))
document.addEventListener('click', e => { const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-event]'); if (link) event(link.dataset.event!, { example: link.dataset.id ?? '', placement: link.dataset.placement ?? location.pathname }) })
event(document.body.dataset.page === 'crew' ? 'crew_view' : document.body.dataset.page === 'gallery' ? 'gallery_view' : document.body.dataset.page === 'example' ? 'example_page_view' : document.body.dataset.page === 'learn' ? 'tutorial_view' : 'landing_view')

/* "The parts, as drawn": every image of a rig laid out loose on a canvas, the before to the live preview's after */
type Part = { img: HTMLImageElement; w: number; h: number }
function shelf(parts: Part[], scale: number, W: number, H: number, gap: number) {
  const out: { p: Part; x: number; y: number; w: number; h: number }[] = []
  let x = 0, y = 0, row = 0
  for (const p of parts) {
    const w = p.w * scale, h = p.h * scale
    if (x > 0 && x + w > W) { x = 0; y += row + gap; row = 0 }
    if (w > W || y + h > H) return null
    out.push({ p, x, y, w, h }); x += w + gap; row = Math.max(row, h)
  }
  return { out, height: y + row }
}
async function drawParts(canvas: HTMLCanvasElement) {
  const doc = await getDoc(canvas.dataset.parts!, canvas.dataset.source)
  if (disposed) return
  const parts = (await Promise.all(doc.images.map(a => new Promise<Part | null>(res => { const img = new Image(); img.onload = () => res({ img, w: a.width, h: a.height }); img.onerror = () => res(null); img.src = a.src }))))
    .filter((p): p is Part => !!p).sort((a, b) => b.h - a.h)
  const pad = 18, gap = 10, W = canvas.width - pad * 2, H = canvas.height - pad * 2
  let lo = 0.01, hi = 2, best = shelf(parts, lo, W, H, gap)
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2, r = shelf(parts, mid, W, H, gap); if (r) { best = r; lo = mid } else hi = mid }
  if (!best) return
  const ctx = canvas.getContext('2d')!
  const dy = pad + (H - best.height) / 2
  for (const { p, x, y, w, h } of best.out) ctx.drawImage(p.img, pad + x, dy + y, w, h)
}
for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas[data-parts]')) {
  const seen = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { seen.disconnect(); void drawParts(canvas).catch(() => {}) } }, { rootMargin: '200px' })
  seen.observe(canvas)
}

/* Returning visitors: the homepage stays the homepage (so they see what's new), with a way straight
   back into their work. The last project's name comes from the editor's own IndexedDB, read-only. */
function lastProjectName(id: string): Promise<string | null> {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('spine-studio')
      req.onupgradeneeded = () => { req.transaction?.abort(); resolve(null) } // no database yet: create nothing
      req.onerror = () => resolve(null)
      req.onsuccess = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('projects')) { db.close(); return resolve(null) }
        const get = db.transaction('projects', 'readonly').objectStore('projects').get(id)
        get.onsuccess = () => { db.close(); resolve(typeof get.result?.name === 'string' ? get.result.name : null) }
        get.onerror = () => { db.close(); resolve(null) }
      }
    } catch { resolve(null) }
  })
}
function welcomeBack() {
  let last: string | null = null, opened = false
  try { last = localStorage.getItem('spine-studio:lastProject'); opened = !!localStorage.getItem('kf:hasOpenedEditor') } catch { return }
  if (!last && !opened) return
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.site-nav a.button[href="/?editor=1"]')) a.textContent = 'Continue editing ↗'
  const main = document.body.dataset.page === 'landing' ? document.getElementById('main') : null
  if (!main || document.querySelector('.welcome-back')) return
  const bar = document.createElement('section')
  bar.className = 'welcome-back'
  bar.setAttribute('aria-label', 'Welcome back')
  const text = document.createElement('p')
  const b = document.createElement('b'); b.textContent = 'Welcome back.'
  const project = document.createElement('span'); project.textContent = ' Your projects are saved in this browser.'
  text.append(b, project)
  const go = document.createElement('a')
  go.className = 'button primary'; go.href = '/?editor=1'; go.textContent = 'Continue editing ↗'
  go.dataset.event = 'editor_open'; go.dataset.placement = 'welcome-back'
  const news = document.createElement('p')
  news.className = 'fine'
  news.innerHTML = '<b>New:</b> <a href="/meshforge">MeshForge</a> turns a photo into a 3D model and sprite sheets, plus motion presets, Ctrl+S to a real file, and Send to Sprite Puppeteer.'
  bar.append(text, go, news)
  main.prepend(bar)
  if (last) void lastProjectName(last).then(name => { if (name) { project.textContent = ' Pick up '; const q = document.createElement('q'); q.textContent = name; project.append(q, ' where you left off.') } })
}
welcomeBack()
