'use strict';
/* Outfits and recolours.
   Outfit  = a saved set of hidden layers ("no cape", "unarmed").
   Recolour = a palette swap: the sprite's colours are grouped, and each group can be moved to a new
              colour while keeping its light and dark shading. Both can be exported in one go. */

/* ---------- palette groups ---------- */
function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, s, l]; }
function hsl2rgb(h, s, l) { if (!s) { const v = Math.round(l * 255); return [v, v, v]; } const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; const f = t => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)]; }
const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const unhex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/* a recolour maps an original group colour (#hex) to a new one. Other views look up their own closest group,
   and skip it when nothing in their palette is close (their art may not use that colour at all). */
function recolorGroup(pal, src) {
  if (/^\d+$/.test(src)) return pal.centres[+src] ? +src : -1;   // early files stored the group number
  const [r, g, b] = unhex(src), i = pal.nearest((r << 16) | (g << 8) | b), c = pal.centres[i];
  return (r - c[0]) ** 2 * 2 + (g - c[1]) ** 2 * 4 + (b - c[2]) ** 2 * 3 < 5200 ? i : -1;
}
function spritePalette(S) {
  if (S._pal) return S._pal;
  const cnt = new Map();
  for (const L of S.layers) for (let i = 0; i < L.mask.length; i++) if (L.mask[i]) { const k = (L.rgba[i * 4] << 16) | (L.rgba[i * 4 + 1] << 8) | L.rgba[i * 4 + 2]; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const n = Math.min(12, Math.max(2, Math.round(Math.sqrt(cnt.size)))); const centres = medianCut(cnt, n).map(k => [k >> 16 & 255, k >> 8 & 255, k & 255]);
  const weight = new Array(centres.length).fill(0), near = new Map();
  const nearest = k => { let c = near.get(k); if (c !== undefined) return c; const r = k >> 16 & 255, g = k >> 8 & 255, b = k & 255; let bi = 0, bd = 1e9; centres.forEach((q, i) => { const d = (r - q[0]) ** 2 * 2 + (g - q[1]) ** 2 * 4 + (b - q[2]) ** 2 * 3; if (d < bd) { bd = d; bi = i; } }); near.set(k, bi); return bi; };
  for (const [k, c] of cnt) weight[nearest(k)] += c;
  const order = centres.map((c, i) => i).filter(i => weight[i] > 0).sort((a, b) => weight[b] - weight[a]);
  S._pal = { centres, weight, order, nearest };
  return S._pal;
}
/* colours for the quads with the current recolour applied (cached per mesh and recolour) */
function activeColors(mesh) {
  const R = APP.rig && APP.recolor >= 0 ? APP.rig.recolors[APP.recolor] : null; if (!R || !Object.keys(R.map).length) return mesh.qcol;
  const key = JSON.stringify(R.map); if (mesh._rc && mesh._rc.key === key) return mesh._rc.cols;
  const pal = spritePalette(APP.S), tgt = {};
  for (const [src, h] of Object.entries(R.map)) { const i = recolorGroup(pal, src); if (i < 0) continue; tgt[i] = { from: rgb2hsl(...pal.centres[i]), to: rgb2hsl(...unhex(h)) }; }
  const out = new Uint32Array(mesh.nQ), memo = new Map();
  for (let q = 0; q < mesh.nQ; q++) {
    const c = mesh.qcol[q]; let v = memo.get(c);
    if (v === undefined) {
      const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255, gi = pal.nearest((r << 16) | (g << 8) | b), T = tgt[gi];
      if (!T) v = c;
      else { const [h, s, l] = rgb2hsl(r, g, b); const ns = clamp(T.from[1] > 0.04 ? s * T.to[1] / T.from[1] : T.to[1], 0, 1), nl = clamp(l + (T.to[2] - T.from[2]), 0, 1); v = pack(...hsl2rgb(T.to[0], ns, nl)); }
      memo.set(c, v);
    }
    out[q] = v;
  }
  mesh._rc = { key, cols: out }; return out;
}

/* ---------- panel ---------- */
function syncOutfitUI() {
  if (!APP.rig) return; const rig = APP.rig, S = APP.S;
  const hidden = S.layers.filter(L => L.hidden).map(L => L.name).sort().join('|');
  const cur = rig.outfits.findIndex(o => o.hidden.slice().sort().join('|') === hidden);
  $('selOutfit').innerHTML = `<option value="-1">${hidden ? 'Custom (unsaved)' : 'Everything shown'}</option>` + rig.outfits.map((o, i) => `<option value="${i}">${esc(o.name)}</option>`).join('');
  $('selOutfit').value = String(cur); $('bOutfitDel').disabled = cur < 0;
  $('outfitNote').textContent = S.layers.length > 1 ? 'Show or hide layers with the dot buttons in the Sprite panel, then save the combination here.' : 'Outfits need a layered sprite: add weapon, armour or cape layers in the Sprite panel.';
  $('selRecolor').innerHTML = '<option value="-1">Original colours</option>' + rig.recolors.map((r, i) => `<option value="${i}">${esc(r.name)}</option>`).join('');
  $('selRecolor').value = String(APP.recolor); $('bRecolorDel').disabled = APP.recolor < 0;
  buildSwatches();
}
function buildSwatches() {
  const box = $('swatches'), R = APP.recolor >= 0 ? APP.rig.recolors[APP.recolor] : null; const pal = spritePalette(APP.S);
  box.innerHTML = pal.order.map(i => { const c = pal.centres[i], o = hex(...c), t = R && R.map[o] ? R.map[o] : o; return `<label class="sw" title="Colour group ${i + 1}"><span class="sw0" style="background:${o}"></span><input type="color" data-i="${i}" value="${t}" ${R ? '' : 'disabled'} aria-label="New colour for group ${i + 1}"></label>`; }).join('');
  $('recolorHint').textContent = R ? 'Each swatch is a group of similar colours. Pick a new colour and the whole group follows, keeping its shading.' : 'Add a recolour to start changing colours.';
}
/* show an outfit in every view: layers are matched by name */
function wearOutfit(hidden) { const hid = new Set(hidden); for (const S of spritesAll()) for (const L of S.layers) L.hidden = hid.has(L.name); }
const spritesAll = () => typeof allSprites === 'function' ? allSprites() : [APP.S];
$('selOutfit').addEventListener('change', e => { const i = +e.target.value; if (i < 0) return; pushHistory('outfit'); wearOutfit(APP.rig.outfits[i].hidden); renderLayers(); APP.cache.clear(); studio.dirty = true; syncOutfitUI(); });
$('bOutfitSave').onclick = () => {
  const name = $('inOutfit').value.trim() || `Outfit ${APP.rig.outfits.length + 1}`; pushHistory('save outfit');
  const hidden = APP.S.layers.filter(L => L.hidden).map(L => L.name); const i = APP.rig.outfits.findIndex(o => o.name === name);
  if (i >= 0) APP.rig.outfits[i].hidden = hidden; else APP.rig.outfits.push({ name, hidden }); $('inOutfit').value = ''; syncOutfitUI(); toast(`Saved outfit “${name}”.`);
};
$('bOutfitDel').onclick = () => { const i = +$('selOutfit').value; if (i < 0) return; pushHistory('delete outfit'); APP.rig.outfits.splice(i, 1); syncOutfitUI(); };
$('selRecolor').addEventListener('change', e => { APP.recolor = +e.target.value; APP.cache.clear(); studio.dirty = true; syncOutfitUI(); });
$('bRecolorNew').onclick = () => { pushHistory('new recolour'); APP.rig.recolors.push({ name: $('inRecolor').value.trim() || `Recolour ${APP.rig.recolors.length + 1}`, map: {} }); APP.recolor = APP.rig.recolors.length - 1; $('inRecolor').value = ''; syncOutfitUI(); toast('New recolour added. Change the swatches below.'); };
$('bRecolorDel').onclick = () => { if (APP.recolor < 0) return; pushHistory('delete recolour'); APP.rig.recolors.splice(APP.recolor, 1); APP.recolor = -1; APP.cache.clear(); studio.dirty = true; syncOutfitUI(); };
$('swatches').addEventListener('pointerdown', e => { if (e.target.matches('input[type=color]')) pushHistory('recolour'); });
$('swatches').addEventListener('input', e => { const inp = e.target.closest('input[type=color]'); if (!inp || APP.recolor < 0) return; const R = APP.rig.recolors[APP.recolor]; const pal = spritePalette(APP.S), o = hex(...pal.centres[+inp.dataset.i]); delete R.map[inp.dataset.i]; if (inp.value.toLowerCase() === o) delete R.map[o]; else R.map[o] = inp.value; APP.cache.clear(); studio.dirty = true; });

/* ---------- export every outfit × recolour ---------- */
async function exportCombos() {
  const rig = APP.rig, S = APP.S; let outfits = rig.outfits.length ? rig.outfits : [{ name: 'current', hidden: S.layers.filter(L => L.hidden).map(L => L.name) }];
  if (rig.outfits.length && !rig.outfits.some(o => !o.hidden.length)) outfits = [{ name: 'full', hidden: [] }, ...outfits];   // the complete look is always included
  const colours = [-1, ...rig.recolors.map((_, i) => i)]; const sprites = spritesAll(), saveHidden = sprites.map(S => S.layers.map(L => L.hidden)), saveRc = APP.recolor;
  const files = []; let total = 0, n = 0; const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
  try {
    for (const o of outfits) for (const ci of colours) {
      wearOutfit(o.hidden); APP.recolor = ci; APP.cache.clear();
      const name = `${APP.baseName}-${slug(o.name)}-${ci < 0 ? 'original' : slug(rig.recolors[ci].name)}`;
      $('expNote').textContent = `Rendering ${name}…`; await new Promise(r => setTimeout(r, 0));
      const r = await buildSheet(sheetEntries(), name); total += r.count; n++;
      files.push(...sheetFiles(r, name, `${name}/`));
    }
  } finally { sprites.forEach((S, j) => S.layers.forEach((L, k) => L.hidden = saveHidden[j][k])); APP.recolor = saveRc; APP.cache.clear(); studio.dirty = true; }
  await offerFile(`${APP.baseName}-all-looks.zip`, await makeZip(files), `${n} looks · ${total} frames`);
}
$('bCombos').onclick = busy($('bCombos'), exportCombos);
