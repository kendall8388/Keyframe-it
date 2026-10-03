// Passing a character between Keyframe.it and Sprite Puppeteer. Both run on the same origin, so
// one side writes a bundle of files into IndexedDB and opens the other page, which takes it (read
// once, then deleted). Sprite Puppeteer has its own copy of this in js/app/bridge.js: keep the
// database, store and record shape in step.
//
//   kind 'sheets': sprite sheets (PNG + JSON per clip) for Sprite Puppeteer's sheet importer
//   kind 'spine':  a Spine JSON + atlas + PNG for Keyframe.it's Spine importer
//   kind 'pixelforge': sprite sheets for PixelForge to turn into pixel art (its js/app/handoff.js)

export interface HandoffFile { path: string; type: string; data: Blob }
export interface Handoff { kind: 'sheets' | 'spine' | 'pixelforge'; from: 'keyframe' | 'puppeteer' | 'pixelforge'; name: string; files: HandoffFile[]; createdAt: number }

const DB = 'keyframe-handoff'
const STORE = 'bundles'
const KEY = 'next'
const MAX_AGE = 30 * 60_000 // a bundle nobody picked up within half an hour is stale

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Storage is not available'))
  })
}

export async function putHandoff(h: Handoff): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(h, KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Could not hand the character over'))
      tx.onabort = () => reject(tx.error ?? new Error('Could not hand the character over (storage full?)'))
    })
  } finally { db.close() }
}

/** Read the waiting bundle for `kind` and delete it. */
export async function takeHandoff(kind: Handoff['kind']): Promise<Handoff | null> {
  const db = await open()
  try {
    return await new Promise<Handoff | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const get = store.get(KEY)
      let out: Handoff | null = null
      get.onsuccess = () => {
        const h = get.result as Handoff | undefined
        if (h && h.kind === kind) { out = Date.now() - h.createdAt < MAX_AGE ? h : null; store.delete(KEY) }
      }
      tx.oncomplete = () => resolve(out)
      tx.onerror = () => reject(tx.error)
    })
  } finally { db.close() }
}

/** window.open before any await (a later call is a blocked pop-up), showing a note while we work. */
export function openPendingTab(message: string): Window | null {
  const w = window.open('', '_blank')
  if (!w) return null
  try {
    w.document.title = 'Opening…'
    const light = document.documentElement.dataset.theme === 'light'
    w.document.body.style.cssText = `margin:0;display:grid;place-items:center;height:100vh;background:${light ? '#e9edf2' : '#141a23'};color:${light ? '#24303d' : '#c9d4e0'};font:16px system-ui,sans-serif`
    w.document.body.textContent = message
  } catch { /* the tab still works as a target */ }
  return w
}
