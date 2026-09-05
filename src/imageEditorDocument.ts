export type WarpKind = 'arc' | 'arch' | 'bulge' | 'shellL' | 'shellU' | 'flag' | 'wave' | 'fish' | 'rise' | 'fisheye' | 'inflate' | 'squeeze' | 'twist'
export type TextMeta = {
  str: string; font: string; size: number; bold: boolean; italic: boolean
  outline: number; fill: string; stroke: string; x: number; y: number
  warp?: { kind: WarpKind; bend: number }
  vertical?: boolean; distH?: number; distV?: number
}
export type ImageEditorLayer = {
  id: string; name: string; visible: boolean; locked?: boolean
  opacity: number; mode: GlobalCompositeOperation; text?: TextMeta
}
export type ImageEditorDocument = {
  version: 1
  width: number
  height: number
  activeId: string
  // Detect replacements/recolours made outside the editor without duplicating the composite.
  sourceFingerprint: string
  layers: (ImageEditorLayer & { src: string })[]
}

export function imageFingerprint(src: string): string {
  let hash = 2166136261
  for (let i = 0; i < src.length; i++) hash = Math.imul(hash ^ src.charCodeAt(i), 16777619)
  return `${src.length}:${hash >>> 0}`
}

/** Ignore stale or unsupported editing data; the regular image remains usable. */
export function usableEditorDocument(value: unknown, src: string): ImageEditorDocument | undefined {
  if (!value || typeof value !== 'object') return
  const d = value as ImageEditorDocument
  if (d.version !== 1 || d.sourceFingerprint !== imageFingerprint(src)
    || !Number.isInteger(d.width) || d.width < 1 || !Number.isInteger(d.height) || d.height < 1
    || !Array.isArray(d.layers) || !d.layers.length) return
  const ids = new Set<string>()
  for (const l of d.layers) {
    if (!l || typeof l.id !== 'string' || !l.id || ids.has(l.id) || typeof l.name !== 'string'
      || typeof l.visible !== 'boolean' || (l.locked !== undefined && typeof l.locked !== 'boolean')
      || !Number.isFinite(l.opacity) || l.opacity < 0 || l.opacity > 1 || typeof l.mode !== 'string'
      || typeof l.src !== 'string' || !l.src.startsWith('data:image/png;base64,')) return
    if (l.text && (!['str', 'font', 'fill', 'stroke'].every(k => typeof l.text![k as keyof TextMeta] === 'string')
      || !['size', 'outline', 'x', 'y'].every(k => Number.isFinite(l.text![k as keyof TextMeta])))) return
    ids.add(l.id)
  }
  if (!ids.has(d.activeId)) return
  return d
}

/** Layer arrays run bottom to top; place the dragged layer on either side of a target. */
export function reorderImageLayers<T extends { id: string }>(layers: T[], id: string, targetId: string, above: boolean): T[] {
  if (id === targetId || !layers.some(l => l.id === targetId)) return layers
  const layer = layers.find(l => l.id === id)
  if (!layer) return layers
  const next = layers.filter(l => l.id !== id)
  next.splice(next.findIndex(l => l.id === targetId) + (above ? 1 : 0), 0, layer)
  return next.every((l, i) => l === layers[i]) ? layers : next
}
