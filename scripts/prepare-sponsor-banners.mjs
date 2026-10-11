// Optional asset preparation; committed web images keep deployment independent of the originals.
import sharp from 'sharp'
import { mkdir, readFile } from 'node:fs/promises'
const ads = JSON.parse(await readFile('content/getquicksigns-ads.json', 'utf8'))
const output = 'public/sponsors/getquicksigns'
await mkdir(output, { recursive: true })
for (const ad of ads) {
  for (const [size, width, height] of [['desktop', 970, 250], ['mobile', 320, 100]]) {
    const original = `GetQuickSigns-10-Banner-Ads/retina/${ad.id}-${width * 2}x${height * 2}.png`
    for (const density of [1, 2]) {
      await sharp(original).resize(width * density, height * density).webp({ quality: 90 }).toFile(`${output}/${ad.id}-${size}${density === 2 ? '@2x' : ''}.webp`)
    }
  }
}
console.log('Prepared 20 responsive GetQuickSigns banner images.')
