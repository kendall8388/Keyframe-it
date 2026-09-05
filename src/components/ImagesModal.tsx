import { useDialogFocus } from './useDialogFocus'
import { useRef, useState } from 'react'
import { useStore } from '../store'
import { fileToAsset } from '../engine/imageCache'

/** A standalone image browser — see every image asset and open any of them in the
 * part editor, import new ones, or start from a blank canvas. */
export function ImagesModal() {
  const open = useStore((s) => s.imagesOpen)
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(dialog,open)
  const setOpen = useStore((s) => s.setImagesOpen)
  const images = useStore((s) => s.doc.images)
  const slots = useStore((s) => s.doc.slots)
  const addImage = useStore((s) => s.addImage)
  const openImageEditor = useStore((s) => s.openImageEditor)
  const addSlot = useStore((s) => s.addSlot)
  const deleteImage = useStore((s) => s.deleteImage)
  const duplicateImage = useStore((s) => s.duplicateImage)
  const openSlicer = useStore((s) => s.openSlicer)
  const fileInput = useRef<HTMLInputElement>(null)
  const [justAdded, setJustAdded] = useState<string[]>([]) // image ids that flash "✓ Added"

  if (!open) return null

  // add a library image to the scene without closing the modal (so several can be added)
  const addToScene = (id: string, name: string) => {
    addSlot('root', id, name)
    setJustAdded((a) => [...a, id])
    setTimeout(() => setJustAdded((a) => a.filter((x) => x !== id)), 1100)
  }

  const usedIds = new Set(slots.map((sl) => sl.imageId).filter(Boolean))

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return
    let firstId: string | null = null
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue
      try {
        const asset = await fileToAsset(f)
        addImage(asset)
        if (!firstId) firstId = asset.id
      } catch {
        useStore.getState().pushToast(`Couldn't read “${f.name}” — the file may be corrupt or an unsupported image format.`, 'error')
      }
    }
    if (firstId) openImageEditor(firstId) // jump straight into editing the first import
  }

  const newBlank = () => {
    const w = 256
    const h = 256
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const id = 'img-' + Math.random().toString(36).slice(2, 9)
    addImage({ id, name: `blank${images.length}`, src: c.toDataURL('image/png'), width: w, height: h })
    openImageEditor(id)
  }

  return (
    <div className="modal-overlay" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div ref={dialog} tabIndex={-1} className="modal images-modal" role="dialog" aria-label="Images" aria-modal="true" onKeyDown={e=>{e.stopPropagation();if(e.key === 'Escape') setOpen(false)}}>
        <div className="modal-head">
          <span>🖼 Images</span>
          <button className="ob-x" onClick={() => setOpen(false)}>✕</button>
        </div>
        <div className="im-actions">
          <button className="mini" onClick={() => fileInput.current?.click()}>➕ Import image…</button>
          <button className="mini" onClick={newBlank} title="Start a 256×256 transparent canvas">🆕 New blank</button>
          <span className="pmeta">{images.length} image{images.length === 1 ? '' : 's'}</span>
        </div>
        {images.length === 0 ? (
          <div className="im-empty">No images yet. Import one or start from a blank canvas, then edit it.</div>
        ) : (
          <div className="im-grid">
            {images.map((img) => (
              <div
                key={img.id}
                className="im-cell"
                onClick={() => openImageEditor(img.id)}
                title={`Edit “${img.name}” (${img.width}×${img.height})`}
              >
                <div className="im-thumb">
                  <img src={img.src} alt={img.name} />
                </div>
                <button className="im-name im-edit" aria-label={`Edit image ${img.name}`} onClick={e=>{e.stopPropagation();openImageEditor(img.id)}}>{img.name}</button>
                <div className="im-meta">
                  {img.width}×{img.height}
                  {!usedIds.has(img.id) && <span className="im-unused"> · unused</span>}
                </div>
                <div className="im-cell-actions">
                  <button
                    className={'im-add' + (justAdded.includes(img.id) ? ' added' : '')}
                    title="Add this image to the scene as a part on the root bone (modal stays open — add several)"
                    onClick={(e) => {
                      e.stopPropagation()
                      addToScene(img.id, img.name)
                    }}
                  >
                    {justAdded.includes(img.id) ? '✓ Added' : '✚ Scene'}
                  </button>
                  <span className="im-cell-right">
                    <button
                      className="im-slice"
                      title="Duplicate — work on a copy without touching the original (parts keep using the original)"
                      onClick={(e) => {
                        e.stopPropagation()
                        duplicateImage(img.id)
                      }}
                    >
                      ⧉
                    </button>
                    <button
                      className="im-slice"
                      title="Open this image in the sheet slicer — cut it into parts (e.g. a sprite/part sheet you edited here)"
                      onClick={(e) => {
                        e.stopPropagation()
                        setOpen(false)
                        openSlicer(img.src)
                      }}
                    >
                      ✂
                    </button>
                    <span className="im-edit">✏️ Edit</span>
                    <button
                      className="im-del"
                      title={
                        usedIds.has(img.id)
                          ? 'Delete from library (also removes it from the parts using it)'
                          : 'Delete from library'
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        if (usedIds.has(img.id) && !confirm(`Delete “${img.name}”? It's used by a part — that part will lose its image.`)) return
                        deleteImage(img.id)
                      }}
                    >
                      🗑
                    </button>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void importFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
    </div>
  )
}
