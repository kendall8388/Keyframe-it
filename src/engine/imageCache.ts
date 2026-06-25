import type { ImageAsset } from '../types'

const cache = new Map<string, HTMLImageElement>()

// Listeners notified whenever an image finishes decoding, so the canvas can
// repaint — otherwise a freshly imported image stays invisible until the next
// unrelated edit triggers a render.
const loadListeners = new Set<() => void>()

/** Subscribe to image-decoded events. Returns an unsubscribe function. */
export function onImageLoaded(cb: () => void): () => void {
  loadListeners.add(cb)
  return () => loadListeners.delete(cb)
}

function notifyLoaded() {
  for (const cb of loadListeners) cb()
}

/** Drop a cached image so its next `getImage` re-decodes (after editing its `src`). */
export function invalidateImage(id: string) {
  cache.delete(id)
  notifyLoaded()
}

/** Get a decoded HTMLImageElement for an asset, loading it on first use. */
export function getImage(asset: ImageAsset): HTMLImageElement | null {
  const existing = cache.get(asset.id)
  if (existing) return existing.complete ? existing : null
  const img = new Image()
  img.onload = notifyLoaded
  img.src = asset.src
  cache.set(asset.id, img)
  return img.complete ? img : null
}

/** Load an image File into an ImageAsset (data URL + dimensions). */
export function fileToAsset(file: File): Promise<ImageAsset> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const src = reader.result as string
      const img = new Image()
      img.onload = () => {
        const id =
          globalThis.crypto?.randomUUID?.() ??
          Math.random().toString(36).slice(2, 10)
        cache.set(id, img)
        resolve({
          id,
          name: file.name.replace(/\.[^.]+$/, ''),
          src,
          width: img.naturalWidth,
          height: img.naturalHeight,
        })
      }
      img.onerror = reject
      img.src = src
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
