// Optional: node scripts/prepare-crew-art.mjs [source-folder]
// Commit the prepared images; ordinary builds do not need the original PNGs.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = resolve(process.argv[2] || resolve(homedir(), 'Downloads', 'memberImages'))
const output = fileURLToPath(new URL('../public/crew/', import.meta.url))
const artwork = [
  ['pixel-pal', 'Cheerful mint pixel pal-2.png'],
  ['keyframe-keeper', 'Keyframe Keeper Diamond Mascot-3.png'],
  ['timeline-legend', 'Crowned Keyframe Timeline Legend-1.png'],
  ['keyframe-whale', 'Cheerful blue whale keyframe cover.png'],
]

await mkdir(output, { recursive: true })
let totalBytes = 0
for (const [name, filename] of artwork) {
  for (const width of [800, 1200]) {
    const target = resolve(output, `${name}${width === 1200 ? '-large' : ''}.webp`)
    const info = await sharp(resolve(source, filename))
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 90, effort: 6, smartSubsample: true })
      .toFile(target)
    totalBytes += info.size
    console.log(`${target}: ${info.width}×${info.height}, ${(info.size / 1024).toFixed(1)} KiB`)
  }
}
console.log(`Prepared ${artwork.length * 2} Keyframe Crew images, ${(totalBytes / 1024).toFixed(1)} KiB total.`)
