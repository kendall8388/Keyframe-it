import { describe, expect, it } from 'vitest'
import { packImages, packImagesMultiPage } from './atlas'
import type { ImageAsset } from '../types'

const img = (id: string, w: number, h: number): ImageAsset => ({ id, name: id, src: '', width: w, height: h })

describe('packImages (single page)', () => {
  it('places every image exactly once with no overlaps', () => {
    const layout = packImages([img('a', 100, 50), img('b', 60, 60), img('c', 200, 30)], 2)
    expect(layout.placements).toHaveLength(3)
    expect(new Set(layout.placements.map((p) => p.id)).size).toBe(3)
    for (const p of layout.placements) {
      for (const q of layout.placements) {
        if (p === q) continue
        const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
        expect(overlap).toBe(false)
      }
    }
  })

  it('keeps placements inside the reported atlas size', () => {
    const layout = packImages([img('a', 500, 400), img('b', 300, 200)], 2)
    for (const p of layout.placements) {
      expect(p.x + p.w).toBeLessThanOrEqual(layout.width)
      expect(p.y + p.h).toBeLessThanOrEqual(layout.height)
    }
  })
})

describe('packImagesMultiPage', () => {
  it('uses a single page when everything fits', () => {
    const pages = packImagesMultiPage([img('a', 100, 100), img('b', 100, 100)], 2, 2048, 2048)
    expect(pages).toHaveLength(1)
    expect(pages[0].placements).toHaveLength(2)
  })

  it('splits across pages when a page would overflow vertically', () => {
    // each is 1500+pad tall — two can never stack inside 2048, one per row → one per page
    const imgs = [1, 2, 3, 4].map((n) => img(`i${n}`, 1500, 1500))
    const pages = packImagesMultiPage(imgs, 2, 2048, 2048)
    expect(pages).toHaveLength(4)
    expect(pages.reduce((n, p) => n + p.placements.length, 0)).toBe(4)
  })

  it('places every image exactly once across all pages', () => {
    const imgs = Array.from({ length: 40 }, (_, i) => img(`p${i}`, 400 + (i % 5) * 100, 300 + (i % 7) * 80))
    const pages = packImagesMultiPage(imgs, 2, 1024, 1024)
    const ids = pages.flatMap((p) => p.placements.map((pl) => pl.id))
    expect(ids).toHaveLength(40)
    expect(new Set(ids).size).toBe(40)
  })

  it('gives an oversized image its own page instead of dropping or looping', () => {
    const pages = packImagesMultiPage([img('huge', 4000, 4000)], 2, 2048, 2048)
    expect(pages).toHaveLength(1)
    expect(pages[0].placements).toHaveLength(1)
  })

  it('keeps every placement inside its own page bounds', () => {
    const imgs = Array.from({ length: 20 }, (_, i) => img(`q${i}`, 600, 500))
    const pages = packImagesMultiPage(imgs, 2, 1400, 1400)
    for (const page of pages) {
      for (const p of page.placements) {
        expect(p.x).toBeGreaterThanOrEqual(0)
        expect(p.y).toBeGreaterThanOrEqual(0)
        expect(p.x + p.w).toBeLessThanOrEqual(page.width)
        expect(p.y + p.h).toBeLessThanOrEqual(page.height)
      }
    }
  })

  it('returns one empty page for no images (never an empty array)', () => {
    const pages = packImagesMultiPage([], 2)
    expect(pages).toHaveLength(1)
    expect(pages[0].placements).toHaveLength(0)
  })
})
