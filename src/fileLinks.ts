// Which file on the user's disk each project saves to ("linked file"), kept across reloads.
//
// Browsers with the File System Access API (Chrome, Edge, Opera) hand us a FileSystemFileHandle
// when the user picks a file in Save As or Open. Handles can be stored in IndexedDB, so after a
// reload Ctrl+S still writes to the same file (the browser asks once to allow editing it again).
// Everywhere else a save is a download, and there is nothing to link.
//
// A database of its own (not the projects DB) so adding it never needs a version upgrade that an
// older open tab could block.

export interface FileLink {
  projectId: string
  handle: FileSystemFileHandle
  name: string
  savedAt: number
}

const DB = 'keyframe-files'
const STORE = 'links'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'projectId' }) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('File links are busy in another tab'))
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('aborted'))
    })
  } finally {
    db.close()
  }
}

// memory copy, so the toolbar and Ctrl+S don't wait on IndexedDB
const cache = new Map<string, FileLink | null>()

export async function getFileLink(projectId: string): Promise<FileLink | null> {
  if (cache.has(projectId)) return cache.get(projectId) ?? null
  let link: FileLink | null = null
  try { link = (await run<FileLink>('readonly', (s) => s.get(projectId))) ?? null } catch { /* storage off: no link */ }
  cache.set(projectId, link)
  return link
}

/** The link if it is already in memory (no IndexedDB round trip). */
export function peekFileLink(projectId: string): FileLink | null | undefined {
  return cache.get(projectId)
}

export async function setFileLink(link: FileLink): Promise<void> {
  cache.set(link.projectId, link)
  // Not every browser can store a handle (a clone error): the link then lasts until reload.
  try { await run('readwrite', (s) => s.put(link)) } catch { /* keep the in-memory link */ }
}

export async function forgetFileLink(projectId: string): Promise<void> {
  cache.set(projectId, null)
  try { await run('readwrite', (s) => s.delete(projectId)) } catch { /* nothing stored */ }
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>
}

/** After a reload a stored handle needs the user's OK again. Call from a click or key press. */
export async function canWrite(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as PermissionHandle
  if (!h.queryPermission) return true
  try {
    if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true
    return (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted'
  } catch {
    return false
  }
}

// dev/test hook
export function _resetFileLinkCache() { cache.clear() }
