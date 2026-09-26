import type { Animation, SkeletonDoc } from './types'
import type { HandoffFile } from './handoff'
import { presetLoops } from './motionPresets'

// Keyframe.it → Sprite Puppeteer: render clips as sprite sheets Sprite Puppeteer's folder importer
// reads (flip.js parseSheetFolder): one PNG + TexturePacker-style JSON per clip, under
// "<character>/side/", each with a frame tag "<move>_E" (or _W) so the move and its facing are
// explicit. All clips share one scale and cell size, so the character doesn't jump between moves.

const LOOPY = /idle|walk|run|loop|breath|float|hover|fly|swim|bounce|pulse|spin|cycle/i

/** Does this clip loop in a game? Keyframe clips have no loop flag, so: presets know, then names. */
export function clipLoops(anim: Animation): boolean {
  return presetLoops(anim.name) ?? LOOPY.test(anim.name)
}

export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'move'

export async function buildPuppeteerSheets(
  doc: SkeletonDoc,
  clips: { anim: Animation; loop: boolean }[],
  opts: { size: number; fps: number; facing: 1 | -1; skinId?: string | null; name: string; onProgress?: (done: number, total: number) => void },
): Promise<{ files: HandoffFile[]; frames: number; cell: [number, number] }> {
  const { renderClipSheets } = await import('./export')
  let character = slug(opts.name)
  if (/^(sprites?|sheets?|export|pixel|hd)$/.test(character)) character += '_character' // names Sprite Puppeteer treats as folders
  const r = await renderClipSheets(doc, clips, { size: opts.size, fps: opts.fps, skinId: opts.skinId, onProgress: opts.onProgress })
  const dir = opts.facing === 1 ? 'E' : 'W'
  const files: HandoffFile[] = []
  const used = new Set<string>()
  let frames = 0
  r.sheets.forEach((sh, i) => {
    let move = slug(sh.anim.name)
    while (used.has(move)) move += '_2'
    used.add(move)
    // numbered, so no two files share a leading word (Sprite Puppeteer strips a common prefix)
    const stem = `${String(i + 1).padStart(2, '0')}-${move}`
    const base = `${character}/side/${stem}`
    const hash: Record<string, unknown> = {}
    for (let f = 0; f < sh.frames; f++) {
      const x = (f % sh.cols) * r.cellW, y = Math.floor(f / sh.cols) * r.cellH
      hash[`${move}_${dir}_${String(f).padStart(3, '0')}`] = {
        frame: { x, y, w: r.cellW, h: r.cellH }, rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: r.cellW, h: r.cellH }, sourceSize: { w: r.cellW, h: r.cellH },
        duration: Math.round(1000 / opts.fps),
      }
    }
    const json = {
      frames: hash,
      meta: {
        app: 'https://www.keyframe.it.com', version: '1', image: `${stem}.png`, format: 'RGBA8888',
        size: { w: sh.width, h: sh.height }, scale: '1', fps: opts.fps, loop: sh.loop,
        pivot_px: { x: r.pivot[0], y: r.pivot[1] },
        frameTags: [{ name: `${move}_${dir}`, from: 0, to: sh.frames - 1, direction: 'forward' }],
      },
    }
    files.push({ path: `${base}.png`, type: 'image/png', data: sh.png })
    files.push({ path: `${base}.json`, type: 'application/json', data: new Blob([JSON.stringify(json)], { type: 'application/json' }) })
    frames += sh.frames
  })
  return { files, frames, cell: [r.cellW, r.cellH] }
}
