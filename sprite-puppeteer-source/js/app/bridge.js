'use strict';
/* Keyframe.it bridge. On keyframe.it.com Sprite Puppeteer and the Keyframe.it editor share an origin,
   so a character is handed over through IndexedDB: one page writes a bundle of files, opens the other,
   and that page confirms it after import and local save. Keyframe.it's side is src/handoff.ts: keep the
   database, store and record shape in step.
     in:  /sprite-puppeteer#from-keyframe  — sprite sheets rendered from a Keyframe.it rig, MeshForge or
                                            PixelForge (kind 'sheets'), or one sprite to rig from PixelForge (kind 'image')
     out: /?from=puppeteer                  — this rigged character as Spine files (kind 'spine') */
const KF_BRIDGE = { on: /^\/sprite-puppeteer\/?$/.test(location.pathname) };
async function bridgeTransfers() {
  if (!globalThis.KeyframeTransfers) await import('/studio-transfers.js');
  if (!globalThis.KeyframeTransfers) throw new Error('Studio transfers could not load. Reload and try again.');
  return globalThis.KeyframeTransfers;
}
async function bridgePut(h) { return (await bridgeTransfers()).put(h); }
async function bridgeTake(kinds) { return (await bridgeTransfers()).take(kinds); }
/* Keep transferred files until the import and its local project save both succeed. */
async function importFromKeyframe() {
  history.replaceState(null, '', location.pathname + location.search);
  let h = null, opened = false;
  try {
    h = await bridgeTake(['sheets', 'image']);
    if (!h || !h.files?.length) throw new Error('Nothing was waiting to open. Check Studio → Transfers for pending work.');
    const list = h.files.map(f => { const file = new File([f.data], f.path.slice(f.path.lastIndexOf('/') + 1), { type: f.type }); file.relPath = f.path; return file; });
    const fromName = { meshforge: 'MeshForge', pixelforge: 'PixelForge', studio: 'your Studio asset shelf' }[h.from] || 'Keyframe.it';
    const ok = h.kind === 'image' ? await loadFile(list[0]) : await loadSheetFiles(list);
    if (!ok) throw new Error('The character could not be imported. Your transfer is kept for retry.');
    opened = true; PROJ.name = h.name || PROJ.name; PROJ.dirty = true;
    if (!(await saveProjectNow(true))) throw new Error('The character opened, but this browser could not save it. Save a project backup; your transfer is also kept for retry.');
    await (await bridgeTransfers()).complete(h.id, { projectId: PROJ.id });
    setTimeout(() => toast((h.name || 'Your character') + ' is here from ' + fromName + '. ' + (h.kind === 'image' ? 'Check the joints in Rig mode, then animate it.' : 'Press Play to take it into the arena.'), 5200), 4800);
    return true;
  } catch (error) {
    if (h?.id) await (await bridgeTransfers()).fail(h.id, error).catch(() => {});
    toast('Couldn’t finish the transfer: ' + (error.message || error) + ' Open Studio → Transfers to retry.', 8000);
    return opened;
  } finally {
    const url = new URL(location.href); url.searchParams.delete('transfer'); history.replaceState(null, '', url);
  }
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
    const transfer = await bridgePut({ kind: 'spine', from: 'puppeteer', name, files, createdAt: Date.now() });
    const link = $('bToKeyframeLink'); if (link) link.href = transfer.targetHref;
    if (tab && !tab.closed) tab.location.replace(transfer.targetHref);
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
