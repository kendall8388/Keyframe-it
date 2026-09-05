import type { SkeletonDoc } from './types'

// IndexedDB-backed project storage. Docs embed base64 images, so they can be
// several MB — too big for localStorage, fine for IndexedDB.

export interface ProjectRecord {
  id: string
  name: string
  doc: SkeletonDoc
  updatedAt: number
}

const DB_NAME = 'spine-studio'
const STORE = 'projects'
const LAST_KEY = 'spine-studio:lastProject'

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDB()
  return db.transaction(STORE, mode).objectStore(STORE)
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveProject(rec: ProjectRecord): Promise<void> {
  const db = await openDB()
  try {
    // A successful put request is not a committed transaction (quota/abort can follow).
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Project save failed'))
      tx.onabort = () => reject(tx.error ?? new Error('Project save was aborted'))
      tx.objectStore(STORE).put(rec)
    })
  } finally {
    db.close()
  }
  try {
    localStorage.setItem(LAST_KEY, rec.id)
  } catch {
    /* ignore quota / private mode */
  }
}

export async function loadProject(id: string): Promise<ProjectRecord | undefined> {
  return wrap((await store('readonly')).get(id))
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const all = await wrap<ProjectRecord[]>((await store('readonly')).getAll())
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteProject(id: string): Promise<void> {
  await wrap((await store('readwrite')).delete(id))
  if (localStorage.getItem(LAST_KEY) === id) localStorage.removeItem(LAST_KEY)
}

export function getLastProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_KEY)
  } catch {
    return null
  }
}

export function setLastProjectId(id: string) {
  try {
    localStorage.setItem(LAST_KEY, id)
  } catch {
    /* ignore */
  }
}
