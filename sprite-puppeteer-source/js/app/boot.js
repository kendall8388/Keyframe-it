'use strict';
/* Start-up: build the UI, load the sample, run the main loop. */
/* ================= boot ================= */
useAnims(BT.id);   // re-resolve with the saved style choices
buildAnimButtons();
initPaintUI();
initFaceUI();
buildPlayKeys();
setMode(['play', 'rig', 'edit'].includes(SET.mode) ? SET.mode : 'animate');
(async () => {
  // reopen the character you were working on; the sample golem the first time
  // a link ending in #orc opens that sample; otherwise the last character you worked on
  const ask = /^#(orc)$/.test(location.hash) ? location.hash.slice(1) : null;
  const opened = ask ? await loadSampleNamed(ask) : false;
  const restored = opened || await restoreLastProject();
  if (!restored) await loadSample();
  syncViewsUI(); syncOutfitUI(); syncProjectChip();
  if (restored && !opened) toast(`Welcome back: ${PROJ.name} is open. Projects has your other characters.`, 4200);
  if (!reduceMotion && APP.mode === 'animate' && ANIM.assemble) { studio.next = ANIM[SET.anim] || ANIM.idle; selectAnim(ANIM.assemble); }
})().catch(e => { toast(e.message); if (!APP.S) loadSample(); });
let lastTs = 0;
function loop(ts) {
  const dt = Math.min(0.1, lastTs ? (ts - lastTs) / 1000 : 0); lastTs = ts;
  if (APP.S && BUF) { try { if (APP.mode === 'play') playTick(dt); else studioTick(dt); } catch (e) { console.error(e); } }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
new MutationObserver(() => drawTimeline()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => drawTimeline());
