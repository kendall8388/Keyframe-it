import type { SkeletonDoc } from './types'

/** The document format version this build reads & writes. Additive (optional) fields do
 * NOT bump this — only a change that older loaders can't safely ignore would. See FORMAT.md. */
export const FORMAT_VERSION = 1

export function exportJSON(doc: SkeletonDoc): string {
  return JSON.stringify({ ...doc, version: FORMAT_VERSION }, null, 2)
}

/** Strip characters that aren't safe in a filename, and ensure a `.json` extension. */
export function toJsonFilename(name: string): string {
  const safe = (name || 'character').replace(/[\\/:*?"<>|]+/g, '').trim() || 'character'
  return safe.toLowerCase().endsWith('.json') ? safe : safe + '.json'
}

export function downloadDoc(doc: SkeletonDoc, filename?: string) {
  const blob = new Blob([exportJSON(doc)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = toJsonFilename(filename ?? doc.name ?? 'character')
  a.click()
  URL.revokeObjectURL(url)
}

// the last file the user saved to via the native picker, so "Save" can re-write it quietly.
// (Only set on browsers with the File System Access API; not serializable, kept in memory.)
let saveHandle: FileSystemFileHandle | null = null

/** The name of the remembered save target, or null if there isn't one (so quick-Save would
 * fall back to the Save dialog). */
export function getSaveTargetName(): string | null {
  return saveHandle?.name ?? null
}

/** Forget the save target — call when the document identity changes (New / Open / restore). */
export function clearSaveTarget() {
  saveHandle = null
}

async function writeHandle(handle: FileSystemFileHandle, json: string) {
  const writable = await handle.createWritable()
  await writable.write(json)
  await writable.close()
}

/** Save the document under `filename`. Uses the browser's native Save dialog (so the user
 * picks the folder and confirms the name) where supported; otherwise downloads to the
 * default folder. Remembers the chosen file so {@link quickSave} can re-write it. */
export async function saveDocument(
  doc: SkeletonDoc,
  filename: string,
): Promise<{ ok: boolean; aborted?: boolean; name: string }> {
  const fname = toJsonFilename(filename)
  const json = exportJSON(doc)
  const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> })
    .showSaveFilePicker
  if (picker) {
    try {
      const handle = await picker({
        suggestedName: fname,
        types: [{ description: 'Keyframe.it document', accept: { 'application/json': ['.json'] } }],
      })
      await writeHandle(handle, json)
      saveHandle = handle // remember for quick re-saves
      return { ok: true, name: handle.name }
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return { ok: false, aborted: true, name: fname }
      // any other failure (e.g. permission) → fall back to a plain download
    }
  }
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fname
  a.click()
  URL.revokeObjectURL(url)
  return { ok: true, name: fname }
}

/** Re-save to the remembered file with no dialog. Returns `{ needsDialog: true }` if there's
 * no target yet (or the handle went stale), so the caller can open the Save dialog instead. */
export async function quickSave(
  doc: SkeletonDoc,
): Promise<{ ok?: boolean; name?: string; needsDialog?: boolean }> {
  if (!saveHandle) return { needsDialog: true }
  try {
    await writeHandle(saveHandle, exportJSON(doc))
    return { ok: true, name: saveHandle.name }
  } catch {
    saveHandle = null // permission lost / file moved → fall back to the dialog
    return { needsDialog: true }
  }
}

// dev-only: the app's actual io instance, for testing the shared save target
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { __io: unknown }).__io = {
    saveDocument,
    quickSave,
    getSaveTargetName,
    clearSaveTarget,
    toJsonFilename,
  }
}

export function parseDoc(text: string): SkeletonDoc {
  const data = JSON.parse(text)
  if (!data || typeof data !== 'object' || !Array.isArray(data.bones) || !Array.isArray(data.slots)) {
    throw new Error('Not a valid Keyframe.it document')
  }
  if (typeof data.version !== 'number') {
    throw new Error('Document is missing a format version')
  }
  if (data.version > FORMAT_VERSION) {
    // forward-compatible: newer optional fields are simply ignored by this build
    console.warn(
      `Document format v${data.version} is newer than this build (v${FORMAT_VERSION}); ` +
        'newer fields may be ignored.',
    )
  }
  return migrateDoc(data)
}

/** Normalize a parsed document: stamp the current version and ensure required arrays
 * exist. Older files (with fewer optional fields) load unchanged — every field added
 * since v1 is optional, so this is a no-op for them beyond defaulting the core arrays. */
export function migrateDoc(data: Record<string, unknown>): SkeletonDoc {
  return {
    ...data,
    version: FORMAT_VERSION,
    name: typeof data.name === 'string' ? data.name : 'skeleton',
    bones: (data.bones as unknown[]) ?? [],
    slots: (data.slots as unknown[]) ?? [],
    images: (data.images as unknown[]) ?? [],
    animations: (data.animations as unknown[]) ?? [],
  } as unknown as SkeletonDoc
}

/** Load-time safety net: a bone graph with a missing parent or a parent CYCLE throws (or
 * blows the stack) inside the pose solver — which runs in a microtask the ErrorBoundary
 * can't catch — and autosave then persists the poison, so the app re-breaks on every
 * reload. Repair instead of crashing: dangling parents reattach to the root (or become
 * roots), and each cycle is cut once. Returns the SAME doc object when nothing is wrong. */
export function repairDocGraph(doc: SkeletonDoc): SkeletonDoc {
  const ids = new Set(doc.bones.map((b) => b.id))
  const rootId = doc.bones.find((b) => b.parentId === null)?.id ?? null
  // walk every parent chain once; `safe` = known to reach a root without looping
  const parentOf = new Map<string, string | null>(
    doc.bones.map((b) => [b.id, b.parentId !== null && !ids.has(b.parentId) ? (b.id === rootId ? null : rootId) : b.parentId]),
  )
  const safe = new Set<string>()
  for (const b of doc.bones) {
    const chain: string[] = []
    const inChain = new Set<string>()
    let cur: string | null = b.id
    while (cur && !safe.has(cur)) {
      if (inChain.has(cur)) {
        parentOf.set(cur, cur === rootId ? null : rootId) // cycle — cut it here
        break
      }
      inChain.add(cur)
      chain.push(cur)
      cur = parentOf.get(cur) ?? null
    }
    for (const id of chain) safe.add(id)
  }
  if (doc.bones.every((b) => parentOf.get(b.id) === b.parentId)) return doc
  console.warn('Repaired a broken bone graph (missing parent or cycle) while loading')
  return {
    ...doc,
    bones: doc.bones.map((b) =>
      parentOf.get(b.id) !== b.parentId ? { ...b, parentId: parentOf.get(b.id) ?? null } : b,
    ),
  }
}
