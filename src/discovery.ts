import { createPlayer, type Player } from './runtime'
import { buildSlotSymbolDoc } from './symbol'
import { inject, track } from '@vercel/analytics'
import { referralSource } from './referral'
const production = location.hostname === 'www.keyframe.it.com' || location.hostname === 'keyframe.it.com'
if (production) inject({ mode: 'production' })
const event = (name: string, data?: Record<string, string>) => { if (production) try { track(name, { ...data, referral: referralSource() }) } catch { /* blocked analytics should not affect previews */ } }
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const players = new Map<HTMLElement, { player: Player; playing: boolean }>()
let disposed = false
document.addEventListener('keyframe:editor-open', () => { disposed = true; observer.disconnect(); for (const state of players.values()) state.player.destroy(); players.clear() }, { once: true })
const docs = new Map<string, Promise<any>>()
const getDoc = (element: HTMLElement) => {
  const key = element.dataset.example!
  if (!docs.has(key)) docs.set(key, element.dataset.source ? fetch(element.dataset.source).then(r => { if (!r.ok) throw new Error('Preview could not load'); return r.json() }) : Promise.resolve(buildSlotSymbolDoc(key)))
  return docs.get(key)!
}
const observer = new IntersectionObserver(entries => { for (const entry of entries) {
  const element = entry.target as HTMLElement, existing = players.get(element)
  if (existing) { entry.isIntersecting && existing.playing && !document.hidden ? existing.player.play() : existing.player.pause(); continue }
  if (!entry.isIntersecting || element.dataset.loading) continue
  element.dataset.loading = 'true'
  const status = element.querySelector<HTMLElement>('[data-status]')!
  status.textContent = 'Loading preview…'
  void getDoc(element).then(async doc => {
    const canvas = element.querySelector('canvas')!
    const player = await createPlayer(canvas, doc, { autoplay: false, animation: element.dataset.animation, padding: .12 })
    if (disposed) { player.destroy(); return }
    const state = { player, playing: !reduced }; players.set(element, state)
    const button = element.querySelector<HTMLButtonElement>('[data-play]')!
    button.disabled = false; button.textContent = state.playing ? 'Pause' : 'Play'; button.setAttribute('aria-label', `${button.textContent} ${element.dataset.name} preview`)
    button.onclick = () => { state.playing = !state.playing; state.playing ? player.play() : player.pause(); button.textContent = state.playing ? 'Pause' : 'Play'; button.setAttribute('aria-label', `${button.textContent} ${element.dataset.name} preview`); if (state.playing) event('preview_play', { example: element.dataset.example! }) }
    const select = element.querySelector<HTMLSelectElement>('select')
    if (select) { for (const clip of doc.animations) select.add(new Option(clip.name, clip.id)); select.value = doc.animations.find((a: any) => a.name === element.dataset.animation)?.id ?? doc.animations[0]?.id ?? ''; select.onchange = () => player.setAnimation(select.value) }
    status.textContent = ''
    if (state.playing && !document.hidden && element.getBoundingClientRect().top < innerHeight) player.play()
  }).catch(() => { status.textContent = 'Preview unavailable. You can still open this example in the editor.'; delete element.dataset.loading })
} }, { rootMargin: '100px' })
document.querySelectorAll<HTMLElement>('[data-example]').forEach(el => observer.observe(el))
document.addEventListener('visibilitychange', () => { for (const [element, state] of players) { const rect = element.getBoundingClientRect(); !document.hidden && state.playing && rect.top < innerHeight && rect.bottom > 0 ? state.player.play() : state.player.pause() } })
document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el === button)))
  document.querySelectorAll<HTMLElement>('[data-category]').forEach(card => { card.hidden = button.dataset.filter !== 'All' && card.dataset.category !== button.dataset.filter })
}))
document.addEventListener('click', e => { const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-event]'); if (link) event(link.dataset.event!, { example: link.dataset.id ?? '', placement: link.dataset.placement ?? location.pathname }) })
event(document.body.dataset.page === 'gallery' ? 'gallery_view' : document.body.dataset.page === 'example' ? 'example_page_view' : document.body.dataset.page === 'learn' ? 'tutorial_view' : 'landing_view')

const original = document.querySelector<HTMLCanvasElement>('#source-gem')
if (original) {
  const asset = buildSlotSymbolDoc('gem').images.find(a => a.id === 'sym-body-gem')!
  const image = new Image()
  image.onload = () => {const ctx = original.getContext('2d')!; const scale = Math.min(300/asset.width,300/asset.height); ctx.drawImage(image,200-asset.width*scale/2,200-asset.height*scale/2,asset.width*scale,asset.height*scale)}
  image.src = asset.src
}
