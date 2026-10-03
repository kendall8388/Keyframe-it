'use strict';
/* Keyframe.it bridge. On keyframe.it.com Sprite Puppeteer and the Keyframe.it editor share an origin,
   so a character is handed over through IndexedDB: one page writes a bundle of files, opens the other,
   and that page takes it (read once, then deleted). Keyframe.it's side is src/handoff.ts: keep the
   database, store and record shape in step.
     in:  /sprite-puppeteer#from-keyframe  — sprite sheets rendered from a Keyframe.it rig, MeshForge or
                                            PixelForge (kind 'sheets'), or one sprite to rig from PixelForge (kind 'image')
     out: /?from=puppeteer                  — this rigged character as Spine files (kind 'spine') */
const KF_BRIDGE = { db: 'keyframe-handoff', store: 'bundles', key: 'next', maxAge: 30 * 60000,
  on: /^\/sprite-puppeteer\/?$/.test(location.pathname) };   // only where Keyframe.it is next door

function bridgeDb() {
  return new Promise((res, rej) => {
    const q = indexedDB.open(KF_BRIDGE.db, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(KF_BRIDGE.store)) q.result.createObjectStore(KF_BRIDGE.store); };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error || new Error('Storage is not available'));
  });
}
async function bridgePut(h) {
  const db = await bridgeDb();
  try {
    await new Promise((res, rej) => { const tx = db.transaction(KF_BRIDGE.store, 'readwrite'); tx.objectStore(KF_BRIDGE.store).put(h, KF_BRIDGE.key);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Could not hand the character over (storage full?)')); });
  } finally { db.close(); }
}
async function bridgeTake(kinds) {
  if (!Array.isArray(kinds)) kinds = [kinds];
  const db = await bridgeDb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction(KF_BRIDGE.store, 'readwrite'), st = tx.objectStore(KF_BRIDGE.store), g = st.get(KF_BRIDGE.key); let out = null;
      g.onsuccess = () => { const h = g.result; if (h && kinds.includes(h.kind)) { out = Date.now() - h.createdAt < KF_BRIDGE.maxAge ? h : null; st.delete(KF_BRIDGE.key); } };
      tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error);
    });
  } finally { db.close(); }
}

/* in: called by boot when the page opens with #from-keyframe. True when a character was loaded. */
async function importFromKeyframe() {
  history.replaceState(null, '', location.pathname + location.search);   // a reload opens your last project, not an empty hand-over
  let h = null;
  try { h = await bridgeTake(['sheets', 'image']); } catch (e) { toast(`Couldn't read the hand-over: ${e.message || e}`, 6000); return false; }
  if (!h || !h.files || !h.files.length) { toast('Nothing was waiting to open. Send it again from the Keyframe.it editor (Menu → Send to Sprite Puppeteer), MeshForge (sprite sheets → Also open in Sprite Puppeteer) or PixelForge (Export → Open in Sprite Puppeteer).', 7000); return false; }
  const list = h.files.map(f => { const file = new File([f.data], f.path.slice(f.path.lastIndexOf('/') + 1), { type: f.type }); file.relPath = f.path; return file; });
  const fromName = { meshforge: 'MeshForge', pixelforge: 'PixelForge' }[h.from] || 'Keyframe.it';
  if (h.kind === 'image') {   // one sprite from PixelForge: load it like an opened file, ready to rig
    const ok = await loadFile(list[0]);
    if (ok) setTimeout(() => toast(`${h.name || 'Your sprite'} is here from ${fromName}. Check the joints in Rig mode, then animate it.`, 5200), 4800);
    return ok;
  }
  const ok = await loadSheetFiles(list);
  if (ok) {
    if (typeof PROJ === 'object') { PROJ.name = h.name || PROJ.name; PROJ.dirty = true; }
    if (typeof syncProjectChip === 'function') syncProjectChip();
    setTimeout(() => toast(`${h.name || 'Your character'} is here from ${fromName}. Press Play to take it into the arena.`, 5200), 5400);
  }
  return ok;
}

/* out: this rigged character, all its moves, to the Keyframe.it editor as a Spine skeleton */
async function sendToKeyframe() {
  if (typeof FLIP === 'object' && FLIP.on) { toast('Keyframe.it takes rigged characters. Sprite-sheet characters are already frames.', 5000); return; }
  if (!APP.S || !APP.rig) { toast('Load or rig a character first.'); return; }
  const tab = window.open('', '_blank');   // inside the click, or it's a blocked pop-up
  if (tab) try { tab.document.title = 'Opening Keyframe.it…'; tab.document.body.style.cssText = 'margin:0;display:grid;place-items:center;height:100vh;background:#141a23;color:#c9d4e0;font:16px system-ui,sans-serif'; tab.document.body.textContent = 'Handing your character to Keyframe.it…'; } catch (e) { /* still usable */ }
  try {
    const r = await spineFiles(ANIMS);
    const type = n => /\.png$/i.test(n) ? 'image/png' : /\.json$/i.test(n) ? 'application/json' : 'text/plain';
    const files = r.files.filter(f => !/readme/i.test(f.name)).map(f => ({ path: f.name, type: type(f.name), data: new Blob([f.data], { type: type(f.name) }) }));
    const name = String(PROJ.name || (APP.S && APP.S.name) || APP.baseName || 'character').replace(/\.(png|gif|webp|jpe?g|aseprite|ase|psd)$/i, '');
    await bridgePut({ kind: 'spine', from: 'puppeteer', name, files, createdAt: Date.now() });
    if (tab && !tab.closed) tab.location.replace('/?from=puppeteer');
    else { const a = $('bToKeyframeLink'); if (a) { a.hidden = false; a.style.display = 'inline'; a.focus(); } toast('Your browser blocked the new tab. Use the link under the button.', 5000); }
  } catch (e) { if (tab) tab.close(); toast(`Couldn't send it: ${e.message || e}`, 6000); }
}

(function initBridge() {
  const btn = $('bToKeyframe'), row = btn && btn.closest('.kf-bridge');
  if (!btn) return;
  if (!KF_BRIDGE.on) { row.style.display = 'none'; return; }
  // no await before sendToKeyframe's window.open: the click has to still count as the user's
  btn.onclick = async () => { if (btn.disabled) return; btn.disabled = true; try { await sendToKeyframe(); } finally { btn.disabled = false; } };
})();
