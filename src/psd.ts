import { readPsd, writePsd } from 'ag-psd'

export interface PsdLayer {
  name: string
  src: string // PNG data URL of the layer's pixels
  width: number
  height: number
  x: number // left position in the PSD canvas (px)
  y: number // top position in the PSD canvas (px)
}

export interface PsdParts {
  width: number
  height: number
  layers: PsdLayer[] // bottom-to-top (draw order)
}

/** Parse a PSD/PSB ArrayBuffer into its visible leaf layers as positioned PNG parts.
 * Groups are flattened to their leaf layers (each part = one layer). */
export function psdToParts(buffer: ArrayBuffer): PsdParts {
  const psd = readPsd(buffer, { skipThumbnail: true, skipLinkedFilesData: true })
  const layers: PsdLayer[] = []

  const walk = (nodes: NonNullable<typeof psd.children>) => {
    for (const node of nodes) {
      if (node.children) {
        walk(node.children) // descend into groups
        continue
      }
      if (node.hidden) continue
      const canvas = node.canvas
      if (!canvas || !canvas.width || !canvas.height) continue
      layers.push({
        name: node.name?.trim() || 'layer',
        src: canvas.toDataURL('image/png'),
        width: canvas.width,
        height: canvas.height,
        x: node.left ?? 0,
        y: node.top ?? 0,
      })
    }
  }
  if (psd.children) walk(psd.children)

  return { width: psd.width, height: psd.height, layers }
}

// dev-only: expose the parser (and writer, for round-trip tests) without a real file
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __psd: unknown }).__psd = { psdToParts, writePsd }
}
