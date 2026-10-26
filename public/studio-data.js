// Local adapters. Never upgrade a tool's database just to display the Studio dashboard.
export const LIBRARIES = {
  keyframe: { name: 'Keyframe.it', db: 'spine-studio', stores: ['projects'], color: 'kf' },
  puppeteer: { name: 'Sprite Puppeteer', db: 'sprite-puppeteer', stores: ['projects', 'list'], color: 'pp' },
  meshforge: { name: 'MeshForge', db: 'meshforge-web', stores: ['jobs', 'files', 'clips', 'concepts'], color: 'mf' },
  pixelforge: { name: 'PixelForge', db: 'pixelforge-projects', stores: ['projects'], color: 'px' },
  studio: { name: 'Asset shelf', db: 'keyframe-studio', stores: ['assets'], color: 'kf' },
};
export function openDatabase(name, create = false) {
  return new Promise((resolve, reject) => {
    let absent = false, finished = false;
    const request = indexedDB.open(name);
    const timer = setTimeout(() => { finished = true; reject(new Error('Browser storage is busy. Close older tabs and try again.')); }, 6000);
    request.onupgradeneeded = () => {
      if (!create) { absent = true; request.transaction.abort(); return; }
      const stores = Object.values(LIBRARIES).find(lib => lib.db === name)?.stores || [];
      for (const store of stores) if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, store === 'files' ? undefined : { keyPath: store === 'concepts' ? 'file' : 'id' });
    };
    request.onsuccess = () => { clearTimeout(timer); if (finished) { request.result.close(); return; } request.result.onversionchange = () => request.result.close(); resolve(request.result); };
    request.onerror = () => { clearTimeout(timer); absent ? resolve(null) : reject(request.error || new Error('Browser storage is unavailable.')); };
  });
}
export async function readStore(tool, store) {
  const library = LIBRARIES[tool]; if (!library?.stores.includes(store)) throw new Error('Unknown library.');
  const db = await openDatabase(library.db); if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(store)) return [];
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly'), source = tx.objectStore(store), rows = [], cursor = source.openCursor();
      cursor.onsuccess = () => { const c = cursor.result; if (c) { rows.push({ key: c.key, value: c.value }); c.continue(); } };
      tx.oncomplete = () => resolve(rows); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Read cancelled.'));
    });
  } finally { db.close(); }
}
export async function writeRows(tool, stores) {
  const library = LIBRARIES[tool]; if (!library || Object.keys(stores).some(store => !library.stores.includes(store))) throw new Error('Unknown library.');
  const db = await openDatabase(library.db, true);
  try {
    const names = Object.keys(stores); if (names.some(name => !db.objectStoreNames.contains(name))) throw new Error('Open this tool once before restoring its projects.');
    await new Promise((resolve, reject) => {
      const tx = db.transaction(names, 'readwrite');
      for (const name of names) { const source = tx.objectStore(name); for (const row of stores[name]) source.keyPath ? source.put(row.value) : source.put(row.value, row.key); }
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Could not save: browser storage may be full.'));
    });
  } finally { db.close(); }
}
export function projectHref(tool, id) {
  const encoded = encodeURIComponent(id);
  return { keyframe: `/?editor=1&project=${encoded}`, puppeteer: `/sprite-puppeteer?project=${encoded}`, meshforge: `/meshforge?project=${encoded}`, pixelforge: `/pixelforge?project=${encoded}` }[tool] || '/studio';
}
export function idFor(tool) {
  return tool === 'meshforge' ? [...crypto.getRandomValues(new Uint8Array(6))].map(n => n.toString(16).padStart(2, '0')).join('') : crypto.randomUUID();
}
export async function listStudioProjects() {
  const [kf, pp, mesh, px] = await Promise.allSettled([readStore('keyframe', 'projects'), readStore('puppeteer', 'list'), readStore('meshforge', 'jobs'), readStore('pixelforge', 'projects')]);
  const rows = result => result.status === 'fulfilled' ? result.value.map(row => row.value) : [];
  const warnings = [kf, pp, mesh, px].filter(r => r.status === 'rejected').map(r => r.reason?.message || 'A library could not be read.');
  const projects = [
    ...rows(kf).map(p => ({ tool: 'keyframe', id: p.id, name: p.name || p.doc?.name || 'Untitled', updated: p.updatedAt, thumb: p.doc?.images?.find(im => im.src?.startsWith('data:image/'))?.src, detail: `${p.doc?.animations?.length || 0} animations` })),
    ...rows(pp).map(p => ({ tool: 'puppeteer', id: p.id, name: p.name, updated: p.updated, thumb: p.thumb, detail: p.sheets ? `${p.sheets} camera sets` : `${p.views || 1} drawn views` })),
    ...rows(mesh).map(p => ({ tool: 'meshforge', id: p.id, name: p.name || p.original_name || 'Model', updated: (p.finished_at || p.created_at || 0) * 1000, detail: p.status === 'done' ? '3D model' : p.status, thumbnailFile: p.files?.thumbnail, parent: p.source_job })),
    ...rows(px).map(p => ({ tool: 'pixelforge', id: p.id, name: p.name || p.doc?.name || 'Pixel project', updated: p.updatedAt, thumb: p.thumbnail, detail: `${p.doc?.frames?.length || 0} frames` })),
  ].filter(p => typeof p.id === 'string').sort((a, b) => (b.updated || 0) - (a.updated || 0));
  return { projects, warnings };
}
export async function addAssets(files) {
  const rows = files.map(file => ({ key: null, value: { id: idFor('studio'), name: file.name.slice(0, 180), type: file.type, size: file.size, createdAt: Date.now(), blob: file } }));
  await writeRows('studio', { assets: rows }); return rows.map(r => r.value);
}
export async function removeAsset(id) {
  const db = await openDatabase(LIBRARIES.studio.db); if (!db) return;
  try { await new Promise((resolve, reject) => { const tx = db.transaction('assets', 'readwrite'); tx.objectStore('assets').delete(id); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); } finally { db.close(); }
}
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 15000);
}
