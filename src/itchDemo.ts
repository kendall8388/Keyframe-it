import { buildSlotSymbolDoc } from './symbol'
import { createPlayer, type Player } from './runtime'
let player: Player | undefined
const canvas = document.querySelector('canvas')!
const symbol = document.querySelector<HTMLSelectElement>('#symbol')!
const clip = document.querySelector<HTMLSelectElement>('#clip')!
const play = document.querySelector<HTMLButtonElement>('#play')!
const edit = document.querySelector<HTMLAnchorElement>('#edit')!
let generation = 0
async function load() {
  const current = ++generation
  player?.destroy()
  player = undefined
  const next = await createPlayer(canvas, buildSlotSymbolDoc(symbol.value), { animation: clip.value, autoplay: false, padding: .12 })
  if (current !== generation) { next.destroy(); return }
  player = next
  play.disabled = false
  play.textContent = 'Play'
  edit.href = `https://www.keyframe.it.com/?example=${symbol.value}&utm_source=itchio&utm_medium=demo&utm_campaign=discovery`
}
symbol.onchange = () => { void load() }
clip.onchange = () => { player?.setAnimation(clip.value) }
play.onclick = () => { if (!player) return; player.playing ? player.pause() : player.play(); play.textContent = player.playing ? 'Pause' : 'Play' }
void load()
