import type { SkeletonDoc } from './types'

export interface Checkpoint { id: string; projectId: string; name: string; createdAt: number; doc: SkeletonDoc }
// A separate database leaves the existing autosave database and open tabs untouched.
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('keyframe-checkpoints', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('versions', { keyPath: 'id' }).createIndex('projectId', 'projectId')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('versions', mode)
      const request = run(tx.objectStore('versions'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Checkpoint storage failed. Keep a project JSON backup.'))
    })
  } finally { db.close() }
}
export async function saveCheckpoint(projectId: string, name: string, doc: SkeletonDoc) {
  if (!name.trim()) throw new Error('Give this checkpoint a name.')
  const checkpoint: Checkpoint = { id: crypto.randomUUID(), projectId, name: name.trim().slice(0, 100), createdAt: Date.now(), doc }
  await transaction('readwrite', store => store.add(checkpoint))
  return checkpoint
}
export async function listCheckpoints(projectId: string): Promise<Checkpoint[]> {
  const records = await transaction<Checkpoint[]>('readonly', store => store.index('projectId').getAll(projectId))
  return records.sort((a, b) => b.createdAt - a.createdAt)
}
export async function deleteCheckpoint(id: string) { await transaction('readwrite', store => store.delete(id)) }
