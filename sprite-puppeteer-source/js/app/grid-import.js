'use strict';
/* PNG-only grid importer: preview and validate locally before replacing a character. */
const GRID_IMPORT = { file: null, image: null, url: null, rows: [] };
$('bGridImport').onclick = () => $('fGridSheet').click();
$('fGridSheet').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    if (GRID_IMPORT.url) URL.revokeObjectURL(GRID_IMPORT.url);
    GRID_IMPORT.url = URL.createObjectURL(file); const image = await loadImage(GRID_IMPORT.url);
    if (image.width > 8192 || image.height > 8192) throw new Error('Please use a sheet no larger than 8192 pixels per side.');
    Object.assign(GRID_IMPORT, { file, image });
    $('gridCols').value = 4; $('gridRows').value = 1; $('gridMargin').value = $('gridGap').value = 0; $('gridFps').value = 12;
    gridDefaults(); drawGridPreview(); $('dlgGridImport').showModal();
  } catch (error) { toast(error.message); }
};
function gridDimensions() {
  const image = GRID_IMPORT.image, cols = +$('gridCols').value, rows = +$('gridRows').value, margin = +$('gridMargin').value, gap = +$('gridGap').value, fps = +$('gridFps').value;
  if (![cols, rows, margin, gap].every(Number.isInteger) || cols < 1 || rows < 1 || cols * rows > 4096 || margin < 0 || gap < 0 || !Number.isFinite(fps) || fps < 1 || fps > 120) throw new Error('Use positive rows and columns (up to 4096 cells), non-negative margin/spacing, and 1–120 fps.');
  const w = (image.width - margin * 2 - gap * (cols - 1)) / cols, h = (image.height - margin * 2 - gap * (rows - 1)) / rows;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error('The grid must divide the image into whole pixels. Adjust rows, columns, margin or spacing.');
  return { cols, rows, margin, gap, w, h, fps };
}
function addGridRow(values = {}) {
  const row = document.createElement('div'); row.className = 'grid-clip-row';
  row.innerHTML = '<input aria-label="Animation name" maxlength="40" placeholder="walk"><input aria-label="First cell" type="number" min="1"><input aria-label="Last cell" type="number" min="1"><select aria-label="Direction"><option>E</option><option>W</option><option>S</option><option>N</option><option>SE</option><option>SW</option><option>NE</option><option>NW</option></select><label class="check"><input type="checkbox" aria-label="Loop clip">Loop</label><button type="button" class="tbtn" aria-label="Remove clip">×</button>';
  const inputs = row.querySelectorAll('input,select'); inputs[0].value = values.name || 'walk'; inputs[1].value = values.from || 1; inputs[2].value = values.to || Math.max(1, +$('gridCols').value); inputs[3].value = values.dir || 'E'; inputs[4].checked = values.loop ?? true;
  row.querySelector('button').onclick = () => { row.remove(); drawGridPreview(); };
  row.oninput = drawGridPreview; $('gridClips').append(row);
}
function gridDefaults() {
  $('gridClips').replaceChildren(); const cols = +$('gridCols').value, rows = +$('gridRows').value;
  if (Number.isInteger(rows) && rows > 0 && rows <= 128 && cols > 0) for (let i = 0; i < rows; i++) addGridRow({ name: ['idle', 'walk', 'attack', 'hurt'][i] || `move_${i + 1}`, from: i * cols + 1, to: (i + 1) * cols, loop: i < 2 });
}
function drawGridPreview() {
  if (!GRID_IMPORT.image) return;
  const c = $('gridPreview'), image = GRID_IMPORT.image, sc = Math.min(760 / image.width, 420 / image.height); c.width = Math.max(1, Math.round(image.width * sc)); c.height = Math.max(1, Math.round(image.height * sc));
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(image, 0, 0, c.width, c.height);
  try {
    const d = gridDimensions(); x.strokeStyle = '#f09a2a'; x.lineWidth = 1;
    for (let r = 0; r < d.rows; r++) for (let col = 0; col < d.cols; col++) { const px = (d.margin + col * (d.w + d.gap)) * sc, py = (d.margin + r * (d.h + d.gap)) * sc; x.strokeRect(px + .5, py + .5, d.w * sc - 1, d.h * sc - 1); if (d.w * sc > 28 && d.h * sc > 20) { x.fillStyle = '#111b'; x.fillRect(px + 2, py + 2, 28, 15); x.fillStyle = '#fff'; x.font = '11px sans-serif'; x.fillText(String(r * d.cols + col + 1), px + 5, py + 13); } }
    $('gridNote').textContent = `${image.width}×${image.height} image · ${d.w}×${d.h} cells · cells run left to right, then down. Reuse an animation name for different directions.`; $('bGridCreate').disabled = false;
  } catch (error) { $('gridNote').textContent = error.message; $('bGridCreate').disabled = true; }
}
for (const id of ['gridCols', 'gridRows', 'gridMargin', 'gridGap', 'gridFps']) $(id).oninput = drawGridPreview;
$('bGridRows').onclick = () => { gridDefaults(); drawGridPreview(); };
$('bGridAdd').onclick = () => addGridRow();
$('bGridClose').onclick = () => $('dlgGridImport').close();
$('bGridCreate').onclick = async () => {
  const button = $('bGridCreate'); button.disabled = true;
  try {
    const file = GRID_IMPORT.file, d = gridDimensions(), anims = Object.create(null), dirs = new Set();
    const rows = [...$('gridClips').children]; if (!rows.length) throw new Error('Add at least one animation.');
    for (const row of rows) {
      const [name, from, to, dir, loop] = row.querySelectorAll('input,select'), id = slugAnim(name.value), a = +from.value - 1, b = +to.value - 1;
      if (!name.value.trim() || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a || b >= d.cols * d.rows) throw new Error('Give each animation a name and a valid first/last cell.');
      const anim = anims[id] ||= { id, frames: b - a + 1, fps: d.fps, loop: loop.checked, notes: '', looks: { pixel: { image: 'sheet.png', cell: [d.w, d.h], pivot: [d.w / 2, d.h], dirs: {}, durations: {} } } }, L = anim.looks.pixel;
      if (L.dirs[dir.value]) throw new Error(`“${id}” already has a ${dir.value} direction. Choose another name or direction.`);
      if (anim.frames !== b - a + 1 || anim.loop !== loop.checked) throw new Error('Directions of the same animation must have the same cell count and loop setting.');
      L.dirs[dir.value] = Array.from({ length: b - a + 1 }, (_, i) => { const k = a + i; return [d.margin + k % d.cols * (d.w + d.gap), d.margin + Math.floor(k / d.cols) * (d.h + d.gap), d.w, d.h, 0, 0]; });
      L.durations[dir.value] = Array(b - a + 1).fill(1000 / d.fps); dirs.add(dir.value);
    }
    $('dlgGridImport').close();
    if (!(await beforeProjectReplace())) return;
    const files = new Map([['sheet.png', file]]), name = file.name.replace(/\.[^.]+$/, '');
    await flipStart({ name, fps: d.fps, styles: ['pixel'], files, sets: { side: { id: 'side', label: 'Imported sheet', elev: null, dirs: [...dirs], anims } } });
    projectReset(true); SET.which = 'one'; syncExportChoices(); showITab('clips'); puppeteerEvent('import_complete', { kind: 'sheet' }); toast('Sheet imported. Check Clips to adjust timing or trim a move.');
  } catch (error) { $('gridNote').textContent = error.message; if (!$('dlgGridImport').open) toast(error.message); }
  finally { button.disabled = false; }
};
