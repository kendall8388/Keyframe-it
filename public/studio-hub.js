import { LIBRARIES, listStudioProjects, readStore, projectHref, addAssets, removeAsset, downloadBlob } from './studio-data.js';
import { createStudioBackup, restoreStudioBackup } from './studio-backup.js';
const $ = id => document.getElementById(id), names = { keyframe: 'Keyframe.it', puppeteer: 'Sprite Puppeteer', meshforge: 'MeshForge', pixelforge: 'PixelForge', studio: 'Your studio' };
let projects = [], assets = [], filter = 'all', urls = [], busy = false;
const status = message => $('studio-status').textContent = message;
const el = (tag, text, className) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; };
const action = (label, fn) => { const b = el('button', label, 'button'); b.type = 'button'; b.onclick = async () => { b.disabled = true; try { await fn(b); } catch (e) { status(e.message || 'Something went wrong. Try again.'); } finally { b.disabled = false; } }; return b; };
const objectUrl = blob => { const url = URL.createObjectURL(blob); urls.push(url); return url; };
function safeImage(value) { return typeof value === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value) ? value : value instanceof Blob && /^image\/(png|jpe?g|webp|gif)$/.test(value.type) ? objectUrl(value) : ''; }
function art(thumb, symbol) { const box = el('div', null, 'hub-art'), src = safeImage(thumb); if (src) { const image = document.createElement('img'); image.src = src; image.alt = ''; image.loading = 'lazy'; box.append(image); } else box.append(el('span', symbol, 'hub-symbol')); return box; }
function when(value) { const date = new Date(value); return value && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date) : 'Saved in this browser'; }
function renderProjects() {
  const box = $('studio-projects'), search = $('studio-search').value.trim().toLowerCase(); box.replaceChildren();
  const shown = projects.filter(p => (filter === 'all' || p.tool === filter) && String(p.name).toLowerCase().includes(search)); $('studio-empty').hidden = shown.length > 0;
  for (const p of shown) {
    const card = el('article', null, 'card hub-project'); card.dataset.tool = p.tool; card.append(art(p.thumb, { keyframe: '◈', puppeteer: '✦', meshforge: '◆', pixelforge: '▦' }[p.tool]));
    const copy = el('div', null, 'card-copy'); copy.append(el('span', names[p.tool], 'eyebrow'), el('h3', p.name), el('small', `${p.detail || 'Project'} · ${when(p.updated)}`));
    if (p.parent) { const parent = projects.find(x => x.tool === p.tool && x.id === p.parent); if (parent) copy.append(el('p', `A version of ${parent.name}`, 'fine')); }
    const actions = el('div', null, 'actions'), open = el('a', 'Continue editing →', 'button'); open.href = projectHref(p.tool, p.id); open.target = '_blank'; open.rel = 'noopener'; actions.append(open, action(p.tool === 'meshforge' ? 'Pin model to shelf' : 'Pin source image', async () => { await pinSource(p); await refreshAssets(); status('Original artwork added to your shelf.'); }));
    copy.append(actions); card.append(copy); box.append(card);
  }
}
function dataFile(dataUrl, name) {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl || ''); if (!match) throw new Error('This source image cannot be pinned. Export it from the tool instead.');
  const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0)); return new File([bytes], name, { type: match[1] });
}
async function pinSource(p) {
  const store = p.tool === 'meshforge' ? 'jobs' : 'projects', record = (await readStore(p.tool, store)).find(row => row.key === p.id)?.value;
  if (!record) throw new Error('This project is no longer in the library. Refresh your Studio.');
  let file;
  if (p.tool === 'keyframe') { const image = record.doc?.images?.find(im => im.src); if (!image) throw new Error('This project has no source image.'); file = dataFile(image.src, image.name || p.name + '.png'); }
  if (p.tool === 'puppeteer') { const image = record.images?.[0] || Object.values(record.views || {})[0]?.images?.[0]; if (!image) throw new Error('This character has no stored image.'); file = dataFile(image, (record.paths?.[0]?.split('/').pop()) || p.name + '.png'); }
  if (p.tool === 'meshforge') { const blob = (await readStore('meshforge', 'files')).find(row => row.key === `${p.id}/${record.files?.glb}`)?.value; if (!(blob instanceof Blob)) throw new Error('The model file is unavailable. Open MeshForge to check it.'); file = new File([blob], p.name.replace(/\.glb$/i, '') + '.glb', { type: 'model/gltf-binary' }); }
  if (p.tool === 'pixelforge') { const frame = record.doc?.frames?.[0]; if (!frame) throw new Error('This project has no source frame.'); const c = document.createElement('canvas'); c.width = frame.w; c.height = frame.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.w, frame.h), 0, 0); const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png')); if (!blob) throw new Error('Could not prepare the source image.'); file = new File([blob], p.name + '-source-frame.png', { type: 'image/png' }); }
  const added = await addAssets([file]);
  // The source relationship is display metadata; the native project always keeps its own artwork.
  const { writeRows } = await import('./studio-data.js'); await writeRows('studio', { assets: added.map(value => ({ value: { ...value, sourceTool: p.tool, sourceId: p.id, sourceName: p.name } })) });
}
async function refreshAssets() {
  assets = (await readStore('studio', 'assets')).map(row => row.value).sort((a, b) => b.createdAt - a.createdAt); const box = $('studio-assets'); box.replaceChildren(); $('studio-assets-empty').hidden = assets.length > 0;
  for (const asset of assets) {
    const card = el('article', null, 'card hub-project'), copy = el('div', null, 'card-copy'); card.append(art(asset.blob, /glb|gltf/.test(asset.name) ? '◆' : '▧')); copy.append(el('span', asset.sourceTool ? `From ${names[asset.sourceTool]}` : 'Your asset shelf', 'eyebrow'), el('h3', asset.name), el('small', `${Math.ceil(asset.size / 1024).toLocaleString()} KB · ${when(asset.createdAt)}`));
    if (asset.sourceName) copy.append(el('p', `Source: ${asset.sourceName}`, 'fine'));
    const actions = el('div', null, 'actions');
    if (/^image\/(png|jpe?g|gif|webp)$/.test(asset.type)) actions.append(action('Use in PixelForge →', async () => { if (!window.KeyframeTransfers) await import('./studio-transfers.js'); const transfer = await window.KeyframeTransfers.put({ kind: 'pixelforge', from: 'studio', name: asset.name, files: [{ path: asset.name, type: asset.type, data: asset.blob }], createdAt: Date.now() }); location.assign(transfer.targetHref); }));
    actions.append(action('Download original', () => downloadBlob(asset.blob, asset.name)), action('Remove from shelf', async b => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Remove from shelf?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Remove from shelf'; }, 5000); return; } await removeAsset(asset.id); await refreshAssets(); status('Removed from the shelf. Source projects are unchanged.'); }));
    copy.append(actions); card.append(copy); box.append(card);
  }
}
async function refreshTransfers() {
  if (!window.KeyframeTransfers) await import('./studio-transfers.js');
  const rows = await window.KeyframeTransfers.list(), box = $('studio-transfers'); box.replaceChildren();
  if (!rows.length) { box.append(el('p', 'No transfers yet. Send work to another tool and follow its progress here.', 'fine')); return; }
  for (const row of rows) {
    const item = el('article', null, 'hub-transfer'), copy = el('div'), labels = { pending: 'Ready to open', importing: 'Importing…', imported: 'Imported and saved', failed: 'Needs another try' };
    copy.append(el('b', row.name), el('p', `${names[row.from] || row.from} → ${row.kind === 'spine' ? 'Keyframe.it' : row.kind === 'pixelforge' ? 'PixelForge' : 'Sprite Puppeteer'} · ${labels[row.status] || row.status}`));
    if (row.error) copy.append(el('p', row.error));
    const actions = el('div', null, 'actions');
    if (['pending', 'failed'].includes(row.status)) actions.append(action(row.status === 'failed' ? 'Retry import →' : 'Open transfer →', async () => location.assign(await window.KeyframeTransfers.retry(row.id))));
    if (row.status === 'imported' && row.receipt?.projectId) { const tool = row.kind === 'pixelforge' ? 'pixelforge' : row.kind === 'spine' ? 'keyframe' : 'puppeteer', link = el('a', 'Open saved project →', 'button'); link.href = projectHref(tool, row.receipt.projectId); actions.append(link); }
    if (row.canRemove) actions.append(action(row.status === 'imported' ? 'Clear receipt' : 'Discard transfer', async b => { if (row.status !== 'imported' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Discard its waiting files?'; return; } await window.KeyframeTransfers.remove(row.id); await refreshTransfers(); }));
    item.append(copy, actions); box.append(item);
  }
}
async function storage() {
  try { const estimate = await navigator.storage?.estimate?.(), kept = await navigator.storage?.persisted?.(); $('studio-storage').textContent = estimate?.usage != null ? `${(estimate.usage / 1048576).toFixed(1)} MB used in this browser${kept ? ' · persistent storage enabled' : ''}.` : 'Your browser does not expose a storage estimate.'; $('studio-persist').hidden = !!kept || !navigator.storage?.persist; } catch { $('studio-storage').textContent = 'Storage information is unavailable in this browser.'; }
}
async function refresh() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const result = await listStudioProjects(); projects = result.projects;
  try { const files = await readStore('meshforge', 'files'); for (const p of projects.filter(p => p.thumbnailFile)) p.thumb = files.find(row => row.key === `${p.id}/${p.thumbnailFile}`)?.value; } catch { }
  renderProjects(); await refreshAssets(); await refreshTransfers(); await storage(); status(result.warnings.length ? result.warnings.join(' ') : `${projects.length} saved project${projects.length === 1 ? '' : 's'} · ${assets.length} shelf file${assets.length === 1 ? '' : 's'} · only in this browser.`);
}
$('studio-filters').onclick = e => { const b = e.target.closest('[data-tool]'); if (!b) return; filter = b.dataset.tool; for (const button of $('studio-filters').children) button.setAttribute('aria-pressed', String(button === b)); renderProjects(); };
$('studio-search').oninput = renderProjects; $('studio-refresh').onclick = () => refresh().catch(e => status(e.message));
$('studio-add-assets').onclick = () => $('studio-assets-file').click(); $('studio-assets-file').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (!files.length) return; try { status('Keeping your files on the local shelf…'); await addAssets(files); await refreshAssets(); await storage(); status(`${files.length} files added. They have not been uploaded.`); } catch (error) { status(error.message); } };
$('studio-backup').onclick = async () => { if (busy) return; busy = true; $('studio-backup').disabled = true; try { downloadBlob(await createStudioBackup(status), `keyframe-studio-${new Date().toISOString().slice(0, 10)}.zip`); status('Studio backup download started. Keep it somewhere safe.'); } catch (e) { status(e.message); } finally { busy = false; $('studio-backup').disabled = false; } };
$('studio-restore').onclick = () => $('studio-restore-file').click(); $('studio-restore-file').onchange = async e => { const file = e.target.files[0]; e.target.value = ''; if (!file || busy) return; busy = true; $('studio-restore').disabled = true; try { const restored = await restoreStudioBackup(file, status); await refresh(); status(`Restored ${restored.length} libraries as new copies. Existing projects were kept.`); } catch (error) { await refresh().catch(() => {}); status(error.message); } finally { busy = false; $('studio-restore').disabled = false; } };
$('studio-persist').onclick = async () => { try { const kept = await navigator.storage.persist(); await storage(); status(kept ? 'The browser will try to keep this Studio’s saved data. Keep downloaded backups too.' : 'The browser has not granted persistent storage. Your downloaded backups still work.'); } catch (e) { status(e.message); } };
window.addEventListener('focus', () => { if (!busy) refresh().catch(e => status(e.message)); });
refresh().catch(error => status('Could not open local storage: ' + error.message));
