import { beforeEach, describe, expect, it } from 'vitest'
import { imageFingerprint, reorderImageLayers, usableEditorDocument, type ImageEditorDocument } from './imageEditorDocument'
import { exportJSON, parseDoc } from './io'
import { useStore } from './store'
import { doc } from './testkit'

const png = 'data:image/png;base64,dGVzdA=='
const source = (): ImageEditorDocument => ({
  version: 1, width: 180, height: 180, activeId: 'caption', sourceFingerprint: imageFingerprint(png),
  layers: [
    { id: 'base', name: 'Artwork', visible: true, locked: true, opacity: 1, mode: 'source-over', src: png },
    { id: 'caption', name: 'Title', visible: false, opacity: .6, mode: 'multiply', src: png,
      text: { str: 'WILD', font: 'Impact', size: 48, bold: true, italic: false, outline: 6,
        fill: '#ffffff', stroke: '#000000', x: 50, y: 60, warp: { kind: 'arc', bend: 30 } } },
  ],
})

beforeEach(() => useStore.setState({ projectId: 'test-project', doc: doc({ images: [
  { id: 'art', name: 'Artwork', src: png, width: 180, height: 180 },
] }), editorSession: null }))

describe('editable image persistence', () => {
  it('keeps layer order, hidden pixels, locks, blending and live text through a project export/import', () => {
    useStore.getState().updateImageAsset('art', png, 180, 180, source())
    const restored = parseDoc(exportJSON(useStore.getState().doc))
    expect(restored.images[0].src).toBe(png)
    expect(restored.images[0].editorDocument).toEqual(source())
    useStore.setState({ doc: restored })
    useStore.getState().openImageEditor('art')
    expect(useStore.getState().editorSession).toMatchObject({ imageId: 'art', projectId: 'test-project', editorDocument: source() })
  })

  it('opens legacy images without requiring editing data', () => {
    useStore.getState().openImageEditor('art')
    expect(useStore.getState().editorSession?.editorDocument).toBeUndefined()
    expect(useStore.getState().editorSession?.src).toBe(png)
  })

  it('clears editable data when the image is explicitly replaced', () => {
    useStore.getState().updateImageAsset('art', png, 180, 180, source())
    useStore.getState().updateImageAsset('art', 'replacement', 100, 100)
    expect(useStore.getState().doc.images[0].editorDocument).toBeUndefined()
  })

  it('does not restore stale layers after an external recolour that preserved optional metadata', () => {
    useStore.getState().updateImageAsset('art', png, 180, 180, source())
    const previous = useStore.getState().doc
    useStore.setState({ doc: { ...previous, images: previous.images.map(i => ({ ...i, src: 'recoloured' })) } })
    useStore.getState().openImageEditor('art')
    expect(useStore.getState().editorSession?.src).toBe('recoloured')
    expect(useStore.getState().editorSession?.editorDocument).toBeUndefined()
  })

  it.each([
    { version: 2 }, { layers: [] }, { width: 0 }, { activeId: 'missing' },
    { layers: [source().layers[0], source().layers[0]] },
    { layers: [{ ...source().layers[0], opacity: NaN }] },
    { layers: [{ ...source().layers[0], src: 'not-a-png' }] },
    { layers: [{ ...source().layers[0], text: { str: 'Incomplete' } }] },
  ])('ignores malformed or unsupported editor data: %j', patch => {
    expect(usableEditorDocument({ ...source(), ...patch }, png)).toBeUndefined()
  })
})

describe('layer drag ordering', () => {
  const layers = [{ id: 'bottom' }, { id: 'middle' }, { id: 'top' }]
  it.each([
    ['bottom', 'top', true, ['middle', 'top', 'bottom']],
    ['top', 'bottom', false, ['top', 'bottom', 'middle']],
    ['bottom', 'top', false, ['middle', 'bottom', 'top']],
    ['top', 'bottom', true, ['bottom', 'top', 'middle']],
  ] as const)('places %s relative to %s', (id, target, above, expected) => {
    expect(reorderImageLayers(layers, id, target, above).map(l => l.id)).toEqual(expected)
    expect(layers.map(l => l.id)).toEqual(['bottom', 'middle', 'top'])
  })
  it('leaves self-drops and missing IDs unchanged', () => {
    expect(reorderImageLayers(layers, 'top', 'top', true)).toBe(layers)
    expect(reorderImageLayers(layers, 'missing', 'top', true)).toBe(layers)
    expect(reorderImageLayers(layers, 'top', 'missing', true)).toBe(layers)
    expect(reorderImageLayers(layers, 'top', 'middle', true)).toBe(layers)
  })
})
