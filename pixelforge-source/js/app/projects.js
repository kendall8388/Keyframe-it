// PixelForge's editable local projects, also shown by /studio. No images leave the browser.
export function initProjects(api) {
  const { S, setDoc, settled, toast, resCanvas, normalize } = api;
  let id = null, saved = '', saving = null, restoring = false, revision = 0;
  const status = document.getElementById('pfSaveStatus');
  function database() {
    return new Promise((resolve, reject) => { const q = indexedDB.open('pixelforge-projects', 1); q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains('projects')) q.result.createObjectStore('projects', { keyPath: 'id' }); }; q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); q.onblocked = () => reject(new Error('Close older PixelForge tabs and try again.')); });
  }
  async function transaction(mode, action) {
    const db = await database();
    try { return await new Promise((resolve, reject) => { const tx = db.transaction('projects', mode), q = action(tx.objectStore('projects')); tx.oncomplete = () => resolve(q?.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Browser storage is full or unavailable.')); }); } finally { db.close(); }
  }
  const signature = () => [S.docVer, S.ver, S.editVer.join(','), S.doc?.name, revision].join('|');
  function snapshot() {
    let thumbnail = '';
    try { const source = resCanvas(S.cur), c = document.createElement('canvas'); c.width = c.height = 144; const x = c.getContext('2d'), sc = Math.min(136 / source.width, 136 / source.height); x.imageSmoothingEnabled = false; x.drawImage(source, (144 - source.width * sc) / 2, (144 - source.height * sc) / 2, source.width * sc, source.height * sc); thumbnail = c.toDataURL('image/png'); } catch { }
    return structuredClone({ id: id ||= crypto.randomUUID(), name: S.doc.name || 'Pixel project', doc: S.doc, settings: S.settings, editStore: S.editStore, editVer: S.editVer, look: S.look, thumbnail, updatedAt: Date.now() });
  }
  async function save(force = false) {
    if (!S.doc || restoring) return true;
    if (saving) { await saving; return save(force); }
    await settled();
    if (!S.doc || restoring) return true;
    if (saving) { await saving; return save(force); }
    const sig = signature(); if (!force && sig === saved) return true;
    status.textContent = 'Saving…'; status.dataset.state = 'saving';
    saving = (async () => {
      try { const record = snapshot(); await transaction('readwrite', store => store.put(record)); saved = sig; try { localStorage.setItem('pixelforge:lastProject', record.id); } catch { } status.textContent = 'Saved in this browser'; status.dataset.state = 'saved'; return true; }
      catch (error) { status.textContent = 'Couldn’t save — retry or keep a backup from Export'; status.dataset.state = 'error'; return false; }
      finally { saving = null; }
    })();
    return saving;
  }
  async function beforeReplace() {
    if (restoring || !S.doc) return;
    if (!(await save(false))) {
      const allow = await new Promise(resolve => {
        const dialog = document.getElementById('pfUnsaved'); dialog.showModal();
        document.getElementById('pfStay').onclick = () => { dialog.close(); resolve(false); };
        document.getElementById('pfDiscard').onclick = () => { dialog.close(); resolve(true); };
        dialog.oncancel = e => { e.preventDefault(); dialog.close(); resolve(false); };
      });
      if (!allow) throw new Error('Your current picture is still open. Export a copy or retry saving first.');
    }
    id = null; saved = '';
  }
  async function open(projectId) {
    if (projectId === id && S.doc) return save(true);
    const record = await transaction('readonly', store => store.get(projectId)); if (!record) throw new Error('That PixelForge project is no longer in this browser.');
    if (S.doc) await beforeReplace(); restoring = true;
    try {
      await setDoc(record.doc, { settings: normalize(record.settings || {}), preserveSize: true });
      S.editStore = record.editStore || record.doc.frames.map(() => new Map()); S.editVer = record.editVer || record.doc.frames.map(() => 0); S.look = record.look || null;
      api.run(); await settled(); id = record.id; saved = signature(); status.textContent = 'Saved in this browser'; status.dataset.state = 'saved';
      try { localStorage.setItem('pixelforge:lastProject', id); } catch { } return true;
    } finally { restoring = false; }
  }
  async function restore() {
    let last; try { last = new URL(location.href).searchParams.get('project') || localStorage.getItem('pixelforge:lastProject'); } catch { }
    if (!last) return false;
    try { await open(last); const url = new URL(location.href); url.searchParams.delete('project'); history.replaceState(null, '', url); return true; }
    catch (error) { toast(error.message, 6000, true); return false; }
  }
  document.getElementById('pfSave').onclick = () => save(true);
  document.addEventListener('change', () => revision++);
  setInterval(() => { if (S.doc && !restoring && !saving && !S.running && !S.pending && signature() !== saved) void save(); }, 2000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) void save(); });
  window.addEventListener('beforeunload', e => { if (S.doc && (saving || signature() !== saved)) { e.preventDefault(); e.returnValue = ''; } });
  const projects = { save, open, restore, beforeReplace, get id() { return id; }, list: () => transaction('readonly', store => store.getAll()) };
  window.pixelForgeProjects = projects; return projects;
}
