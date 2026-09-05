import { useStore } from './store'
import { imageFingerprint, usableEditorDocument, reorderImageLayers, type ImageEditorDocument, type ImageEditorLayer, type TextMeta } from './imageEditorDocument'
import { renderTextMeta } from './imageText'
import { boundedNumber } from './agentAnimation'
import { flushHistory } from './history'

type LayerChange =
  | { action: 'add'; name: string; src?: string; text?: TextMeta }
  | { action: 'update'; id: string; patch: Partial<Pick<ImageEditorLayer, 'name' | 'visible' | 'locked' | 'opacity' | 'mode' | 'text'>> }
  | { action: 'move'; id: string; targetId: string; above: boolean }
  | { action: 'delete'; id: string }

const modes = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'hue', 'saturation', 'color', 'luminosity', 'lighter']
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
async function decode(src: string) {
  if (!/^data:image\/(png|jpeg|webp|svg\+xml)(;base64|;charset=[^,;]+)?,/.test(src)) throw new Error('Layer pixels must be an embedded PNG, JPEG, WebP or SVG')
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image(), timer = setTimeout(() => reject(new Error('Layer decode timed out')), 15000)
    img.onload = () => { clearTimeout(timer); resolve(img) }
    img.onerror = () => { clearTimeout(timer); reject(new Error('Cannot decode layer pixels')) }
    img.src = src
  })
}
function assetByName(name: string) {
  const matches = useStore.getState().doc.images.filter(i => i.name === name)
  if (matches.length !== 1) throw new Error(`Asset ${name} is ${matches.length ? 'ambiguous' : 'missing'}`)
  return matches[0]
}
function validateMeta(l: ImageEditorLayer) {
  if (typeof l.name !== 'string' || !l.name.trim()) throw new Error('Layer name cannot be empty')
  if (typeof l.visible !== 'boolean' || (l.locked !== undefined && typeof l.locked !== 'boolean')) throw new Error('visible and locked must be booleans')
  boundedNumber(l.opacity, 'opacity', 0, 1)
  if (!modes.includes(l.mode)) throw new Error('Unsupported blend mode')
  if (l.text) {
    const t = l.text
    for (const k of ['str', 'font', 'fill', 'stroke'] as const) if (typeof t[k] !== 'string') throw new Error(`Text ${k} must be a string`)
    if (!t.str.length || t.str.length > 1000 || !t.font.trim()) throw new Error('Text needs 1–1000 characters and a font')
    boundedNumber(t.size, 'text size', 1, 1024); boundedNumber(t.outline, 'outline', 0, 100)
    boundedNumber(t.x, 'text x', -16384, 16384); boundedNumber(t.y, 'text y', -16384, 16384)
    if (typeof t.bold !== 'boolean' || typeof t.italic !== 'boolean') throw new Error('Text bold/italic must be booleans')
    if (t.warp) {
      if (!['arc', 'arch', 'bulge', 'shellL', 'shellU', 'flag', 'wave', 'fish', 'rise', 'fisheye', 'inflate', 'squeeze', 'twist'].includes(t.warp.kind)) throw new Error('Unknown text warp')
      boundedNumber(t.warp.bend, 'bend', -100, 100)
    }
    for (const k of ['distH', 'distV'] as const) if (t[k] !== undefined) boundedNumber(t[k], k, -100, 100)
  }
}

export function getImageLayers(name: string) {
  const asset = assetByName(name), saved = usableEditorDocument(asset.editorDocument, asset.src)
  return { ok: true, asset: name, width: asset.width, height: asset.height, activeId: saved?.activeId ?? 'base',
    layers: saved ? saved.layers.map(({ src: _src, ...l }) => l) : [{ id: 'base', name: 'Base', visible: true, opacity: 1, mode: 'source-over' }],
    order: 'bottom-to-top' }
}
export async function getImageLayerPng(name: string, id: string) {
  const asset = assetByName(name), saved = usableEditorDocument(asset.editorDocument, asset.src)
  const layer = saved?.layers.find(l => l.id === id)
  if (!layer && (saved || id !== 'base')) throw new Error('Layer ID not found; use getImageLayers')
  const img = await decode(layer?.src ?? asset.src)
  const out = canvas(img.naturalWidth, img.naturalHeight); out.getContext('2d')!.drawImage(img, 0, 0)
  return { ok: true, dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height }
}

export async function editImageLayers(name: string, operations: LayerChange[]) {
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 100) throw new Error('Provide 1–100 layer operations')
  const initial = useStore.getState(), asset = assetByName(name)
  if (initial.editorSession?.imageId === asset.id) throw new Error('Close or Apply the human image-editor session first')
  const saved = usableEditorDocument(asset.editorDocument, asset.src)
  let layers: ImageEditorDocument['layers'] = saved ? structuredClone(saved.layers) : [{ id: 'base', name: 'Base', visible: true, opacity: 1, mode: 'source-over', src: asset.src }]
  const redraw = new Set<string>()
  for (const op of operations) {
    if (op.action === 'add') {
      if (!!op.src === !!op.text) throw new Error('Add a layer with exactly one of src or text')
      const id = crypto.randomUUID()
      layers.push({ id, name: op.name, visible: true, opacity: 1, mode: 'source-over', src: op.src ?? '', text: op.text })
      if (op.text) redraw.add(id)
    } else {
      const layer = layers.find(l => l.id === op.id)
      if (!layer) throw new Error(`Unknown layer ID: ${op.id}`)
      if (op.action === 'update') {
        if (!op.patch || Object.keys(op.patch).some(k => !['name', 'visible', 'locked', 'opacity', 'mode', 'text'].includes(k))) throw new Error('Unsupported layer patch')
        if (layer.locked && Object.keys(op.patch).some(k => !['locked', 'name', 'visible'].includes(k))) throw new Error('Unlock the layer in a separate operation before editing it')
        const patch = op.patch.text ? { ...op.patch, text: { ...layer.text, ...op.patch.text } } : op.patch
        if (op.patch.text) redraw.add(layer.id)
        Object.assign(layer, patch)
      } else if (op.action === 'move') {
        if (!layers.some(l => l.id === op.targetId) || typeof op.above !== 'boolean') throw new Error('Move needs a target layer ID and above:boolean')
        layers = reorderImageLayers(layers, op.id, op.targetId, op.above)
      } else if (op.action === 'delete') {
        if (layer.locked || layers.length === 1) throw new Error('Cannot delete a locked or final layer')
        layers = layers.filter(l => l.id !== op.id)
      } else throw new Error('Unknown layer action')
    }
    layers.forEach(validateMeta)
    if (layers.length > 100) throw new Error('Maximum 100 layers per image')
  }
  const out = canvas(asset.width, asset.height), ctx = out.getContext('2d')!
  for (const layer of layers) {
    const pixels = canvas(asset.width, asset.height), pc = pixels.getContext('2d')!
    if (redraw.has(layer.id) && layer.text) {
      await document.fonts.load(`${layer.text.size}px "${layer.text.font}"`)
      renderTextMeta(pc, layer.text)
    } else pc.drawImage(await decode(layer.src), 0, 0)
    layer.src = pixels.toDataURL('image/png')
    if (layer.visible) { ctx.globalAlpha = layer.opacity; ctx.globalCompositeOperation = layer.mode; ctx.drawImage(pixels, 0, 0) }
  }
  const state = useStore.getState()
  if (state.projectId !== initial.projectId || state.doc.images.find(i => i.id === asset.id) !== asset || state.editorSession?.imageId === asset.id) throw new Error('Project or image changed while preparing layers; retry after reading the current state')
  const src = out.toDataURL('image/png')
  const editorDocument: ImageEditorDocument = { version: 1, width: asset.width, height: asset.height, layers, activeId: layers[layers.length - 1].id, sourceFingerprint: imageFingerprint(src) }
  flushHistory()
  state.updateImageAsset(asset.id, src, asset.width, asset.height, editorDocument)
  flushHistory()
  return getImageLayers(name)
}
