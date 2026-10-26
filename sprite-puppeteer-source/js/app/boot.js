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
  // a link ending in #orc, #knight or #golem opens that sample; otherwise the last character you worked on,
  // and the first time (or with nothing saved) the sample orc, isometric facing down, playing Idle
  const ask = /^#(orc|knight|golem)$/.test(location.hash) ? location.hash.slice(1) : null;
  // #from-keyframe: a character sent from the Keyframe.it editor (bridge.js)
  const fromKf = location.hash === '#from-keyframe' && typeof importFromKeyframe === 'function';
  const opened = fromKf ? await importFromKeyframe() : ask === 'golem' ? (await loadSample(), true) : ask ? await loadSampleNamed(ask) : false;
  const restored = opened || await restoreLastProject();
  if (!restored) {
    if (!(await loadSampleNamed('orc'))) await loadSample();
    if (ANIM.idle) { studio.next = null; selectAnim(ANIM.idle); seek(0); studio.playing = true; updatePlayIcon(); }
  }
  syncViewsUI(); syncOutfitUI(); syncProjectChip(); syncExportEstimate(); scheduleCharacterFrame();
  if (restored && !opened) toast(`Welcome back: ${PROJ.name} is open. Projects has your other characters.`, 4200);
  if (!reduceMotion && APP.mode === 'animate' && ANIM.assemble) { studio.next = ANIM[SET.anim] || ANIM.idle; selectAnim(ANIM.assemble); }
})().catch(e => { toast(e.message); if (!APP.S) loadSample(); });
let lastTs = 0;
function loop(ts) {
  const dt = Math.min(0.1, lastTs ? (ts - lastTs) / 1000 : 0); lastTs = ts;
  if (APP.S && BUF && !EXPORT_JOB) { try { if (APP.mode === 'play') playTick(dt); else studioTick(dt); } catch (e) { console.error(e); } }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
new MutationObserver(() => drawTimeline()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => drawTimeline());
