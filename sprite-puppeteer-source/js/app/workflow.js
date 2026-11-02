'use strict';
/* Product workflow helpers. Analytics accept only a fixed list of non-personal fields. */
const USAGE_VALUES = { format: new Set(['sheet','godot','unity','gm','frames','spine','gif','looks']), kind: new Set(['sheet','rigged','image','layered','project']), sample: new Set(['orc','knight','golem']) };
const PUPPETEER_EVENTS = new Set(['import_complete', 'sample_open', 'play_test', 'export_complete', 'export_cancel', 'export_error']);
function puppeteerEvent(name, data = {}) {
  if (!PUPPETEER_EVENTS.has(name)) return;
  const props = {};
  for (const key of ['format', 'kind', 'sample']) if (USAGE_VALUES[key].has(data[key])) props[key] = String(data[key]);
  const event = { name: `puppeteer_${name}`, properties: props };
  // An optional deployment hook forwards these categories when reporting is enabled.
  document.dispatchEvent(new CustomEvent('puppeteer:usage', { detail: event }));
}
$('bQuickImage').onclick = () => $('fImg').click();
$('bQuickSheets').onclick = () => $('fSheets').click();
$('quickSample').onchange = async event => {
  const name = event.target.value; event.target.value = ''; if (!name) return;
  if (name === 'golem') await loadSample(); else await loadSampleNamed(name);
};
$('bQuickBackup').onclick = () => $('bProjSaveFile').click();
$('bRetrySave').onclick = () => saveProjectNow(true);

function syncExportEstimate() {
  if (!APP.S || !studio.ctl.anim || EXPORT_JOB) return;
  try {
    const entries = sheetEntries(), frames = entries.reduce((sum, entry) => sum + frameCount(entry.A), 0);
    const directions = FLIP.on ? flipExportDirs().length : SET.dirs === 'view' ? 1 : dirList().length;
    const animations = new Set(entries.map(entry => entry.A.id)).size;
    const maxCell = FLIP.on ? Object.values(flipCur().anims).map(a => a.looks[FLIP.style]).filter(Boolean).reduce((size, look) => [Math.max(size[0], look.cell[0]), Math.max(size[1], look.cell[1])], [1, 1]) : [Math.ceil(APP.S.body.w * 2.8), Math.ceil(APP.S.body.h * 2.1)];
    const w = maxCell[0] * SET.scale, h = maxCell[1] * SET.scale;
    const memory = Math.ceil(frames * Math.max(1, stageDims('animate').W) * Math.max(1, stageDims('animate').H) * 4 / 1048576);
    $('exportEstimate').textContent = `${animations} animation${animations === 1 ? '' : 's'} · ${directions} direction${directions === 1 ? '' : 's'} · ${frames.toLocaleString()} frames. Estimated cell up to ${w}×${h} px before trimming. ${memory > 160 ? 'Large export: reduce animations or directions if your device runs low on memory.' : 'Final sheet size is shown after trimming; pages are limited to 4096×4096.'}`;
    if (FLIP.on) {
      const set = flipCur(), drawn = set.dirs.length;
      $('dirNote').textContent = `${set.label || FLIP.set} · ${drawn} drawn direction${drawn === 1 ? '' : 's'}. Exporting ${directions}${directions > drawn ? ' (including mirrored directions)' : ''}.`;
    }
  } catch (_) { $('exportEstimate').textContent = 'Choose a character and animation to estimate your export.'; }
}
function preflightExport(format) {
  if (!APP.S) throw new Error('Load a character before exporting.');
  const entries = format === 'gif' ? [{ A: studio.ctl.anim }] : sheetEntries();
  if (!entries.length) throw new Error('There are no animations in the selected directions.');
  const d = stageDims('animate');
  let bytes = entries.reduce((sum, entry) => { const bh = APP.S.body.h, W = Math.max(d.W, Math.round(bh * (entry.A.flip && entry.A.flip.proj ? 2 * (FLIP_THROW + .8) : 2.8))), H = Math.max(d.H, Math.round(bh * 2.1)); return sum + frameCount(entry.A) * W * H * 4; }, 0);
  if (format === 'looks') bytes *= Math.max(1, APP.rig.outfits.length + 1) * (APP.rig.recolors.length + 1);
  if (bytes > 512 * 1048576) throw new Error('This export needs more than 512 MB of frame memory before packing. Choose fewer animations or directions, or export in smaller batches.');
}
document.addEventListener('change', () => { syncExportEstimate(); });
document.addEventListener('click', () => { setTimeout(syncExportEstimate, 0); });
new MutationObserver(syncExportEstimate).observe($('expInfo'), { childList: true });
new MutationObserver(syncExportEstimate).observe(document.body, { attributes: true, attributeFilter: ['data-flip'] });

/* Frame the animation's actual transparent bounds, with whole-pixel scaling and breathing room. */
function frameCharacter() {
  if (!APP.S || !APP.dims || EXPORT_JOB || APP.mode === 'play') return;
  let box;
  const A = studio.ctl.anim, d = stageDims('animate');
  if (A && frameCount(A) * d.W * d.H < 20e6) {
    try { const rendered = renderAnimFrames(A, { fx: false }); box = unionBox([rendered], Math.max(3, Math.round(APP.S.body.h * .08))); } catch (_) { }
  }
  const ctl = studio.ctl, B = APP.S.body;
  const width = box ? box.w : B.w * 1.5, height = box ? box.h : B.h * 1.5;
  let scale = Math.min(view.width * .78 / width, view.height * .78 / height);
  if (scale > 1) scale = Math.floor(scale);
  zoomTo(scale);
  const center = box ? [box.x0 + box.w / 2, box.y0 + box.h / 2] : [ctl.place.x, ctl.place.y - B.h / 2];
  // Render canvases can have a different ground point: retain character-relative offsets.
  if (box) { const bh = B.h, W = Math.max(d.W, Math.round(bh * (A.flip && A.flip.proj ? 2 * (FLIP_THROW + .8) : 2.8))), H = Math.max(d.H, Math.round(bh * 2.1)); center[0] += ctl.place.x - Math.round(W / 2); center[1] += ctl.place.y - (H - (d.H - d.ground)); }
  zoomCenter(center); studio.dirty = true;
}
$('bFrameCharacter').onclick = frameCharacter;
function scheduleCharacterFrame() { requestAnimationFrame(() => { if (APP.S && APP.mode !== 'play' && !EXPORT_JOB) frameCharacter(); }); }
syncExportEstimate();
