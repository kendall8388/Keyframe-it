import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore, resolveImageId } from '../store'
import type { Bone } from '../types'

export function Hierarchy() {
  const setBoneParent = useStore((s) => s.setBoneParent)
  const setSlotsBone = useStore((s) => s.setSlotsBone)
  const addBoneForSlot = useStore((s) => s.addBoneForSlot)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; kind: 'bone' | 'part'; id: string } | null>(null)
  const ctxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ctxMenu) return
    const onDown = (e: PointerEvent) => { if (ctxRef.current && !ctxRef.current.contains(e.target as Node)) setCtxMenu(null) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [ctxMenu])
  const doc = useStore((s) => s.doc)
  const bones = useStore((s) => s.doc.bones)
  const slots = useStore((s) => s.doc.slots)
  const images = useStore((s) => s.doc.images)
  const boundingBoxes = useStore((s) => s.doc.boundingBoxes)
  const skins = useStore((s) => s.doc.skins)
  const activeSkinId = useStore((s) => s.activeSkinId)
  const selectedBoneId = useStore((s) => s.selectedBoneId)
  const selectedSlotId = useStore((s) => s.selectedSlotId)
  const selectedSlotIds = useStore((s) => s.selectedSlotIds)
  const selectedBoneIds = useStore((s) => s.selectedBoneIds)
  const toggleSlotSelection = useStore((s) => s.toggleSlotSelection)
  const toggleBoneSelection = useStore((s) => s.toggleBoneSelection)
  const clearMultiSelect = useStore((s) => s.clearMultiSelect)
  const batchSetHidden = useStore((s) => s.batchSetHidden)
  const batchSetLocked = useStore((s) => s.batchSetLocked)
  const batchDeleteSelection = useStore((s) => s.batchDeleteSelection)
  const renameBone = useStore((s) => s.renameBone)
  const renameSlot = useStore((s) => s.renameSlot)
  // inline rename: double-click a row's label to edit it
  const [editing, setEditing] = useState<{ kind: 'bone' | 'slot'; id: string } | null>(null)
  const [editName, setEditName] = useState('')
  const startEdit = (kind: 'bone' | 'slot', id: string, name: string) => {
    setEditing({ kind, id })
    setEditName(name)
  }
  const commitEdit = () => {
    if (editing && editName.trim()) (editing.kind === 'bone' ? renameBone : renameSlot)(editing.id, editName.trim())
    setEditing(null)
  }
  // an editable label: shows `name` (+ optional suffix), becomes an input on double-click
  const editableLabel = (kind: 'bone' | 'slot', id: string, name: string, suffix?: ReactNode) =>
    editing?.kind === kind && editing.id === id ? (
      <input
        className="rename-input"
        autoFocus
        value={editName}
        onChange={(e) => setEditName(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitEdit()
          else if (e.key === 'Escape') setEditing(null)
        }}
        onBlur={commitEdit}
      />
    ) : (
      <span className="lbl" title="Double-click to rename" onDoubleClick={(e) => { e.stopPropagation(); startEdit(kind, id, name) }}>
        {name}
        {suffix}
      </span>
    )
  const selectedBBoxId = useStore((s) => s.selectedBBoxId)
  const selectBone = useStore((s) => s.selectBone)
  const selectSlot = useStore((s) => s.selectSlot)
  const selectBBox = useStore((s) => s.selectBBox)
  const setTool = useStore((s) => s.setTool)
  const addSlot = useStore((s) => s.addSlot)
  const createSkin = useStore((s) => s.createSkin)
  const setActiveSkin = useStore((s) => s.setActiveSkin)
  const deleteSkin = useStore((s) => s.deleteSkin)
  const toggleSlotHidden = useStore((s) => s.toggleSlotHidden)
  const toggleSlotLocked = useStore((s) => s.toggleSlotLocked)
  const toggleBoneLocked = useStore((s) => s.toggleBoneLocked)
  const toggleBoneAutoKey = useStore((s) => s.toggleBoneAutoKey)
  const autoKeyBones = useStore((s) => s.autoKeyBones)
  const mode = useStore((s) => s.mode)
  const deleteBone = useStore((s) => s.deleteBone)
  const deleteSlot = useStore((s) => s.deleteSlot)
  // a delete control is "armed" (showing confirm ✓/✕) by its key, e.g. "b:<id>" or "s:<id>"
  const [confirmKey, setConfirmKey] = useState<string | null>(null)

  // inline-confirm delete control for a hierarchy row
  const delControl = (armKey: string, title: string, onConfirm: () => void) =>
    confirmKey === armKey ? (
      <>
        <button
          className="row-act danger on"
          title="Confirm delete"
          onClick={() => {
            onConfirm()
            setConfirmKey(null)
          }}
        >
          ✓
        </button>
        <button className="row-act" title="Cancel" onClick={() => setConfirmKey(null)}>
          ✕
        </button>
      </>
    ) : (
      <button className="row-act danger" title={title} onClick={() => setConfirmKey(armKey)}>
        🗑
      </button>
    )

  // build children map
  const childrenOf = new Map<string | null, Bone[]>()
  for (const b of bones) {
    const list = childrenOf.get(b.parentId) ?? []
    list.push(b)
    childrenOf.set(b.parentId, list)
  }

  // how many child bones + parts a bone delete would also remove (it cascades)
  const countUnder = (boneId: string): { bones: number; parts: number } => {
    let bonesN = 0
    let parts = slots.filter((s) => s.boneId === boneId).length
    for (const k of childrenOf.get(boneId) ?? []) {
      bonesN += 1
      const sub = countUnder(k.id)
      bonesN += sub.bones
      parts += sub.parts
    }
    return { bones: bonesN, parts }
  }

  // Tapered indent: full 14px per level for the first 6 levels, then 4px per level — a deep chain
  // (a 12-bone tail) stays readable instead of indenting the names out of the panel entirely.
  const indent = (depth: number) => 8 + Math.min(depth, 6) * 14 + Math.max(0, depth - 6) * 4

  const renderBone = (bone: Bone, depth: number) => {
    const boneSlots = slots
      .filter((s) => s.boneId === bone.id)
      .sort((a, b) => a.order - b.order)
    return (
      <div key={bone.id}>
        <div
          className={
            'tree-row' +
            (bone.id === 'root' ? ' root-master' : '') +
            (bone.id === selectedBoneId && !selectedSlotId ? ' sel' : '') +
            (selectedBoneIds.length > 1 && selectedBoneIds.includes(bone.id) ? ' multi' : '') +
            (bone.id === dropTarget ? ' drop' : '')
          }
          style={{ paddingLeft: indent(depth) }}
          onClick={(e) => (e.ctrlKey || e.metaKey ? toggleBoneSelection(bone.id) : selectBone(bone.id))}
          onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'bone', id: bone.id }) }}
          draggable={bone.id !== 'root'}
          onDragStart={(e) => {
            e.dataTransfer.setData('bone', bone.id)
            e.dataTransfer.effectAllowed = 'move'
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('bone') || e.dataTransfer.types.includes('slot')) {
              e.preventDefault()
              if (dropTarget !== bone.id) setDropTarget(bone.id)
            }
          }}
          onDragLeave={() => setDropTarget((t) => (t === bone.id ? null : t))}
          onDrop={(e) => {
            e.preventDefault()
            setDropTarget(null)
            const draggedBone = e.dataTransfer.getData('bone')
            if (draggedBone && draggedBone !== bone.id) setBoneParent(draggedBone, bone.id)
            const draggedSlot = e.dataTransfer.getData('slot')
            // if the dragged part is part of a multi-selection, attach them all; else just it
            if (draggedSlot) {
              const batch = selectedSlotIds.includes(draggedSlot) && selectedSlotIds.length > 1
              setSlotsBone(batch ? selectedSlotIds : [draggedSlot], bone.id)
            }
          }}
          title="Drop a bone here to re-parent it, or a part to attach it · Ctrl/⌘-click to multi-select"
        >
          <span className="ic">{bone.id === 'root' ? '✦' : '🦴'}</span>
          {editableLabel('bone', bone.id, bone.name)}
          {bone.id === 'root' && <span className="root-tag" title="The master bone — drag it (or its gold gizmo) to move/rotate/scale the whole rig">master</span>}
          <span className="tree-actions" onClick={(e) => e.stopPropagation()}>
            {mode === 'animate' && bone.id !== 'root' && (
              <button
                className={'row-act' + (autoKeyBones.includes(bone.id) ? ' on' : '')}
                title={autoKeyBones.includes(bone.id) ? 'Auto-key ON — posing this bone always keys' : 'Auto-key this bone (keys even with REC off)'}
                onClick={() => toggleBoneAutoKey(bone.id)}
              >
                ◆
              </button>
            )}
            {bone.id !== 'root' && (
              <button
                className={'row-act' + (bone.locked ? ' on' : '')}
                title={bone.locked ? 'Locked — click to unlock' : 'Lock (can’t select/pose in the canvas)'}
                onClick={() => toggleBoneLocked(bone.id)}
              >
                {bone.locked ? '🔒' : '🔓'}
              </button>
            )}
            {bone.id !== 'root' &&
              (() => {
                const c = countUnder(bone.id)
                const extra =
                  (c.bones ? ` + ${c.bones} child bone${c.bones === 1 ? '' : 's'}` : '') +
                  (c.parts ? ` + ${c.parts} part${c.parts === 1 ? '' : 's'}` : '')
                return delControl(`b:${bone.id}`, `Delete bone “${bone.name}”${extra}`, () => deleteBone(bone.id))
              })()}
          </span>
        </div>
        {boneSlots.map((slot) => (
          <div
            key={slot.id}
            className={
              'tree-row slot' +
              (slot.id === selectedSlotId ? ' sel' : '') +
              (selectedSlotIds.length > 1 && selectedSlotIds.includes(slot.id) ? ' multi' : '') +
              (slot.hidden ? ' hidden' : '') +
              (slot.locked ? ' locked' : '')
            }
            style={{ paddingLeft: indent(depth + 1) }}
            title="Drag onto a bone to attach this part to it · Ctrl/⌘-click to add to a multi-mesh selection"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('slot', slot.id)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'part', id: slot.id }) }}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey) {
                toggleSlotSelection(slot.id)
              } else {
                selectBone(bone.id)
                selectSlot(slot.id)
              }
            }}
          >
            <span className="ic">🖼</span>
            {editableLabel('slot', slot.id, slot.name, (() => {
              const imgId = resolveImageId(doc, activeSkinId, slot)
              return (
                <span className="lbl-sub">
                  {imgId ? ` · ${images.find((i) => i.id === imgId)?.name ?? '?'}` : ' · (empty)'}
                </span>
              )
            })())}
            <span className="tree-actions" onClick={(e) => e.stopPropagation()}>
              <button
                className={'row-act' + (slot.hidden ? ' on' : '')}
                title={slot.hidden ? 'Hidden everywhere — click to show' : 'Hide (editor, exports & runtime)'}
                onClick={() => toggleSlotHidden(slot.id)}
              >
                {slot.hidden ? '🙈' : '👁'}
              </button>
              <button
                className={'row-act' + (slot.locked ? ' on' : '')}
                title={slot.locked ? 'Locked — click to unlock' : 'Lock (can’t pick/move on canvas)'}
                onClick={() => toggleSlotLocked(slot.id)}
              >
                {slot.locked ? '🔒' : '🔓'}
              </button>
              {delControl(`s:${slot.id}`, `Delete part “${slot.name}”`, () => deleteSlot(slot.id))}
            </span>
          </div>
        ))}
        {(boundingBoxes ?? [])
          .filter((b) => b.boneId === bone.id)
          .map((b) => (
            <div
              key={b.id}
              className={'tree-row slot' + (b.id === selectedBBoxId ? ' sel' : '')}
              style={{ paddingLeft: indent(depth + 1) }}
              onClick={() => {
                selectBBox(b.id)
                setTool('bbox')
              }}
            >
              <span className="ic">▱</span>
              <span className="lbl">{b.name}</span>
            </div>
          ))}
        {(childrenOf.get(bone.id) ?? []).map((c) => renderBone(c, depth + 1))}
      </div>
    )
  }

  const roots = childrenOf.get(null) ?? []

  return (
    <div className="panel hierarchy">
      <div className="panel-head">
        <span>Hierarchy</span>
        <button
          className="mini"
          title="Add an image slot to the selected bone"
          onClick={() => selectedBoneId && addSlot(selectedBoneId, images[0]?.id ?? null)}
          disabled={!selectedBoneId}
        >
          + Slot
        </button>
      </div>

      <div className="skins-bar">
        <span>Skin</span>
        <select
          value={activeSkinId ?? ''}
          onChange={(e) => setActiveSkin(e.target.value || null)}
          title="Active skin — image edits go into the selected skin"
        >
          <option value="">default</option>
          {(skins ?? []).map((sk) => (
            <option key={sk.id} value={sk.id}>
              {sk.name}
            </option>
          ))}
        </select>
        <button className="mini" onClick={() => createSkin()} title="New skin (a swappable set of images)">
          +
        </button>
        {activeSkinId && (
          <button
            className="mini danger"
            onClick={() => deleteSkin(activeSkinId)}
            title="Delete the active skin"
          >
            ✕
          </button>
        )}
      </div>

      {selectedBoneIds.length + selectedSlotIds.length > 1 && (
        <div className="hier-batch">
          <span className="batch-mesh-h">
            {selectedBoneIds.length + selectedSlotIds.length} selected
          </span>
          <div className="row">
            {selectedSlotIds.length > 0 && (
              <>
                <button className="mini" onClick={() => batchSetHidden(true)} title="Hide selected parts">👁 Hide</button>
                <button className="mini" onClick={() => batchSetHidden(false)} title="Show selected parts">Show</button>
              </>
            )}
            <button className="mini" onClick={() => batchSetLocked(true)} title="Lock selected">🔒 Lock</button>
            <button className="mini" onClick={() => batchSetLocked(false)} title="Unlock selected">🔓</button>
            <button
              className="mini danger"
              onClick={() => { if (confirm(`Delete ${selectedBoneIds.length + selectedSlotIds.length} selected item(s)? Bones also remove their children.`)) batchDeleteSelection() }}
              title="Delete selected (bones cascade to children)"
            >
              🗑 Delete
            </button>
            <button className="mini" onClick={clearMultiSelect}>clear</button>
          </div>
        </div>
      )}

      <div className="panel-body tree">{roots.map((r) => renderBone(r, 0))}</div>

      {ctxMenu && (() => {
        // the parts this menu acts on: the multi-selection if the clicked item is in it, else just it
        const inSel = ctxMenu.kind === 'part' && selectedSlotIds.includes(ctxMenu.id)
        const parts = ctxMenu.kind === 'part'
          ? (inSel && selectedSlotIds.length > 1 ? selectedSlotIds : [ctxMenu.id])
          : (selectedSlotIds.length ? selectedSlotIds : selectedSlotId ? [selectedSlotId] : [])
        const n = parts.length
        const s = n === 1 ? '' : 's'
        return (
          <div ref={ctxRef} className="hier-ctx" style={{ left: ctxMenu.x, top: ctxMenu.y }}>
            {ctxMenu.kind === 'bone' ? (
              <button
                className="menu-item"
                disabled={!n}
                title={n ? `Re-attach the selected part${s} to “${bones.find((b) => b.id === ctxMenu.id)?.name}”, keeping position` : 'Select one or more parts first (click / Ctrl-click in the list)'}
                onClick={() => { if (n) setSlotsBone(parts, ctxMenu.id); setCtxMenu(null) }}
              >
                🖼 Attach {n || 'no'} selected part{s} → “{bones.find((b) => b.id === ctxMenu.id)?.name}”
              </button>
            ) : (
              <button
                className="menu-item"
                title={`Create a bone at ${n === 1 ? 'this part' : 'each part'} and attach ${n === 1 ? 'it' : 'them'}`}
                onClick={() => { for (const id of parts) addBoneForSlot(id); setCtxMenu(null) }}
              >
                ✚ New bone here & attach {n > 1 ? `(${n} parts)` : ''}
              </button>
            )}
          </div>
        )
      })()}
    </div>
  )
}
