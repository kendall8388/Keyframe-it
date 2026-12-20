'use strict';
/* PNG-only grid importer: preview and validate locally before replacing a character. */
// Rank regular grids by clean gutters, occupied cells and familiar pixel-art dimensions.
// Empty edge cells are reported, never silently deleted.
function gridCandidates(xs, ys) {
  function axis(hist, margin, gap) {
    const n = hist.length, sum = [0], out = [];
    for (const v of hist) sum.push(sum.at(-1) + v);
    if (!sum[n] || sum[margin] || sum[n] !== sum[n - margin]) return out;
    for (let count = 1; count <= Math.min(128, n); count++) {
      const size = (n - margin * 2 + gap) / count - gap;
      if (size < 4 || !Number.isInteger(size)) continue;
      let score = 0, used = 0;
      for (let i = 0; i < count; i++) {
        const a = margin + i * (size + gap), b = a + size;
        if (i && sum[a] !== sum[a - gap]) { score = -Infinity; break; }
        if (sum[b] === sum[a]) continue;
        used++;
        score += (!hist[a] && !hist[b - 1]) ? 1 : -.8;
      }
      if (used && Number.isFinite(score)) out.push({ count, size, score: score / count + Math.log2(used) * .28 + (size % 8 === 0 ? .22 : 0) });
    }
    return out.sort((a,b) => b.score - a.score).slice(0, 6);
  }
  const choices = [];
  for (let margin = 0; margin <= 8; margin++) for (let gap = 0; gap <= 8; gap++) {
    const xx = axis(xs, margin, gap), yy = axis(ys, margin, gap);
    for (const x of xx) for (const y of yy) if (x.count * y.count <= 4096) {
      const score = x.score + y.score + (x.size === y.size ? .2 : 0) - (margin + gap) * .018 - (margin === gap ? 0 : .08);
      choices.push({ score, cols: x.count, rows: y.count, w: x.size, h: y.size, margin, gap });
    }
  }
  return choices.sort((a,b) => b.score - a.score).slice(0, 8);
}
function suggestGrid(image) {
  const { width: w, height: h } = image, canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const xs = new Uint8Array(w), ys = new Uint8Array(h);
  for (let y = 0; y < h; y += 128) {
    const data = ctx.getImageData(0, y, w, Math.min(128, h - y)).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 24) { const p = i >> 2; xs[p % w] = ys[y + Math.floor(p / w)] = 1; }
  }
  GRID_IMPORT.ctx = ctx; GRID_IMPORT.signature = '';
  const choices = gridCandidates(xs, ys), menu = $('gridGuess');
  if (!choices.length) choices.push({ cols: 1, rows: 1, w, h, margin: 0, gap: 0 });
  menu.replaceChildren(new Option('Manual grid', ''), ...choices.map((d,i) => new Option(
    d.cols + ' × ' + d.rows + ' · ' + d.w + ' × ' + d.h + ' px · margin ' + d.margin + ' · gap ' + d.gap, i)));
  menu.onchange = () => {
    if (!menu.value) return;
    const d = choices[+menu.value];
    for (const k of ['Cols','Rows','Margin','Gap']) $('grid' + k).value = d[k.toLowerCase()];
    gridDefaults(); drawGridPreview();
  };
  menu.value = '0'; menu.onchange();
}
function previewRows(d) {
  const sig = [d.cols,d.rows,d.margin,d.gap].join();
  const cell = k => [d.margin + k % d.cols * (d.w + d.gap), d.margin + Math.floor(k / d.cols) * (d.h + d.gap)];
  if (sig !== GRID_IMPORT.signature) {
    const empty = [];
    for (let i = 0; i < d.cols * d.rows; i++) {
      const data = GRID_IMPORT.ctx.getImageData(...cell(i), d.w, d.h).data;
      let a = 3; while (a < data.length && data[a] <= 24) a += 4;
      if (a >= data.length) empty.push(i+1);
    }
    GRID_IMPORT.empty = empty;
    GRID_IMPORT.signature = sig;
  }
  const empty = GRID_IMPORT.empty;
  $('gridBlanks').textContent = empty.length ? 'Blank cells · ' + empty.slice(0,12).join(', ') + (empty.length > 12 ? '…' : '') : 'No blank cells detected';
  const rows = [...$('gridClips').children], menu = $('gridWatchClip'), old = menu.value;
  menu.replaceChildren(...rows.map((row,i) => new Option((i+1) + ' · ' + row.firstChild.value, i)));
  if (+old < rows.length) menu.value = String(+old);
  const canvas = $('gridWatch'), x = canvas.getContext('2d'), scale = 108 / Math.max(d.w,d.h);
  x.imageSmoothingEnabled = false;
  let k = 0;
  const draw = () => {
    x.clearRect(0,0,112,112);
    const fields = rows[+menu.value]?.querySelectorAll('input');
    if (!fields) return;
    const a = +fields[1].value - 1, b = +fields[2].value - 1;
    if (a < 0 || b < a || b >= d.cols * d.rows) return;
    x.drawImage(GRID_IMPORT.image, ...cell(a + k++ % (b-a+1)), d.w,d.h,56-d.w*scale/2,56-d.h*scale/2,d.w*scale,d.h*scale);
  };
  const start = () => {
    clearInterval(GRID_IMPORT.timer); k = 0; draw();
    $('gridPause').textContent = GRID_IMPORT.paused ? 'Play' : 'Pause';
    if (!GRID_IMPORT.paused) GRID_IMPORT.timer = setInterval(draw, 1000 / d.fps);
  };
  menu.onchange = start;
  $('gridPause').onclick = () => { GRID_IMPORT.paused = !GRID_IMPORT.paused; start(); };
  start();
}
$('dlgGridImport').addEventListener('close', () => {
  clearInterval(GRID_IMPORT.timer);
  GRID_IMPORT.ctx = GRID_IMPORT.image = GRID_IMPORT.file = null;
  URL.revokeObjectURL(GRID_IMPORT.url); GRID_IMPORT.url = null;
  $('gridPause').onclick = $('gridWatchClip').onchange = $('gridGuess').onchange = null;
});
const GRID_IMPORT = { file: null, image: null, url: null, rows: [] };
$('bGridImport').onclick = () => $('fGridSheet').click();
$('fGridSheet').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    if (GRID_IMPORT.url) URL.revokeObjectURL(GRID_IMPORT.url);
    GRID_IMPORT.url = URL.createObjectURL(file); const image = await loadImage(GRID_IMPORT.url);
    if (image.width > 8192 || image.height > 8192) throw new Error('Please use a sheet no larger than 8192 pixels per side.');
    Object.assign(GRID_IMPORT, { file, image });
    $('gridFps').value = 12;
    suggestGrid(image);
    $('dlgGridImport').showModal();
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
    $('gridNote').textContent = `${image.width}×${image.height} image · ${d.w}×${d.h} cells · cells run left to right, then down. Reuse an animation name for different directions.`; $('bGridCreate').disabled = false; previewRows(d);
  } catch (error) { clearInterval(GRID_IMPORT.timer); $('gridBlanks').textContent = ''; $('gridWatch').width = 112;
    $('gridNote').textContent = error.message; $('bGridCreate').disabled = true; }
}
for (const id of ['gridCols', 'gridRows', 'gridMargin', 'gridGap', 'gridFps']) $(id).oninput = () => { if (id !== 'gridFps') $('gridGuess').value = ''; drawGridPreview(); };
$('bGridRows').onclick = () => { gridDefaults(); drawGridPreview(); };
$('bGridAdd').onclick = () => { addGridRow(); drawGridPreview(); };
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
    const first = anims.idle || Object.values(anims)[0];
    const look = first.looks.pixel, firstRow = look.dirs.E || look.dirs.W || Object.values(look.dirs)[0];
    const [x,y] = firstRow[0];
    if (GRID_IMPORT.empty.includes(1+(x-d.margin)/(d.w+d.gap)+d.cols*(y-d.margin)/(d.h+d.gap))) throw Error('The starting frame is blank. Choose a visible first cell for the idle clip.');
    $('dlgGridImport').close();
    if (!(await beforeProjectReplace())) return;
    const files = new Map([['sheet.png', file]]), name = file.name.replace(/\.[^.]+$/, '');
    await flipStart({ name, fps: d.fps, styles: ['pixel'], files, sets: { side: { id: 'side', label: 'Imported sheet', elev: null, dirs: [...dirs], anims } } });
    projectReset(true); SET.which = 'one'; syncExportChoices(); showITab('clips'); puppeteerEvent('import_complete', { kind: 'sheet' }); toast('Sheet imported. Check Clips to adjust timing or trim a move.');
  } catch (error) { $('gridNote').textContent = error.message; if (!$('dlgGridImport').open) toast(error.message); }
  finally { button.disabled = false; }
};
