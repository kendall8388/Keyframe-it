/* Local Studio transfers. Version 1 of the database stays compatible with older open tabs. */
(() => {
  if (globalThis.KeyframeTransfers?.version === 2) return;
  const DB = 'keyframe-handoff', STORE = 'bundles', LEGACY = 'next', STALE = 120000;
  const KINDS = new Set(['sheets', 'image', 'spine', 'pixelforge']);
  const uid = () => `t_${crypto.randomUUID()}`;
  function targetHref(kind, id) {
    const q = encodeURIComponent(id);
    return kind === 'spine' ? `/?from=puppeteer&transfer=${q}` : kind === 'pixelforge' ? `/pixelforge?transfer=${q}#from-studio` : `/sprite-puppeteer?transfer=${q}#from-keyframe`;
  }
  function metadata(h, key) {
    const id = h.id || (key === LEGACY ? 'legacy' : String(key));
    const interrupted = h.status === 'importing' && Date.now() - h.updatedAt > STALE;
    const status = interrupted ? 'failed' : h.status || 'pending';
    return { id, name: String(h.name || 'Untitled transfer'), kind: h.kind, from: h.from || 'studio',
      status, createdAt: h.createdAt, updatedAt: h.updatedAt || h.createdAt, attempts: h.attempts || 0,
      error: interrupted ? 'Import was interrupted. Your transfer files are still available.' : h.error || '',
      targetHref: targetHref(h.kind, id), receipt: h.receipt || null,
      canRetry: status !== 'imported', canRemove: status !== 'importing' };
  }
  function open() {
    return new Promise((resolve, reject) => {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE); };
      q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); resolve(db); };
      q.onerror = () => reject(q.error || new Error('Browser storage is unavailable.'));
      q.onblocked = () => reject(new Error('Close older Studio tabs and try again.'));
    });
  }
  async function transaction(mode, run) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode); let result, failure;
        const fail = error => { failure = error; tx.abort(); };
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => reject(failure || tx.error || new Error('Transfer storage failed. Your files have not been sent.'));
        try { run(tx.objectStore(STORE), value => { result = value; }, fail); } catch (error) { fail(error); }
      });
    } finally { db.close(); }
  }
  function scan(store, done) {
    const rows = [], request = store.openCursor();
    request.onsuccess = () => { const cursor = request.result; if (!cursor) return done(rows); rows.push({ key: cursor.key, h: cursor.value }); cursor.continue(); };
  }
  function pruneReceipts(store) {
    scan(store, rows => {
      const completed = rows.filter(row => row.h.status === 'imported').sort((a, b) => b.h.updatedAt - a.h.updatedAt);
      for (const row of completed.slice(40)) store.delete(row.key);
    });
  }
  async function put(input) {
    if (!input || !KINDS.has(input.kind) || !Array.isArray(input.files) || !input.files.length || input.files.some(f => !f || !(f.data instanceof Blob) || typeof f.path !== 'string')) throw new Error('A transfer needs valid local files and a supported destination.');
    const now = Date.now(), h = { id: uid(), kind: input.kind, from: String(input.from || 'studio').slice(0, 40), name: String(input.name || 'Untitled transfer').slice(0, 200), files: input.files, createdAt: now, updatedAt: now, status: 'pending', attempts: 0, error: '' };
    return transaction('readwrite', (store, done) => { store.put(h, h.id); done(metadata(h, h.id)); });
  }
  /** Claim without deleting. A matching destination must complete() or fail() after import. */
  async function take(kinds, requestedId = new URLSearchParams(location.search).get('transfer')) {
    kinds = Array.isArray(kinds) ? kinds : [kinds];
    return transaction('readwrite', (store, done) => scan(store, rows => {
      const candidates = rows.filter(({ h, key }) => kinds.includes(h.kind) && Array.isArray(h.files) && h.files.length && h.status !== 'imported' &&
        (requestedId ? key === requestedId || (requestedId === 'legacy' && key === LEGACY) : key === LEGACY || !h.status || h.status === 'pending' || (h.status === 'importing' && Date.now() - h.updatedAt > STALE)));
      candidates.sort((a, b) => (a.key === LEGACY ? -1 : b.key === LEGACY ? 1 : a.h.createdAt - b.h.createdAt));
      const row = candidates[0]; if (!row) return done(null);
      const h = { ...row.h, id: row.h.id || uid(), status: 'importing', updatedAt: Date.now(), attempts: (row.h.attempts || 0) + 1, error: '' };
      if (row.key !== h.id) store.delete(row.key);
      store.put(h, h.id); done(h);
    }));
  }
  async function update(id, change) {
    return transaction('readwrite', (store, done, fail) => {
      const key = id === 'legacy' ? LEGACY : id, get = store.get(key);
      get.onsuccess = () => {
        if (!get.result) return fail(new Error('This transfer no longer exists.'));
        const h = { ...get.result };
        try { change(h); store.put(h, key); done(metadata(h, key)); } catch (error) { fail(error); }
      };
    });
  }
  async function complete(id, receipt = null) {
    const out = await update(id, h => { h.status = 'imported'; h.updatedAt = Date.now(); h.error = ''; h.receipt = receipt; delete h.files; });
    await transaction('readwrite', store => pruneReceipts(store)); return out;
  }
  async function fail(id, error) {
    return update(id, h => { if (h.status === 'imported') return; h.status = 'failed'; h.updatedAt = Date.now(); h.error = String(error?.message || error || 'Import did not finish.').slice(0, 300); });
  }
  async function retry(id) {
    const out = await update(id, h => { if (h.status === 'imported' || !h.files?.length) throw new Error('This transfer was already imported. Open the destination project instead.'); h.status = 'pending'; h.updatedAt = Date.now(); h.error = ''; });
    return out.targetHref;
  }
  async function list() {
    return transaction('readonly', (store, done) => scan(store, rows => done(rows.filter(row => KINDS.has(row.h.kind)).map(row => metadata(row.h, row.key)).sort((a, b) => b.updatedAt - a.updatedAt))));
  }
  async function remove(id) { return transaction('readwrite', (store, done) => { store.delete(id === 'legacy' ? LEGACY : id); done(true); }); }
  globalThis.KeyframeTransfers = Object.freeze({ version: 2, put, take, complete, fail, retry, list, remove });
})();
