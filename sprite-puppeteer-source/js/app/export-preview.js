'use strict';
let SHEET_PREVIEW = null;
function packedKey(base) { return base + '|' + recordSig(projectRecord()) + '|' + JSON.stringify(SET); }
function exportNames(entries) {
  if (!entries.length) throw new Error('Select at least one animation to export.');
  const one = entries.length === 1, who = slugId(APP.baseName).replace(/_/g, '-'), zipBase = `${who}${one ? '-' + slugId(entries[0].tag).replace(/_/g, '-') : ''}`;
  return { zipBase, base: SET.format === 'sheet' || SET.format === 'frames' ? zipBase : who };
}
async function packedExport(entries, base) {
  const key = packedKey(base);
  if (SHEET_PREVIEW?.key === key) return SHEET_PREVIEW.r;
  SHEET_PREVIEW = null; const r = await buildSheet(entries, base);
  // Packed canvases now supply engine frame/strip images; release the untrimmed frame buffers.
  for (const set of r.sets) for (const frame of set.frames) delete frame.rgba;
  SHEET_PREVIEW = { key, r, base }; return r;
}
function drawSheetPreview() {
  if (!SHEET_PREVIEW) return;
  const r = SHEET_PREVIEW.r, page = +$('previewPage').value, P = r.pages[page], c = $('sheetPreview'), sc = Math.min(760 / P.w, 1024 / P.h);
  c.width = Math.max(1, Math.round(P.w * sc)); c.height = Math.max(1, Math.round(P.h * sc));
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.clearRect(0, 0, c.width, c.height); x.drawImage(P.canvas, 0, 0, c.width, c.height);
  const display = Math.max(1, c.parentElement.clientWidth || 760) / c.width, radius = 7 / display;
  if ($('previewPivots').checked) for (const l of r.layout) for (const [cx, cy, pg] of l.cells) if (pg === page) {
    const px = (cx + l.pvx) * sc, py = (cy + l.pvy) * sc; x.strokeStyle = '#f43580'; x.lineWidth = 1.5 / display; x.beginPath(); x.moveTo(px - radius, py); x.lineTo(px + radius, py); x.moveTo(px, py - radius); x.lineTo(px, py + radius); x.stroke();
  }
  $('previewInfo').textContent = `${r.count} frames · ${r.pages.length} page${r.pages.length === 1 ? '' : 's'} · page ${page + 1}: ${P.w}×${P.h} px · transparent PNG · ${Math.ceil(r.pages.reduce((n, p) => n + p.png.length, 0) / 1024).toLocaleString()} KB of PNG images`;
}
$('bPreviewSheet').onclick = async () => {
  if (EXPORT_JOB) return;
  try {
    await runExportJob(async () => { const entries = sheetEntries(), { base } = exportNames(entries); await packedExport(entries, base); }, 'preview');
    $('previewPage').replaceChildren(); SHEET_PREVIEW.r.pages.forEach((P, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `Page ${i + 1} · ${P.w}×${P.h}`; $('previewPage').append(o); });
    $('dlgSheetPreview').showModal(); drawSheetPreview();
  } catch (error) { toast(error.name === 'AbortError' ? 'Preview cancelled.' : error.message, 6000); }
};
$('previewPage').onchange = drawSheetPreview; $('previewPivots').onchange = drawSheetPreview;
$('bPreviewClose').onclick = () => $('dlgSheetPreview').close();
$('bPreviewDownload').onclick = () => { $('dlgSheetPreview').close(); $('bSheet').click(); };
