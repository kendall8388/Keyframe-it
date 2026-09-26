import type { SkeletonDoc } from './types'
import { canWrite, forgetFileLink, getFileLink, peekFileLink, setFileLink } from './fileLinks'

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

// Save targets are per project and survive reloads (see fileLinks.ts). A project with no linked
// file saves through the Save dialog (or a download where there is no native picker).

type SavePicker = (o: unknown) => Promise<FileSystemFileHandle>
type OpenPicker = (o: unknown) => Promise<FileSystemFileHandle[]>
const savePicker = () => (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
const openPicker = () => (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker
const PICK_TYPES = [{ description: 'Keyframe.it project', accept: { 'application/json': ['.json'] } }]

/** Listeners for "a project was just written to its file" (the toolbar's save chip). */
const saved = new Set<(projectId: string, name: string, at: number) => void>()
export function onFileSaved(fn: (projectId: string, name: string, at: number) => void) {
  saved.add(fn)
  return () => { saved.delete(fn) }
}
function announce(projectId: string | undefined, name: string) {
  if (!projectId) return
  const at = Date.now()
  for (const fn of saved) fn(projectId, name, at)
}

/** The name of the file this project saves to, or null (quick-Save would open the Save dialog). */
export function getSaveTargetName(projectId?: string): string | null {
  return projectId ? peekFileLink(projectId)?.name ?? null : null
}

/** Kept for callers that start a brand-new document: new projects have new ids, so they
 * start without a file anyway, and a restored project keeps its own. */
export function clearSaveTarget() {}

async function writeHandle(handle: FileSystemFileHandle, json: string) {
  const writable = await handle.createWritable()
  await writable.write(json)
  await writable.close()
}

/** Save the document under `filename`. Uses the browser's native Save dialog (so the user
 * picks the folder and confirms the name) where supported; otherwise downloads to the
 * default folder. The chosen file becomes the project's linked file, so {@link quickSave}
 * re-writes it, even after a reload. */
export async function saveDocument(
  doc: SkeletonDoc,
  filename: string,
  projectId?: string,
): Promise<{ ok: boolean; aborted?: boolean; name: string; linked?: boolean }> {
  const fname = toJsonFilename(filename)
  const json = exportJSON(doc)
  const picker = savePicker()
  if (picker) {
    try {
      const handle = await picker({ suggestedName: fname, types: PICK_TYPES })
      await writeHandle(handle, json)
      if (projectId) await setFileLink({ projectId, handle, name: handle.name, savedAt: Date.now() })
      announce(projectId, handle.name)
      return { ok: true, name: handle.name, linked: !!projectId }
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
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  announce(projectId, fname)
  return { ok: true, name: fname }
}

/** Re-save to the project's linked file with no dialog. Returns `{ needsDialog: true }` if there's
 * no linked file (or the browser refused access), so the caller can open the Save dialog instead. */
export async function quickSave(
  doc: SkeletonDoc,
  projectId?: string,
): Promise<{ ok?: boolean; name?: string; needsDialog?: boolean }> {
  const link = projectId ? await getFileLink(projectId) : null
  if (!link) return { needsDialog: true }
  try {
    if (!(await canWrite(link.handle))) return { needsDialog: true }
    await writeHandle(link.handle, exportJSON(doc))
    await setFileLink({ ...link, savedAt: Date.now() })
    announce(projectId, link.name)
    return { ok: true, name: link.name }
  } catch {
    await forgetFileLink(link.projectId) // file moved or deleted → choose a new one
    return { needsDialog: true }
  }
}

/** Open a project file. With the native picker the file is returned with its handle, so the
 * caller can link it to the project it creates (then Ctrl+S saves back to the same file).
 * Returns null when there is no native picker (use a file input) or the user cancelled. */
export async function pickDocumentFile(): Promise<{ doc: SkeletonDoc; handle: FileSystemFileHandle } | 'cancelled' | null> {
  const picker = openPicker()
  if (!picker) return null
  let handle: FileSystemFileHandle
  try { [handle] = await picker({ types: PICK_TYPES, multiple: false }) }
  catch (e) { if ((e as { name?: string })?.name === 'AbortError') return 'cancelled'; return null }
  const file = await handle.getFile()
  return { doc: parseDoc(await file.text()), handle }
}

/** Link an opened file to the project that now holds its document. */
export async function linkOpenedFile(projectId: string, handle: FileSystemFileHandle) {
  await setFileLink({ projectId, handle, name: handle.name, savedAt: Date.now() })
  announce(projectId, handle.name)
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
