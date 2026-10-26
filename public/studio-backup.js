import { LIBRARIES, readStore, writeRows, idFor } from './studio-data.js';
const encoder = new TextEncoder(), decoder = new TextDecoder();
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
async function crc(blob) {
  let value = 0xffffffff; const reader = blob.stream().getReader();
  for (;;) { const { value: bytes, done } = await reader.read(); if (done) break; for (const byte of bytes) value = CRC[(value ^ byte) & 255] ^ (value >>> 8); }
  return (value ^ 0xffffffff) >>> 0;
}
function header(length, signature) { const bytes = new Uint8Array(length); new DataView(bytes.buffer).setUint32(0, signature, true); return [bytes, new DataView(bytes.buffer)]; }
export async function storedZip(entries) {
  const parts = [], central = []; let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name), blob = entry.blob, sum = await crc(blob), [local, h] = header(30, 0x04034b50), [directory, d] = header(46, 0x02014b50);
    h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint32(14, sum, true); h.setUint32(18, blob.size, true); h.setUint32(22, blob.size, true); h.setUint16(26, name.length, true);
    d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint32(16, sum, true); d.setUint32(20, blob.size, true); d.setUint32(24, blob.size, true); d.setUint16(28, name.length, true); d.setUint32(42, offset, true);
    parts.push(local, name, blob); central.push(directory, name); offset += 30 + name.length + blob.size;
    if (offset > 2e9 || entries.length > 60000) throw new Error('This backup is too large for one archive. Download individual projects from their tools.');
  }
  const size = central.reduce((sum, part) => sum + part.length, 0), [end, e] = header(22, 0x06054b50);
  e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
export async function readStoredZip(blob) {
  if (blob.size > 2e9) throw new Error('This archive is too large.');
  if (blob.size < 22) throw new Error('The archive is incomplete.');
  const end = new DataView(await blob.slice(blob.size - 22).arrayBuffer());
  if (end.getUint32(0, true) !== 0x06054b50 || end.getUint16(4, true) !== 0 || end.getUint16(6, true) !== 0 || end.getUint16(20, true) !== 0) throw new Error('Choose an unmodified Studio backup ZIP.');
  const count = end.getUint16(10, true), directorySize = end.getUint32(12, true), directoryStart = end.getUint32(16, true);
  if (count > 60000 || end.getUint16(8, true) !== count || directoryStart + directorySize !== blob.size - 22) throw new Error('The archive directory is incomplete.');
  const files = new Map(), records = new Map(); let offset = 0;
  while (offset < directoryStart) {
    const bytes = await blob.slice(offset, offset + 30).arrayBuffer();
    if (bytes.byteLength !== 30) throw new Error('The archive is incomplete.');
    const h = new DataView(bytes), signature = h.getUint32(0, true);
    if (signature !== 0x04034b50 || h.getUint16(8, true) !== 0 || h.getUint16(6, true) & 9) throw new Error('Choose an unmodified Studio backup ZIP.');
    const size = h.getUint32(18, true), n = h.getUint16(26, true), extra = h.getUint16(28, true), start = offset + 30 + n + extra;
    if (size !== h.getUint32(22, true) || start + size > directoryStart || files.size >= 60000) throw new Error('The archive is incomplete.');
    const name = decoder.decode(await blob.slice(offset + 30, offset + 30 + n).arrayBuffer());
    if (!/^(manifest\.json|records\/\d+\.json|files\/\d+\.bin)$/.test(name) || files.has(name)) throw new Error('This is not a valid Studio backup.');
    const data = blob.slice(start, start + size); if (await crc(data) !== h.getUint32(14, true)) throw new Error('The backup is damaged. Please choose another copy.');
    records.set(name, { offset, size, sum: h.getUint32(14, true), flags: h.getUint16(6, true) });
    files.set(name, data); offset = start + size;
  }
  if (offset !== directoryStart || files.size !== count) throw new Error('The archive directory does not match its files.');
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const bytes = await blob.slice(offset, offset + 46).arrayBuffer();
    if (bytes.byteLength !== 46) throw new Error('The archive directory is incomplete.');
    const h = new DataView(bytes);
    if (h.getUint32(0, true) !== 0x02014b50 || h.getUint16(10, true) !== 0 || h.getUint16(34, true) !== 0) throw new Error('Invalid archive directory.');
    const n = h.getUint16(28, true), extra = h.getUint16(30, true), comment = h.getUint16(32, true);
    const next = offset + 46 + n + extra + comment;
    if (next > directoryStart + directorySize) throw new Error('The archive directory is incomplete.');
    const name = decoder.decode(await blob.slice(offset + 46, offset + 46 + n).arrayBuffer()), record = records.get(name);
    if (!record || seen.has(name) || record.offset !== h.getUint32(42, true) || record.size !== h.getUint32(20, true) || record.size !== h.getUint32(24, true) || record.sum !== h.getUint32(16, true) || record.flags !== h.getUint16(8, true)) throw new Error('The archive directory does not match its files.');
    seen.add(name); offset = next;
  }
  if (offset !== directoryStart + directorySize) throw new Error('The archive directory is damaged.');
  if (!files.has('manifest.json')) throw new Error('The archive has no Studio manifest.');
  return files;
}
async function encode(value, entries) {
  if (value === undefined) return { t: 'undefined' };
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const file = `files/${entries.length}.bin`, blob = value instanceof Blob ? value : new Blob([value instanceof ArrayBuffer ? value : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)]);
    entries.push({ name: file, blob });
    return { t: value instanceof Blob ? 'blob' : value instanceof ArrayBuffer ? 'buffer' : value.constructor.name, file, mime: blob.type };
  }
  if (value instanceof Date) return { t: 'date', v: value.toISOString() };
  const map = value instanceof Map, set = value instanceof Set, array = Array.isArray(value);
  const values = map ? [...value].map(([key, val]) => [key, val]) : set ? [...value] : array ? value : Object.entries(value);
  const out = []; for (const item of values) out.push(await encode(item, entries));
  return { t: map ? 'map' : set ? 'set' : array ? 'array' : 'object', v: out };
}
async function decode(node, files, depth = 0, budget = { nodes: 0 }) {
  if (++budget.nodes > 2000000 || depth > 100) throw new Error('A project is too complex to restore safely.');
  if (node === null || typeof node !== 'object') return node;
  const types = { Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, DataView };
  if (node.file) {
    const file = files.get(node.file); if (!file) throw new Error('The backup is missing an asset.');
    if (node.t === 'blob') return file.slice(0, file.size, String(node.mime || ''));
    const buffer = await file.arrayBuffer(); if (node.t === 'buffer') return buffer;
    const Type = Object.hasOwn(types, node.t) ? types[node.t] : null; if (!Type) throw new Error('Unsupported binary data in the backup.'); return new Type(buffer);
  }
  if (node.t === 'undefined') return undefined;
  if (node.t === 'date') return new Date(node.v);
  if (!Array.isArray(node.v)) throw new Error('Invalid project data.');
  const values = []; for (const item of node.v) values.push(await decode(item, files, depth + 1, budget));
  if (node.t === 'array') return values;
  if (node.t === 'map') return new Map(values);
  if (node.t === 'set') return new Set(values);
  if (node.t === 'object') return Object.fromEntries(values);
  throw new Error('Unsupported project data.');
}
export async function createStudioBackup(progress = () => {}) {
  const entries = [], manifest = { app: 'Keyframe.it Studio', version: 1, createdAt: Date.now(), records: [] };
  for (const [tool, lib] of Object.entries(LIBRARIES)) for (const store of lib.stores) {
    progress(`Reading ${lib.name}…`); const rows = await readStore(tool, store);
    for (const row of rows) {
      const encoded = await encode(row.value, entries), name = `records/${manifest.records.length}.json`;
      entries.push({ name, blob: new Blob([JSON.stringify(encoded)], { type: 'application/json' }) });
      manifest.records.push({ tool, store, key: row.key, entry: name });
    }
  }
  if (!manifest.records.length) throw new Error('There are no saved projects or assets to back up yet.');
  entries.push({ name: 'manifest.json', blob: new Blob([JSON.stringify(manifest)], { type: 'application/json' }) });
  progress('Packing your saved projects and assets…'); return storedZip(entries);
}
export async function restoreStudioBackup(blob, progress = () => {}) {
  const files = await readStoredZip(blob), manifestFile = files.get('manifest.json');
  if (manifestFile.size > 8e6) throw new Error('Invalid backup manifest.');
  const manifest = JSON.parse(await manifestFile.text());
  if (manifest.app !== 'Keyframe.it Studio' || manifest.version !== 1 || !Array.isArray(manifest.records) || manifest.records.length > 40000) throw new Error('Choose a Keyframe.it Studio backup.');
  const grouped = {}, maps = {};
  for (const record of manifest.records) {
    if (!LIBRARIES[record.tool]?.stores.includes(record.store) || typeof record.key !== 'string') throw new Error('The backup contains an unknown library.');
    const file = files.get(record.entry); if (!file || file.size > 64e6) throw new Error('A project is missing or too large.');
    progress(`Checking ${LIBRARIES[record.tool].name}…`);
    const value = await decode(JSON.parse(await file.text()), files), stores = grouped[record.tool] ||= {}, rows = stores[record.store] ||= [];
    rows.push({ key: record.key, value });
  }
  // Every restored project receives a new identity; existing projects are never overwritten.
  for (const [tool, stores] of Object.entries(grouped)) {
    const map = maps[tool] = new Map(), primary = tool === 'meshforge' ? 'jobs' : tool === 'studio' ? 'assets' : 'projects';
    for (const row of stores[primary] || []) { if (!row.value || row.value.id !== row.key) throw new Error('Invalid project identity.'); map.set(row.key, idFor(tool)); }
    for (const [store, rows] of Object.entries(stores)) for (const row of rows) {
      if (store === primary || store === 'list') { const id = map.get(row.key); if (!id) throw new Error('Missing project record.'); row.key = row.value.id = id; if (row.value.name) { const extension = tool === 'studio' ? /\.[^./\\]+$/.exec(row.value.name)?.[0] : null; row.value.name = extension ? row.value.name.slice(0, -extension.length) + ' · restored' + extension : row.value.name + ' · restored'; } }
      else if (tool === 'meshforge' && store === 'files') { const slash = row.key.indexOf('/'), parent = map.get(row.key.slice(0, slash)); if (!parent) throw new Error('An asset is missing its model.'); row.key = parent + row.key.slice(slash); }
      else if (tool === 'meshforge' && store === 'clips') row.key = row.value.id = idFor('meshforge');
      else if (tool === 'meshforge' && store === 'concepts') { const extension = /\.(png|jpe?g|webp)$/i.exec(row.value.file || row.key)?.[1]?.toLowerCase() || 'png'; row.key = row.value.file = `concept-${parseInt(idFor('meshforge'), 16)}-0.${extension}`; }
      if (tool === 'meshforge' && store === 'jobs') { if (row.value.source_job) row.value.source_job = map.get(row.value.source_job) || null; if (['queued', 'generating'].includes(row.value.status)) { row.value.status = 'failed'; row.value.message = 'Restored from backup. The generation has not been submitted again.'; delete row.value.resume; } }
    }
  }
  const restored = [];
  for (const [tool, stores] of Object.entries(grouped)) {
    progress(`Restoring ${LIBRARIES[tool].name}…`);
    try { await writeRows(tool, stores); restored.push(tool); }
    catch (error) { throw new Error(`${restored.length ? `${restored.length} libraries restored as copies. ` : ''}${LIBRARIES[tool].name}: ${error.message}`); }
  }
  return restored;
}
