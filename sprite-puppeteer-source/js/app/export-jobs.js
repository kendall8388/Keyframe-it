'use strict';
/* One export at a time. Cooperative checkpoints keep Cancel and browser painting responsive. */
var EXPORT_JOB = null;
const exportStopped = () => new DOMException('Export cancelled.', 'AbortError');
function checkExport() { if (EXPORT_JOB && EXPORT_JOB.cancelled) throw exportStopped(); }
async function exportCheckpoint(label, fraction, force = false) {
  checkExport();
  const job = EXPORT_JOB; if (!job) return;
  if (label) job.label = label;
  if (Number.isFinite(fraction)) job.progress = Math.max(job.progress, Math.min(99, fraction * 100));
  const now = performance.now();
  if (!force && now - job.yielded < 18) return;
  $('exportProgressText').textContent = job.label;
  $('exportProgress').value = job.progress;
  job.yielded = now;
  await new Promise(resolve => setTimeout(resolve, 0));
  checkExport();
}
async function runExportJob(fn, format = SET.format, show = true) {
  if (EXPORT_JOB) throw new Error('An export is already running. Finish or cancel it first.');
  if (PROJ.busy || FLIP.busy) throw new Error('The character is still loading. Try exporting once it is ready.');
  const job = EXPORT_JOB = { cancelled: false, progress: 0, yielded: 0, label: 'Checking settings…', format, files: 0 };
  const wasPlaying = studio.playing;
  studio.playing = false; updatePlayIcon();
  const dialog = $('dlgExportProgress');
  try {
    if (show) { $('exportProgress').value = 0; $('exportProgressText').textContent = job.label; dialog.showModal(); }
    if (typeof preflightExport === 'function') preflightExport(format);
    const warnings = format === 'preview' ? 0 : checkGame(format);
    if (warnings && show) toast(warnings + ' export warnings. Review them in Export.', 5000);
    await exportCheckpoint('Preparing frames…', 0, true);
    const result = await fn();
    checkExport();
    if (format !== 'preview' && typeof puppeteerEvent === 'function') puppeteerEvent('export_complete', { format, kind: FLIP.on ? 'sheet' : 'rigged' });
    return result;
  } catch (error) {
    if (format !== 'preview' && typeof puppeteerEvent === 'function') puppeteerEvent(error.name === 'AbortError' ? 'export_cancel' : 'export_error', { format });
    throw error;
  } finally {
    if (dialog.open) dialog.close();
    EXPORT_JOB = null; studio.playing = wasPlaying; studio.dirty = true; updatePlayIcon();
    if (typeof syncExportEstimate === 'function') syncExportEstimate();
  }
}
$('bCancelExport').onclick = () => { if (EXPORT_JOB) { EXPORT_JOB.cancelled = true; $('exportProgressText').textContent = 'Cancelling…'; } };
$('dlgExportProgress').addEventListener('cancel', event => { event.preventDefault(); $('bCancelExport').click(); });
document.addEventListener('keydown', event => {
  if (!EXPORT_JOB) return;
  if (event.key === 'Escape') { event.preventDefault(); $('bCancelExport').click(); }
  // Keep native dialog/button actions, while preventing app animation shortcuts.
  event.stopImmediatePropagation();
}, true);
