'use strict';
/* Sprite-sheet characters. A folder of pre-rendered sheets (Blender renders, Aseprite or TexturePacker
   exports) becomes the character: every frame plays exactly as drawn, in every camera set and direction
   the folder has. Nothing is rigged or bent. The tool adds what the sheets leave out: events from the
   notes and the motion (impact, take-off, landing, thud), hurtboxes and hitboxes from the pixels, the
   arena, and every export format except Spine.
   Reads a manifest.json when there is one (sets → animations → files per look), otherwise each
   sheet's JSON (frames + frameTags, hash or array layout), grouped by folder: look / camera set / sheet. */
var FLIP = { on: false, busy: false, name: '', fps: 12, sets: {}, styles: [], set: 'side', style: 'pixel', dir: 'E', home: null,
  files: new Map(), urls: new Map(), imgs: new Map(), cache: new Map(), bytes: 0, adj: {}, lifts: {}, ext: null, moves: [] };
const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];   // screen directions, clockwise from right (y points down)
const DIR_NAME = { S: 'down', SW: 'downleft', W: 'left', NW: 'upleft', N: 'up', NE: 'upright', E: 'right', SE: 'downright' };
const DIR_LABEL = { S: 'Down', SW: 'Down-left', W: 'Left', NW: 'Up-left', N: 'Up', NE: 'Up-right', E: 'Right', SE: 'Down-right' };
const DIR_ARROW = { S: '↓', SW: '↙', W: '←', NW: '↖', N: '↑', NE: '↗', E: '→', SE: '↘' };
const MIRROR_DIR = { E: 'W', W: 'E', NE: 'NW', NW: 'NE', SE: 'SW', SW: 'SE', N: 'N', S: 'S' };
const FLIP_TD = { right: 'E', downright: 'SE', down: 'S', downleft: 'SW', left: 'W', upleft: 'NW', up: 'N', upright: 'NE' };
const dirVec = d => { const a = COMPASS.indexOf(d) * Math.PI / 4; return [Math.cos(a), Math.sin(a)]; };
const DIR_WORDS = { e: 'E', east: 'E', r: 'E', right: 'E', w: 'W', west: 'W', l: 'W', left: 'W', s: 'S', south: 'S', down: 'S', front: 'S', n: 'N', north: 'N', up: 'N', back: 'N',
  se: 'SE', downright: 'SE', rightdown: 'SE', sw: 'SW', downleft: 'SW', leftdown: 'SW', ne: 'NE', upright: 'NE', rightup: 'NE', nw: 'NW', upleft: 'NW', leftup: 'NW' };
const normDir = t => DIR_WORDS[String(t || '').toLowerCase().replace(/[^a-z]/g, '')] || null;
const SET_LABEL = { side: 'Side', iso8: 'Isometric', iso: 'Isometric', isometric: 'Isometric', topdown8: 'Top-down 8', topdown4: 'Top-down 4', topdown: 'Top-down', front: 'Front' };
/* moves the tool knows: which group they sit in and the key that plays them */
const FLIP_MOVES = { idle: ['Move', 'I'], walk: ['Move', 'W'], run: ['Move', 'Shift'], jump: ['Move', 'Space'], crouch: ['Move', 'C'], dodge: ['Move', 'Q'], roll: ['Move', 'Q'], dash: ['Move', 'Q'],
  attack: ['Attack', 'J'], attack1: ['Attack', 'J'], attack2: ['Attack', 'K'], attack3: ['Attack', 'L'], cast: ['Attack', 'L'], shoot: ['Attack', 'K'],
  block: ['Defend & react', 'B'], hurt: ['Defend & react', 'H'], hit: ['Defend & react', 'H'], stunned: ['Defend & react', 'G'], stun: ['Defend & react', 'G'], knockdown: ['Defend & react', 'N'],
  death: ['Death', 'X'], die: ['Death', 'X'], chop: ['Attack', 'K'], whirlwind: ['Attack', 'L'], spin: ['Attack', 'L'], axe_throw: ['Attack', 'U'], throw: ['Attack', 'U'],
  celebrate: ['Emotes', 'O'], victory: ['Emotes', 'O'], taunt: ['Emotes', 'Y'],
  crouch_walk: ['Move', 'Z'], sneak: ['Move', 'Z'], walk_back: ['Move', 'F'], shuffle_left: ['Move', 'V'], shuffle_right: ['Move', 'M'], strafe_left: ['Move', 'V'], strafe_right: ['Move', 'M'] };
const FLIP_GROUPS = ['Move', 'Attack', 'Defend & react', 'Emotes', 'Death', 'Projectiles', 'Other'];
/* moves your movement plays by itself in Play (they get no key there): sneaking, backing away, sidesteps */
const DRIVEN = /^(crouch_walk|sneak|walk_back|back(_?pedal)?|shuffle_(left|right)|strafe_(left|right)|sidestep_(left|right))$/;
const isProjectile = id => /(^|_)(projectile|missile|bullet|proj)(_|$)/.test(id);
const FREE_KEYS = ['K', 'L', 'U', 'O', 'R', 'F', 'V', 'B', 'N', 'M', 'E', 'Z', 'Y', 'G', 'H', 'C', 'Q', 'X', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ATTACKY = /attack|slash|chop|punch|kick|strike|swing|stab|shoot|cast|throw|bite|slam|smash|bash|thrust|lunge|cleave|whirl|spin/i;
const SPINNY = /whirl|spin|cyclone|tornado/i;
const flipGroupOf = id => FLIP_MOVES[id] ? FLIP_MOVES[id][0] : isProjectile(id) ? 'Projectiles' : /celebrat|victory|taunt|cheer|dance|emote|wave/i.test(id) ? 'Emotes' : ATTACKY.test(id) ? 'Attack' : /hurt|hit|stun|block|guard|knock|daze|flinch/i.test(id) ? 'Defend & react'
  : /death|die|dead|^ko$/i.test(id) ? 'Death' : /walk|run|jump|idle|crouch|dodge|roll|dash|climb|fall|land|sprint/i.test(id) ? 'Move' : 'Other';
const flipCur = () => FLIP.sets[FLIP.set] || Object.values(FLIP.sets)[0];
const canonRow = set => set.dirs.includes('E') ? 'E' : set.dirs.includes('W') ? 'W' : set.dirs[0];
const defaultDir = set => set.dirs.includes('E') ? 'E' : set.dirs.includes('SE') ? 'SE' : set.dirs.includes('S') ? 'S' : set.dirs[0];

/* ================= reading a folder ================= */
const relPath = f => String(f.relPath || f.webkitRelativePath || f.name).replace(/\\/g, '/').replace(/^\/+/, '');
const dirOf = p => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
function joinPath(base, p) { const out = []; for (const s of ((base ? base + '/' : '') + String(p).replace(/\\/g, '/')).split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); }
const slugAnim = s => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'move';
/* split tag names like "walk_SE" into the move and the direction. A trailing compass letter always counts;
   a word like "left" or "back" only when the same move comes in several directions (so "shuffle_left" and
   "walk_back" stay moves) */
function splitTags(names, fallbackAnim) {
  const P = names.map(n => { const toks = String(n).split(/[_\-\s.]+/).filter(Boolean), last = toks.length > 1 ? toks[toks.length - 1] : ''; return { toks, d: last ? normDir(last) : null, compass: /^(n|s|e|w|ne|nw|se|sw)$/i.test(last), base: toks.slice(0, -1).join('_') }; });
  const seen = {}; for (const p of P) if (p.d) (seen[p.base] || (seen[p.base] = new Set())).add(p.d);
  return P.map(p => { const split = !!p.d && (p.compass || seen[p.base].size > 1), t = split ? p.toks.slice(0, -1) : p.toks; return { anim: slugAnim(t.length ? t.join('_') : fallbackAnim), dir: split ? p.d : null }; });
}
/* the part every sheet name in a folder starts with ("orc_side_"), so moves are named "walk", not "orc_side_walk" */
function commonStem(stems) {
  if (stems.length < 2) return ''; const T = stems.map(s => slugAnim(s).split('_')); let k = 0;
  while (T.every(t => t.length > k + 1 && t[k] === T[0][k])) k++;
  return k ? T[0].slice(0, k).join('_') + '_' : '';
}
/* one sheet's JSON (TexturePacker / Aseprite, hash or array) → frames grouped by tag */
function parseSheetJson(j, stem) {
  const list = Array.isArray(j.frames) ? j.frames.map(f => [f.filename || '', f]) : Object.entries(j.frames || {});
  if (!list.length) return null; const meta = j.meta || {};
  const rects = list.map(([k, f]) => { const fr = f.frame || f, ss = f.spriteSourceSize || { x: 0, y: 0 }, so = f.sourceSize || { w: fr.w, h: fr.h };
    return { key: k, r: [fr.x | 0, fr.y | 0, fr.w | 0, fr.h | 0, ss.x | 0, ss.y | 0], sw: so.w | 0, sh: so.h | 0, rot: !!f.rotated, dur: f.duration, pv: f.pivot }; });
  if (rects.some(f => f.rot)) throw new Error('rotated frames are not supported: export the sheet without rotation');
  let tags = (meta.frameTags || []).filter(t => t && t.name != null && t.to >= t.from).map(t => ({ name: t.name, from: t.from | 0, to: t.to | 0, playback: t.direction || 'forward' }));
  if (!tags.length) {   // no tags: group by the frame names without their numbers ("walk_E_00", "walk_E_01"…)
    const groups = []; rects.forEach((f, i) => { const g = String(f.key).replace(/\.[a-z]+$/i, '').replace(/[_\-\s]*\d+$/, '') || stem; const last = groups[groups.length - 1]; if (last && last.name === g) last.to = i; else groups.push({ name: g, from: i, to: i }); });
    tags = groups;
  }
  const f0 = rects[0], cell = [f0.sw || f0.r[2], f0.sh || f0.r[3]];
  let pivot = null;
  if (meta.pivot_px && isFinite(meta.pivot_px.x)) pivot = [+meta.pivot_px.x, +meta.pivot_px.y];
  else if (f0.pv && isFinite(f0.pv.x)) pivot = [f0.pv.x * cell[0], f0.pv.y * cell[1]];
  const fps = meta.fps || (f0.dur ? Math.round(1000 / f0.dur) : 0);
  return { image: meta.image || null, cell, pivot, fps, loop: meta.loop, notes: meta.notes || '', rows: meta.grid && meta.grid.row_directions,
    tags: splitTags(tags.map(t => t.name), stem).map((p, i) => ({ ...p, rects: rects.slice(tags[i].from, tags[i].to + 1).map(f => f.r), durations: rects.slice(tags[i].from, tags[i].to + 1).map(f => +f.dur || 1000 / (fps || 12)), playback: tags[i].playback || 'forward' })) };
}
const readJson = async f => JSON.parse(await f.text());
/* the whole folder → { name, fps, sets, styles } */
async function parseSheetFolder(files) {
  const paths = [...files.keys()], sets = {}; let name = '', fps = 0; const warn = [];
  const addLook = (setId, animId, style, look, meta) => {
    const s = sets[setId] || (sets[setId] = { id: setId, label: SET_LABEL[setId] || niceName(setId), elev: null, dirs: [], anims: {} });
    const a = s.anims[animId] || (s.anims[animId] = { id: animId, frames: 0, loop: false, fps: 0, notes: '', looks: {} });
    a.looks[style] = look; if (meta) { if (meta.frames) a.frames = meta.frames; if (meta.loop != null) a.loop = !!meta.loop; if (meta.fps) a.fps = meta.fps; if (meta.notes) a.notes = meta.notes; }
    for (const d of Object.keys(look.dirs)) if (!s.dirs.includes(d)) s.dirs.push(d);
  };
  const mf = paths.filter(p => /(^|\/)manifest\.json$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  let man = null; if (mf) try { man = await readJson(files.get(mf)); if (!man.sets) man = null; } catch (e) { man = null; }
  if (man) {
    const base = dirOf(mf); name = man.character || man.name || ''; fps = man.fps || 0;
    for (const [sid, s] of Object.entries(man.sets)) {
      const dirs = (s.directions || ['E']).map(normDir).filter(Boolean);
      for (const [aid, a] of Object.entries(s.animations || {})) for (const [style, f] of Object.entries(a.files || {})) {
        const image = joinPath(base, f.image || ''); if (!files.has(image)) continue;
        const cell = f.cell || null; let look = null;
        const dp = f.data ? joinPath(base, f.data) : image.replace(/\.[a-z]+$/i, '.json');
        if (files.has(dp)) try {   // the sheet's own JSON has the exact rectangles and row order
          const js = parseSheetJson(await readJson(files.get(dp)), baseOf(dp).replace(/\.json$/i, ''));
          if (js) { look = { image, cell: cell || js.cell, pivot: f.pivot_px || js.pivot, dirs: {} }; for (const t of js.tags) { const d = t.dir || (dirs.length === 1 ? dirs[0] : 'E'); look.dirs[d] = t.rects; (look.durations ||= {})[d] = t.durations; (look.playbacks ||= {})[d] = t.playback; } }
        } catch (e) { warn.push(`${baseOf(dp)}: ${e.message}`); }
        if (!look && cell) {   // no JSON: columns are frames, rows are the set's directions
          look = { image, cell, pivot: f.pivot_px || null, dirs: {} }; const n = a.frames || 1;
          dirs.forEach((d, r) => { look.dirs[d] = Array.from({ length: n }, (_, i) => [i * cell[0], r * cell[1], cell[0], cell[1], 0, 0]); });
        }
        if (look) addLook(sid, slugAnim(aid), style, look, { frames: a.frames, loop: a.loop, fps: a.fps, notes: a.notes });
      }
      if (sets[sid]) { sets[sid].elev = s.camera_elevation_deg ?? null; const order = dirs.filter(d => sets[sid].dirs.includes(d)); sets[sid].dirs = order.concat(sets[sid].dirs.filter(d => !order.includes(d))); }
    }
  } else {
    // no manifest: every JSON with frames is a sheet; its folder is the camera set, the folder above it the look
    const jsons = paths.filter(p => /\.json$/i.test(p)), stems = {};
    for (const p of jsons) (stems[dirOf(p)] || (stems[dirOf(p)] = [])).push(baseOf(p).replace(/\.json$/i, ''));
    for (const p of jsons) {
      let js = null; try { js = parseSheetJson(await readJson(files.get(p)), baseOf(p).replace(/\.json$/i, '')); } catch (e) { if (/rotated/.test(e.message)) warn.push(`${baseOf(p)}: ${e.message}`); continue; }
      if (!js) continue;
      const image = js.image ? joinPath(dirOf(p), js.image) : p.replace(/\.json$/i, '.png');
      const img = files.has(image) ? image : files.has(p.replace(/\.json$/i, '.png')) ? p.replace(/\.json$/i, '.png') : null; if (!img) { warn.push(`${baseOf(p)}: its image is missing`); continue; }
      const parts = dirOf(p).split('/').filter(Boolean), setId = slugAnim(parts[parts.length - 1] || 'side'), style = parts.length > 2 ? slugAnim(parts[parts.length - 2]) : 'default';
      const byAnim = {};
      const pre = commonStem(stems[dirOf(p)]);
      for (const t of js.tags) { const id = pre && t.anim.startsWith(pre) && t.anim.length > pre.length ? t.anim.slice(pre.length) : t.anim; const L = byAnim[id] || (byAnim[id] = { image: img, cell: js.cell, pivot: js.pivot, dirs: {} }); L.dirs[t.dir || 'E'] = t.rects; (L.durations ||= {})[t.dir || 'E'] = t.durations; (L.playbacks ||= {})[t.dir || 'E'] = t.playback; }
      for (const [aid, L] of Object.entries(byAnim)) addLook(setId, aid, style, L, { frames: Object.values(L.dirs)[0].length, loop: js.loop != null ? js.loop : /idle|walk|run|loop|stun|fly|swim|hover/i.test(aid), fps: js.fps, notes: js.notes });
      if (!fps && js.fps) fps = js.fps;
    }
  }
  const styles = [...new Set(Object.values(sets).flatMap(s => Object.values(s.anims).flatMap(a => Object.keys(a.looks))))];
  const root = paths.length ? paths[0].split('/')[0] : '';
  name = name || (root && !/^(sprites?|sheets?|export|pixel|hd)$/i.test(root) ? root : 'character');
  for (const s of Object.values(sets)) for (const a of Object.values(s.anims)) { if (!a.fps) a.fps = fps || 12; if (!a.frames) a.frames = Object.values(Object.values(a.looks)[0].dirs)[0].length; if (isProjectile(a.id)) a.proj = true; }
  return { name, fps: fps || 12, sets, styles, warn };
}

/* ================= frames ================= */
let FLIP_SCRATCH = null;
function flipScratch(w, h) {
  if (!FLIP_SCRATCH) { const c = document.createElement('canvas'); FLIP_SCRATCH = { c, x: c.getContext('2d', { willReadFrequently: true }) }; }
  const S = FLIP_SCRATCH; if (S.c.width < w || S.c.height < h) { S.c.width = Math.max(S.c.width, w); S.c.height = Math.max(S.c.height, h); }
  return S;
}
const lookOf = (set, id, style = FLIP.style) => { const a = set && set.anims[id]; return a && (a.looks[style] || null); };
/* cut one frame out of its sheet and measure it (cached, oldest dropped past ~96 MB) */
function flipRaw(set, id, row, i) {
  const L = lookOf(set, id); if (!L) return null; const rs = L.dirs[row]; if (!rs || !rs.length) return null;
  const k = clamp(i | 0, 0, rs.length - 1), key = `${FLIP.style}|${set.id}|${id}|${row}|${k}`;
  let f = FLIP.cache.get(key); if (f) { FLIP.cache.delete(key); FLIP.cache.set(key, f); return f; }
  const img = FLIP.imgs.get(L.image); if (!img) return null;
  const [w, h] = L.cell, r = rs[k], S = flipScratch(w, h);
  S.x.clearRect(0, 0, w, h); S.x.drawImage(img, r[0], r[1], r[2], r[3], r[4], r[5], r[2], r[3]);
  const u32 = new Uint32Array(S.x.getImageData(0, 0, w, h).data.buffer);
  const cols = new Uint32Array(w), rows = new Uint32Array(h); let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((u32[y * w + x] >>> 24) > 24) { cols[x]++; rows[y]++; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  let hurt = null;
  if (n) {   // the hurtbox is the solid core: thin bits (an axe handle, a raised blade, a tail tip) are left out
    const [cx0, cx1] = coreSpan(cols, x0, x1, 0.3), rc = new Uint32Array(h);
    for (let y = y0; y <= y1; y++) for (let x = cx0; x <= cx1; x++) if ((u32[y * w + x] >>> 24) > 24) rc[y]++;
    const [ry0, ry1] = coreSpan(rc, y0, y1, 0.22); hurt = [cx0, ry0, cx1, ry1];
  }
  f = { u32, w, h, n, row, i: k, set: set.id, id, bb: n ? [x0, y0, x1, y1] : null, low: n ? y1 : -1, hurt };
  FLIP.cache.set(key, f); FLIP.bytes += w * h * 4;
  while (FLIP.bytes > 96e6 && FLIP.cache.size > 8) { const [k0, v0] = FLIP.cache.entries().next().value; FLIP.cache.delete(k0); FLIP.bytes -= v0.w * v0.h * 4; }
  return f;
}
/* the run of solid rows or columns around the thickest one (gaps of up to 2 thin lines are bridged) */
function coreSpan(hist, lo, hi, k) {
  let m = 0, mi = lo; for (let v = lo; v <= hi; v++) if (hist[v] > m) { m = hist[v]; mi = v; }
  const t = m * k; let a = mi, b = mi, gap = 0;
  for (let v = mi - 1; v >= lo; v--) { if (hist[v] >= t) { a = v; gap = 0; } else if (++gap > 2) break; }
  gap = 0; for (let v = mi + 1; v <= hi; v++) { if (hist[v] >= t) { b = v; gap = 0; } else if (++gap > 2) break; }
  return [a, b];
}
const flipIdle = set => set.anims.idle ? 'idle' : Object.keys(set.anims)[0];
/* side-view sets stand on the ground line (the idle frame's soles); top-down and isometric sets keep their
   pivot (the middle of the footprint), so the feet nearer the camera hang below it as they should */
function flipAdj(set) {
  const k = FLIP.style + '|' + set.id; if (FLIP.adj[k]) return FLIP.adj[k];
  const id = flipIdle(set), L = lookOf(set, id), f = flipRaw(set, id, flipResolveLook(set, id, canonRow(set)).row, 0);
  const side = set.dirs.every(d => d === 'E' || d === 'W'), low = f && f.bb ? f.low : (L ? L.cell[1] - 1 : 0);
  const autoY = side ? low + 1 : low + 1 - Math.round(f && f.bb ? (f.bb[3] - f.bb[1]) * 0.06 : 0);
  return (FLIP.adj[k] = { side, dy: side && L && L.pivot ? low + 1 - L.pivot[1] : 0, autoY, low });
}
function flipPivot(set, id) {
  const L = lookOf(set, id); if (set.anims[id] && set.anims[id].proj) return L ? (L.pivot || [L.cell[0] / 2, L.cell[1] / 2]) : [0, 0];   // a projectile's pivot is its centre
  const a = flipAdj(set); return L && L.pivot ? [L.pivot[0], L.pivot[1] + a.dy] : [L ? L.cell[0] / 2 : 0, a.autoY];
}
/* how far the feet are off the ground in a frame, from the idle frame of the same direction */
function flipLiftOf(set, f) {
  if (!f || !f.bb) return 0; const ref = flipRaw(set, flipIdle(set), f.row, 0);
  return Math.max(0, (ref && ref.bb ? ref.low : f.low) - f.low);
}
function flipLifts(set, id) {
  const k = `${FLIP.style}|${set.id}|${id}`; if (FLIP.lifts[k]) return FLIP.lifts[k];
  const L = lookOf(set, id), row = L?.dirs[canonRow(set)] ? canonRow(set) : Object.keys(L?.dirs || {})[0], n = L && L.dirs[row] ? L.dirs[row].length : 0, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = flipLiftOf(set, flipRaw(set, id, row, i));
  return (FLIP.lifts[k] = out);
}
/* which row to draw for a wanted direction: itself, its mirror image, or the nearest one */
function flipResolve(set, want) {
  const c = set._rd || (set._rd = {}); if (c[want]) return c[want];
  let r = null;
  if (set.dirs.includes(want)) r = { row: want, mirror: false };
  else if (set.dirs.includes(MIRROR_DIR[want])) r = { row: MIRROR_DIR[want], mirror: true };
  else {
    const wa = COMPASS.indexOf(want); let best = 1e9;
    for (const d of set.dirs) for (const [as, mir] of [[d, false], [MIRROR_DIR[d], true]]) {
      const da = Math.min((COMPASS.indexOf(as) - wa + 8) % 8, (wa - COMPASS.indexOf(as) + 8) % 8), score = da * 10 - Math.abs(dirVec(as)[0]) - (mir ? 0.01 : 0);
      if (score < best) { best = score; r = { row: d, mirror: mir }; }
    }
  }
  r.want = want; return (c[want] = r);
}
function flipResolveLook(set, id, want) {
  const L = lookOf(set, id), rd = flipResolve(set, want);
  return L?.dirs[rd.row] ? rd : flipResolve({ ...set, dirs: Object.keys(L?.dirs || { E: [] }), _rd: null }, want);
}
const flipWant = ctl => ctl.dir || (ctl.face < 0 ? 'W' : 'E');
function flipIndex(A, t) {
  const n = A.flip.frames;
  if (A.flip.starts) { const time = A.loop ? ((t % A.dur) + A.dur) % A.dur : clamp(t, 0, A.dur); let lo = 0, hi = n; while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (A.flip.starts[mid] <= time + 1e-7) lo = mid; else hi = mid; } return lo; }
  const i = Math.floor(t * A.flip.fps + 1e-4); return A.loop ? ((i % n) + n) % n : clamp(i, 0, n - 1);
}
/* the part of a frame that reaches out past the idle silhouette in the facing direction (the weapon) */
function flipHitLocal(set, f) {
  if (!f || !f.bb) return null; if (f.hit !== undefined) return f.hit;
  const [vx, vy] = dirVec(f.row), [px, py] = flipPivot(set, f.id), ref = flipRaw(set, flipIdle(set), f.row, 0);
  const proj = (u32, w, h) => { let mx = -1e9, mn = 1e9; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((u32[y * w + x] >>> 24) > 24) { const s = (x + 0.5 - px) * vx + (y + 0.5 - py) * vy; if (s > mx) mx = s; if (s < mn) mn = s; } return [mn, mx]; };
  const [mn, mx] = proj(f.u32, f.w, f.h), front = ref && ref.bb ? proj(ref.u32, ref.w, ref.h)[1] : mn + (mx - mn) * 0.6;
  const pick = lim => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0; for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if ((f.u32[y * f.w + x] >>> 24) > 24 && (x + 0.5 - px) * vx + (y + 0.5 - py) * vy >= lim) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return n >= 10 ? [x0, y0, x1, y1] : null; };
  f.hit = pick(front + 2) || pick(mx - (mx - mn) * 0.3);
  return f.hit;
}

/* ================= moves ================= */
/* the projectile a throwing move launches: one its notes name, else one sharing a word with it ("axe") */
function flipProjFor(set, id, notes) {
  if (isProjectile(id)) return null; const P = Object.keys(set.anims).filter(k => set.anims[k].proj && lookOf(set, k)); if (!P.length) return null;
  const named = P.find(p => (notes || '').includes(p)); if (named) return named;
  if (!/throw|shoot|toss|hurl|fire|fling/i.test(id)) return null;
  return P.find(p => p.split('_').some(t => t.length > 2 && !isProjectile(t) && id.split('_').includes(t))) || (P.length === 1 ? P[0] : null);
}
function flipEvents(set, id, n, fps, notes, proj) {
  const ev = [], lifts = flipLifts(set, id), bh = APP.S ? APP.S.body.h : 60, at = i => (clamp(i, 0, n - 1) + 0.02) / fps;
  const heavy = /chop|slam|smash|heavy|cleave/i.test(id + ' ' + notes);
  if (proj) {   // a throw: the release frame from the notes ("leaves the hand on frame 6"), else just before the middle
    ev.push({ t: at(proj.rel), type: 'throw', f: proj.rel, proj: proj.id, dmg: [18, 28] });
  } else if (SPINNY.test(id)) {   // a spin hits on each side of the turn
    for (const q of [0.25, 0.75]) { const f = Math.round(n * q) % n; ev.push({ t: at(f), type: 'impact', f, amp: 2, n: 5, dmg: [12, 20] }); }
  } else {
    const m = /(?:impact|hit|strike|contact)s?\s+(?:on|at)?\s*frames?\s*(\d+)(?:\s*[-–]\s*(\d+))?/i.exec(notes || '');
    const fi = m ? +m[1] : ATTACKY.test(id) ? Math.round(n * 0.58) : null;
    if (fi != null && fi < n) ev.push({ t: at(fi), type: 'impact', f: fi, fEnd: m && m[2] ? Math.min(n - 1, +m[2]) : undefined, amp: heavy ? 4 : 3, n: 8, dmg: heavy ? [24, 36] : [16, 26] });
  }
  let mxL = 0, apex = 0; lifts.forEach((v, i) => { if (v > mxL) { mxL = v; apex = i; } });
  if (mxL > Math.max(4, bh * 0.08)) {   // it leaves the ground: take-off and landing from the frames themselves
    const up = lifts.findIndex(v => v > 2); if (up > 0) ev.push({ t: at(up - 1), type: 'launch' });
    let dn = -1; for (let i = apex + 1; i < n; i++) if (lifts[i] <= 2) { dn = i; break; }
    if (dn > 0) ev.push({ t: at(dn), type: 'land', amp: 3 });
  }
  if (/death|die|dead|knock/i.test(id)) {   // the thud: the frame the body is nearly as low as it ends up
    const L = lookOf(set, id), row = L?.dirs[canonRow(set)] ? canonRow(set) : Object.keys(L?.dirs || {})[0], hs = []; for (let i = 0; i < n; i++) { const f = flipRaw(set, id, row, i); hs.push(f && f.bb ? f.bb[3] - f.bb[1] : 0); }
    const end = hs[n - 1] || 1; let k = hs.findIndex((h, i) => i > 1 && h <= end * 1.12); if (k < 0) k = Math.round(n * 0.7);
    if (L) ev.push({ t: at(k), type: 'thud', amp: 5 });
  }
  if (/hurt|flinch|^hit$/i.test(id)) ev.push({ t: 0.01, type: 'hit', amp: 3 });
  if (/^(run|sprint)$/i.test(id)) ev.push({ t: at(0), type: 'step', amp: 0.6 }, { t: at(Math.round(n / 2)), type: 'step', amp: 0.6 });
  return ev.sort((a, b) => a.t - b.t);
}
const FLIP_SPEED = { walk: 0.75, run: 1.25, crouch_walk: 0.4, sneak: 0.4, walk_back: 0.45, backpedal: 0.45, shuffle_left: 0.4, shuffle_right: 0.4, strafe_left: 0.4, strafe_right: 0.4 };   // body heights per cycle
function makeFlipAnim(set, id, mv, direction = FLIP.dir) {
  const a = set.anims[id], L = lookOf(set, id), row = flipResolveLook(set, id, direction).row;
  const n = L && L.dirs[row] ? L.dirs[row].length : a.frames, fps = a.fps || FLIP.fps, loop = !!a.loop;
  const A = { id, name: mv.name, key: mv.key, dur: n / fps, loop, types: '*', group: mv.group, desc: a.notes || '', flip: { id, camera: set.id, direction, frames: n, fps, notes: a.notes || '' }, events: [] };
  if (a.proj) { A.projectile = true; A.key = ''; A.pose = () => ({ y: 0 }); return applyAnimationEvents(applySheetPlan(A, set, id, row), direction); }   // the thrown object on its own: previewed and exported, never played by a key
  if (DRIVEN.test(id)) A.driven = true;
  const pid = flipProjFor(set, id, a.notes);
  if (pid) {
    const rel = /(?:leaves?\s+(?:the\s+|his\s+|her\s+|its\s+)?hand|releas\w*|let\s+go|spawn\w*[^.;]*?)\s+(?:on|at)\s+frame\s*(\d+)/i.exec(a.notes || ''), back = /(?:caught|catch\w*|back\s+in\s+(?:the\s+|his\s+|her\s+)?hand)\s+(?:on|at)?\s*frame\s*(\d+)/i.exec(a.notes || '');
    A.flip.proj = { id: pid, rel: rel ? clamp(+rel[1], 1, n - 1) : Math.max(1, Math.round(n * 0.4)), back: back ? clamp(+back[1], 2, n) : null };
    if (A.flip.proj.back != null && A.flip.proj.back <= A.flip.proj.rel) A.flip.proj.back = null;
  }
  A.flip.spin = SPINNY.test(id);
  const lifts = () => { const s = flipCur(); return s && s.anims[id] ? flipLifts(s, id) : []; };
  A.pose = t => { const l = lifts(); return { y: -(l[sourceFrame(A, flipIndex(A, t))] || 0) / U }; };
  if (Math.max(0, ...flipLifts(set, id)) > 2) A.airborne = t => (lifts()[sourceFrame(A, flipIndex(A, t))] || 0) > 2;
  if (FLIP_SPEED[id]) A.move = () => travelDistance(set, id) / U / A.dur;   // body heights per cycle → golem units a second
  A.events = flipEvents(set, id, n, fps, a.notes, A.flip.proj);
  return applyAnimationEvents(applySheetPlan(A, set, id, row), direction);
}
/* every move across the sets, with stable keys */
function flipMoves() {
  const ids = []; for (const s of Object.values(FLIP.sets)) for (const id of Object.keys(s.anims)) if (!ids.includes(id)) ids.push(id);
  const used = new Set(['I', 'W', 'Shift', 'Space', 'T', 'A', 'D', 'S', 'P']), out = [];
  for (const id of ids) {
    if (isProjectile(id)) { out.push({ id, key: '', name: niceName(id), group: 'Projectiles' }); continue; }
    let key = FLIP_MOVES[id] && FLIP_MOVES[id][1]; if (!key || (used.has(key) && !['I', 'W', 'Shift', 'Space'].includes(key))) key = FREE_KEYS.find(k => !used.has(k)) || '0';
    used.add(key); out.push({ id, key, name: niceName(id), group: flipGroupOf(id) });
  }
  return out;
}
/* the moves of the current camera set (called from useAnims while a sheet character is loaded) */
function useFlipAnims() {
  ANIMS.length = 0; for (const k of Object.keys(ANIM)) delete ANIM[k];
  const set = flipCur(); if (!set) return;
  for (const mv of FLIP.moves) if (set.anims[mv.id] && lookOf(set, mv.id)) ANIM[mv.id] = makeFlipAnim(set, mv.id, mv);
  if (!ANIM.idle) { const first = FLIP.moves.find(m => ANIM[m.id]); if (first) ANIM.idle = ANIM[first.id]; }
  GROUPS = FLIP_GROUPS.map(g => [g, FLIP.moves.filter(m => ANIM[m.id] && ANIM[m.id].id === m.id && m.group === g).map(m => m.id)]).filter(([, ids]) => ids.length);
  for (const [, ids] of GROUPS) for (const id of ids) ANIMS.push(ANIM[id]);
}

/* ================= drawing ================= */
function tintPix(c, t) {
  const [tr, tg, tb, k] = t, r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255, l = (r * .3 + g * .59 + b * .11) / 255;
  return pack(Math.min(255, r + (tr * l * 1.6 - r) * k) | 0, Math.min(255, g + (tg * l * 1.6 - g) * k) | 0, Math.min(255, b + (tb * l * 1.6 - b) * k) | 0, c >>> 24);
}
/* lay one frame into the buffer: its pivot at (x, y), mirrored or not, faded, tinted */
function flipBlit(buf, f, x, y, px, py, mirror, alpha, tint) {
  const ox = Math.round(x - px), oy = Math.round(y - py), mx = Math.round(x + px) - 1;
  const W = buf.W, H = buf.H, u = f.u32, [x0, y0, x1, y1] = f.bb;
  for (let yy = y0; yy <= y1; yy++) {
    const dy = oy + yy; if (dy < 0 || dy >= H) continue; const r = yy * f.w, dr = dy * W;
    for (let xx = x0; xx <= x1; xx++) {
      let v = u[r + xx]; const a0 = v >>> 24; if (!a0) continue;
      const dx = mirror ? mx - xx : ox + xx; if (dx < 0 || dx >= W) continue;
      if (tint) v = tintPix(v, tint);
      const a = a0 * alpha; if (a >= 254.5) { buf.u32[dr + dx] = (v | 0xff000000) >>> 0; continue; }
      const d = buf.u32[dr + dx], da = d >>> 24, k = a / 255, kd = (da / 255) * (1 - k), ao = k + kd;
      if (ao <= 0) continue;
      const ch = sh => (((v >> sh) & 255) * k + ((d >> sh) & 255) * kd) / ao;
      buf.u32[dr + dx] = pack(ch(0) | 0, ch(8) | 0, ch(16) | 0, Math.round(ao * 255));
    }
  }
  return { ox, oy, mx };
}
const flipBoxAbs = (b, o, mirror) => mirror ? [o.mx - b[2], o.oy + b[1], b[2] - b[0] + 1, b[3] - b[1] + 1] : [o.ox + b[0], o.oy + b[1], b[2] - b[0] + 1, b[3] - b[1] + 1];
/* where a thrown object leaves the hand: the pixels that vanish from the character on the release frame */
function flipReleaseLocal(set, id, row, rel) {
  const k = `${FLIP.style}|${set.id}|${id}|${row}|rel${rel}`; if (FLIP.lifts[k]) return FLIP.lifts[k];
  const a = flipRaw(set, id, row, rel - 1), b = flipRaw(set, id, row, rel); let sx = 0, sy = 0, n = 0;
  if (a && b) for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const i = y * a.w + x; if ((a.u32[i] >>> 24) > 24 && (b.u32[i] >>> 24) <= 24) { sx += x + 0.5; sy += y + 0.5; n++; } }
  let p;
  if (n >= 12) p = [sx / n, sy / n];
  else { const [px, py] = flipPivot(set, id), v = dirVec(row), B = b && b.bb ? b.bb : [px - 10, py - 40, px + 10, py]; p = [px + v[0] * (B[2] - B[0]) * 0.4, B[1] + (B[3] - B[1]) * 0.35]; }
  return (FLIP.lifts[k] = p);
}
const FLIP_THROW = 1.3;   // how far a thrown object flies out, in body heights
/* the thrown object at this moment of the throw: out along the facing and, when the notes say it is caught, back */
function flipProjState(ctl, A, set, rd, te) {
  const P = A.flip.proj, pa = P && set.anims[P.id], L = pa && lookOf(set, P.id); if (!L) return null;
  const fps = A.flip.fps, tr = frameTime(A, P.rel), tc = P.back != null ? frameTime(A, P.back) : A.dur + 1e-6;
  if (te < tr - 1e-6 || te >= tc) return null;
  const u = clamp((te - tr) / (tc - tr), 0, 1), rl = flipReleaseLocal(set, A.flip.id, rd.row, P.sourceRel ?? P.rel), [px, py] = flipPivot(set, A.flip.id);
  const [dx,dy] = sheetOffset(A,P.rel,flipWant(ctl));
  const sx = dx + (rd.mirror ? Math.round(ctl.place.x + px) - 1 - rl[0] : Math.round(ctl.place.x - px) + rl[0]), sy = Math.round(ctl.place.y - py) + rl[1]+dy;
  let [vx, vy] = dirVec(rd.want);
  if (flipAdj(set).side) { vx = Math.sign(vx) || (ctl.face < 0 ? -1 : 1); vy = 0; } else vy *= 0.75;   // top-down depth is foreshortened
  const R = APP.S.body.h * FLIP_THROW, d = P.back != null ? R * Math.sin(Math.PI * u) : R * 2.2 * u;
  const prow = flipResolve(set, rd.want), rows = L.dirs[prow.row] ? prow : { row: Object.keys(L.dirs)[0], mirror: rd.mirror };
  const clips = A.flip.projectileClips ||= {}, clip = clips[rd.want] ||= makeFlipAnim(set, P.id, FLIP.moves.find(m => m.id === P.id), rd.want);
  const f = flipRaw(set, P.id, rows.row, sourceFrame(clip, frameAt(clip, (te - tr) % clip.dur)));
  const drop = (ctl.place.y - APP.S.body.h * 0.42 - sy) * (P.back != null ? Math.sin(Math.PI * u) : Math.min(1, u * 2));   // it comes down to chest height on the way out
  return f && f.bb ? { f, x: sx + vx * d, y: sy + vy * d + drop, mirror: rows.mirror, behind: vy < -0.3, pv: flipPivot(set, P.id) } : null;
}
/* the whole frame for a sheet character: shadow, effects, the frame itself, and anything it has thrown */
function flipScene(buf, ctl, env) {
  if (!env.keep) buf.u32.fill(0); buf.gn = 0;
  const A = ctl.anim, P = ctl.pose || { alpha: 1 }, S = APP.S, set = flipCur();
  ctl.lastF = null; ctl.lastPv = null; ctl.lastFlip = null; ctl.glowPts = [];
  if (env.dummy) drawDummy(buf, env.dummy);
  if (!set || !set.anims[A.flip.id]) return;   // between characters
  if (A !== ctl._pa || ctl.te < (ctl._pt ?? -1) - 1e-6) ctl._pn = (ctl._pn || 0) + 1;   // a new swing, throw or loop
  ctl._pa = A; ctl._pt = ctl.te;
  const rd = flipResolveLook(set, A.flip.id, flipWant(ctl)), i = flipIndex(A, ctl.te), f = flipRaw(set, A.flip.id, rd.row, sourceFrame(A, i)), alpha = P.alpha == null ? 1 : P.alpha;
  if (ctl === studio.ctl && !studio.playing && !env.export && $('sheetOnion').checked) drawSheetGhosts(buf, ctl, rd, i);
  if (env.shadow && alpha > 0 && !A.projectile) {
    const B = S.body, lift = flipLiftOf(set, f), k = clamp(1 - lift / (B.h * 0.55), 0.35, 1);
    ellipse(buf, ctl.place.x, ctl.place.y - 0.5, B.w * 0.42 * k, Math.max(2, B.h * (flipAdj(set).side ? 0.03 : 0.07) * k), pack(0, 0, 0), 0.45 * k);
  }
  if (env.fx) ctl.sim.draw(buf, false, U, S.glowTint);
  const pj = A.flip.proj && !env.noProj && alpha > 0 ? flipProjState(ctl, A, set, rd, ctl.te) : null;
  const drawProj = () => { const o = flipBlit(buf, pj.f, pj.x, pj.y, pj.pv[0], pj.pv[1], pj.mirror, alpha, env.tint); pj.box = flipBoxAbs(pj.f.bb, o, pj.mirror); };
  if (pj && pj.behind) drawProj();
  if (f && f.bb && alpha > 0) {
    const [px, py] = flipPivot(set, A.flip.id), lift = A.projectile && !env.export ? Math.round(S.body.h * 0.55) : 0;   // a projectile previews in the air
    const [dx, dy] = sheetOffset(A, i, flipWant(ctl));
    const o = flipBlit(buf, f, ctl.place.x + dx, ctl.place.y + dy - lift, px, py, rd.mirror, alpha, env.tint);
    ctl.lastFlip = { A, f, set, i, ox: o.ox, oy: o.oy, mx: o.mx, mirror: rd.mirror, proj: null };
  }
  if (pj && !pj.behind) drawProj();
  if (pj && ctl.lastFlip) { const ei = A.events.findIndex(e => e.type === 'throw'); ctl.lastFlip.proj = { box: pj.box, ev: ei, dmg: ei >= 0 ? A.events[ei].dmg : null, x: pj.x, y: pj.y }; }
  if (env.fx) ctl.sim.draw(buf, true, U, S.glowTint);
}
/* a spinning move reaches out on every side: whatever sticks out past the idle silhouette */
function flipSpinHit(set, f) {
  if (!f || !f.bb) return null; if (f.spinHit !== undefined) return f.spinHit;
  const ref = flipRaw(set, flipIdle(set), f.row, 0), R = ref && ref.bb ? ref.bb : f.hurt || f.bb; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if ((f.u32[y * f.w + x] >>> 24) > 24 && (x < R[0] - 2 || x > R[2] + 2 || y < R[1] - 2)) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return (f.spinHit = n >= 10 ? [x0, y0, x1, y1] : null);
}
/* frame boxes for a sheet character, in buffer coordinates (same shape as frameBoxes) */
function flipBoxes(ctl, A) {
  const out = { hurt: null, hit: [] }, L = ctl.lastFlip; if (!L || L.A !== A || !L.f.bb) return out;
  const toBuf = b => flipBoxAbs(b, L, L.mirror), swing = 1000 * (ctl._pn || 0);
  if (A.projectile) { out.hit.push({ box: toBuf(L.f.bb), type: 'projectile', damage: null, push: null, ev: 0 }); return out; }   // the thrown object hits with all of itself
  if (L.f.hurt) out.hurt = toBuf(L.f.hurt);
  A.events.forEach((e, ei) => {
    if (e.type !== 'impact' || e.f == null) return; const end = e.fEnd != null ? e.fEnd : e.f + 1; if (L.i < e.f || L.i > end) return;
    const h = A.flip.spin ? flipSpinHit(L.set, L.f) : flipHitLocal(L.set, L.f); if (h) out.hit.push({ box: toBuf(h), type: 'impact', damage: e.dmg || null, push: e.push || null, ev: ei + swing });
  });
  if (L.proj && L.proj.box) out.hit.push({ box: L.proj.box, type: 'projectile', damage: L.proj.dmg, push: null, ev: L.proj.ev + swing });
  return out;
}
/* where an event happens (the weapon for an impact, the hand for a throw, the feet for the rest) */
function flipEventPos(ctl, e) {
  const A = ctl.anim, set = flipCur(); if (!A || !A.flip || e.f == null || (e.type !== 'impact' && e.type !== 'throw')) return [ctl.place.x, ctl.place.y];
  const rd = flipResolve(set, flipWant(ctl)), [px, py] = flipPivot(set, A.flip.id);
  let c;
  if (e.type === 'throw') c = flipReleaseLocal(set, A.flip.id, rd.row, sourceFrame(A, e.f));
  else { const f = flipRaw(set, A.flip.id, rd.row, sourceFrame(A, e.f)), h = A.flip.spin ? flipSpinHit(set, f) : flipHitLocal(set, f); if (!h) return [ctl.place.x, ctl.place.y]; c = [(h[0] + h[2]) / 2, (h[1] + h[3]) / 2]; }
  return [rd.mirror ? Math.round(ctl.place.x + px) - 1 - c[0] : Math.round(ctl.place.x - px) + c[0], Math.round(ctl.place.y - py) + c[1]];
}
/* Play: a thrown object that reaches the training dummy (the sparring partner is handled with the boxes) */
function flipProjDummy(c) {
  const L = c.lastFlip, dm = play.dummy; if (!L || !L.proj || !L.proj.box || !SET.dummy || !dm || c._projHit === c._pn) return;
  if (boxHit(L.proj.box, [dm.x - dm.art.w / 2, dm.ground - dm.art.h, dm.art.w, dm.art.h])) { c._projHit = c._pn; dummyHit(L.proj.dmg, Math.sign(dm.x - c.place.x) || c.face, c, 1.2); }
}
/* room the stage needs around the pivot for every set's cells */
function flipComputeExt() {
  let x = 0, up = 0, down = 0;
  for (const s of Object.values(FLIP.sets)) for (const id of Object.keys(s.anims)) {
    const L = lookOf(s, id); if (!L) continue; const [px, py] = flipPivot(s, id);
    x = Math.max(x, px, L.cell[0] - px); up = Math.max(up, py); down = Math.max(down, L.cell[1] - py);
  }
  FLIP.ext = { x: Math.ceil(x), up: Math.ceil(up), down: Math.ceil(down), proj: Object.values(FLIP.sets).some(s => Object.values(s.anims).some(a => a.proj)) };
}

/* ================= loading ================= */
async function flipLoadStyle(style, append = false) {
  if (!append) {
  for (const img of FLIP.imgs.values()) if (img._blob) URL.revokeObjectURL(img.src);
  FLIP.imgs = new Map();
  }
  const need = new Set(); for (const s of Object.values(FLIP.sets)) for (const a of Object.values(s.anims)) if (a.looks[style]) need.add(a.looks[style].image);
  await Promise.all([...need].map(async p => {
    const f = FLIP.files.get(p); if (!f || FLIP.imgs.has(p)) return;
    // wait for the load, not decode(): Chrome holds decode() until a background tab is shown, which left a sheet
    // character opened in one on "loading sprite…" (and a decode() that failed after the load could never recover)
    const img = new Image(); img._blob = true;
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error(`${baseOf(p)} could not be read`)); img.src = URL.createObjectURL(f); });
    FLIP.imgs.set(p, img);
    FLIP.urls.set(p, await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(''); r.readAsDataURL(f); }));
  }));
  FLIP.cache.clear(); FLIP.bytes = 0; FLIP.adj = {}; FLIP.lifts = {}; for (const s of Object.values(FLIP.sets)) s._rd = null;
}
/* the idle frame as a still sprite: it sizes the stage, scales the effects and names the character */
function flipPoster() {
  const set = flipCur(), id = flipIdle(set), f = flipRaw(set, id, flipResolveLook(set,id,canonRow(set)).row, 0);
  if (!f || !f.bb) throw new Error('The idle frame is empty.');
  const c = document.createElement('canvas'); c.width = f.w; c.height = f.h; const x = c.getContext('2d'); const im = x.createImageData(f.w, f.h); new Uint32Array(im.data.buffer).set(f.u32); x.putImageData(im, 0, 0);
  return c;
}
async function flipStart(model, pref = {}) {
  if (!model || !Object.keys(model.sets).length) throw new Error('No sprite sheets found. The folder needs PNG sheets with their JSON, or a manifest.json.');
  FLIP.busy = true;
  try {
    Object.assign(FLIP, { name: model.name, fps: model.fps, sets: model.sets, styles: model.styles });
    for (const s of Object.values(model.sets)) for (const a of Object.values(s.anims)) if (isProjectile(a.id)) a.proj = true;
    if (model.files && model.files !== FLIP.files) { FLIP.urls = new Map(); APP.frameEdits = {}; }
    if (model.files) FLIP.files = model.files;
    FLIP.style = model.styles.includes(pref.style) ? pref.style : model.styles.includes('pixel') ? 'pixel' : model.styles[0];
    FLIP.set = model.sets[pref.set] ? pref.set : model.sets.side ? 'side' : Object.keys(model.sets)[0];
    FLIP.home = null;
    await flipLoadStyle(FLIP.style);
    const cur = flipCur(); FLIP.dir = pref.dir && (cur.dirs.includes(pref.dir) || cur.dirs.includes(MIRROR_DIR[pref.dir])) ? pref.dir : defaultDir(cur);
    FLIP.moves = flipMoves();
    const poster = flipPoster();
    FLIP.on = true; document.body.dataset.flip = '1';
    if (BT.id !== 'humanoid') setBodyType('humanoid');
    if (typeof VIEWS === 'object' && VIEWS) { VIEWS.list = {}; VIEWS.cur = 'side'; }
    SRC.imgs = [poster]; SRC.names = [`${FLIP.name}.png`]; SRC.native = true; APP.isSample = false;
    APP.baseName = String(FLIP.name).replace(/[^\w-]+/g, '-').slice(0, 40) || 'character';
    SET.fps = FLIP.fps; $('selFps').value = String(FLIP.fps); SET.face = dirVec(FLIP.dir)[0] < -0.1 ? -1 : 1; syncFaceSeg();
    const S = buildSprite(SRC.imgs, SRC.names, spriteOpts()); S.name = niceName(FLIP.name);
    S.note = `Sprite sheets · ${Object.keys(FLIP.sets).length} camera set${Object.keys(FLIP.sets).length > 1 ? 's' : ''} · ${FLIP.moves.length} moves`;
    U = S.body.h / GOLEM_BH;   // the moves read U while they are built
    flipComputeExt(); useAnims(BT.id);
    setSprite(S, autoRig(S), { mainHand: 'R' });
    studio.ctl.dir = FLIP.dir; studio.ctl.face = SET.face; play.ctl.dir = null;
    useAnims(BT.id); buildAnimButtons(); buildPlayKeys();
    if (typeof syncViewsUI === 'function') syncViewsUI();
    if (APP.mode === 'rig' || APP.mode === 'edit') setMode('animate'); else if (APP.mode === 'play') setMode('play');
    selectAnim(ANIM[SET.anim] || ANIM.idle || ANIMS[0]);
    syncFlipUI(); relayout(); if (typeof scheduleCharacterFrame === 'function') scheduleCharacterFrame();
  } finally { FLIP.busy = false; }
}
/* back to a rigged character (called before a PNG, the sample or a rigged project loads) */
function flipOff() {
  if (!FLIP.on) return;
  FLIP.cameraRequest = (FLIP.cameraRequest || 0) + 1; FLIP.on = false; document.body.dataset.flip = ''; FLIP.home = null;
  for (const img of FLIP.imgs.values()) if (img._blob) URL.revokeObjectURL(img.src);
  FLIP.imgs = new Map(); FLIP.urls = new Map(); FLIP.files = new Map(); FLIP.cache.clear(); FLIP.bytes = 0; FLIP.sets = {}; FLIP.ext = null;
  studio.ctl.dir = null; play.ctl.dir = null; $('selFps').disabled = false;
  const sp = $('selFormat').querySelector('option[value="spine"]'); if (sp) sp.disabled = false;
  useAnims(BT.id); buildAnimButtons(); buildPlayKeys();
  for (const c of [studio.ctl, play.ctl]) { c.anim = ANIM[c.anim && c.anim.id] || ANIM.idle; c.prevPose = null; }
}
async function loadSheetFiles(list) {
  const files = new Map(); for (const f of list) files.set(relPath(f), f);
  if (!files.size) return false;
  if (typeof beforeProjectReplace === 'function' && !(await beforeProjectReplace())) return false;
  toast('Reading sprite sheets…', 20000);
  try {
    const model = await parseSheetFolder(files); model.files = files;
    await flipStart(model);
    if (typeof projectReset === 'function') projectReset(true);
    const sets = Object.values(FLIP.sets), n = FLIP.moves.length;
    toast(`Loaded ${niceName(FLIP.name)}: ${n} moves in ${sets.length} camera set${sets.length > 1 ? 's' : ''}${FLIP.styles.length > 1 ? `, ${FLIP.styles.length} looks` : ''}.${model.warn.length ? ' Skipped: ' + model.warn.slice(0, 2).join('; ') : ''}`, 5200);
    if (typeof puppeteerEvent === 'function') puppeteerEvent('import_complete', { kind: 'sheet' });
    return true;
  } catch (e) { toast(e.message || String(e), 6000); return false; }
}
/* switch camera set (the arena does this quietly for top-down stages) */
async function flipUseSet(id, quiet) {
  if (!FLIP.sets[id] || id === FLIP.set) return;
  const request = FLIP.cameraRequest = (FLIP.cameraRequest || 0) + 1, sets = FLIP.sets;
  if (!lookReady(FLIP.style, id)) {
    const style = FLIP.style; FLIP.busy = true; syncFlipUI();
    toast('Loading ' + (FLIP.sets[id].label || id) + ' in ' + lookName(style) + '…', 60000);
    try {
      if (!(await loadSampleLook(style, id)) || !lookReady(style, id)) throw new Error('That camera has no artwork for this look.');
      await flipLoadStyle(style, true);
    } catch (error) { if (error.name !== 'AbortError') toast('Could not load that camera. ' + error.message, 6000); return; }
    finally { FLIP.busy = false; syncFlipUI(); }
  }
  if (sets !== FLIP.sets || request !== FLIP.cameraRequest) return;
  const ids = { s: studio.ctl.anim && studio.ctl.anim.id, p: play.ctl.anim && play.ctl.anim.id };
  FLIP.set = id; const set = flipCur();
  if (!set.dirs.includes(FLIP.dir) && !set.dirs.includes(MIRROR_DIR[FLIP.dir])) FLIP.dir = defaultDir(set);
  useAnims(BT.id); APP.cache.clear();
  studio.ctl.anim = ANIM[ids.s] || ANIM.idle; if (ids.p) play.ctl.anim = ANIM[ids.p] || ANIM.idle;
  if (typeof ARENA === 'object' && ARENA.rival) { const c = ARENA.rival.ctl; c.anim = ANIM[c.anim && c.anim.id] || ANIM.idle; }
  studio.ctl.dir = FLIP.dir; studio.dirty = true;
  buildAnimButtons(); buildPlayKeys(); if (!quiet) selectAnim(studio.ctl.anim);
  flipComputeExt(); syncFlipUI(); if (typeof syncExportEstimate === 'function') syncExportEstimate();
}
function flipSetDir(d) { FLIP.dir = d; SET.face = dirVec(d)[0] < -0.1 ? -1 : 1; studio.ctl.face = SET.face; studio.ctl.dir = d; const id = studio.ctl.anim.id, t = studio.t, playing = studio.playing; refreshAnims(id); studio.t = Math.min(t, studio.ctl.anim.dur - 1e-6); studio.playing = playing; updatePlayIcon(); studio.dirty = true; syncFlipUI(); PROJ.dirty = true; }
const lookName = st => st.length <= 3 ? st.toUpperCase() : niceName(st);
const lookReady = (style, camera = FLIP.set) => !!FLIP.sets[camera] && Object.values(FLIP.sets[camera].anims).some(a => a.looks[style] && FLIP.files && FLIP.files.has(a.looks[style].image));
async function flipUseStyle(style) {
  if (!FLIP.styles.includes(style) || style === FLIP.style || FLIP.busy) return;
  FLIP.busy = true;
  if (!lookReady(style)) {   // a sample's other look: fetch it once, then it switches like any other
    toast(`Loading the ${lookName(style)} look…`, 60000);
    try { if (!(typeof loadSampleLook === 'function' && await loadSampleLook(style)) || !lookReady(style)) throw new Error('its sheets are missing'); }
    catch (e) { toast(`The ${lookName(style)} look could not be loaded${e && e.message && e.message !== 'missing' ? ': ' + e.message : ''}. Its data files (js/data/${FLIP.name}-${style}…) should sit next to the other scripts.`, 6000); FLIP.busy = false; syncFlipUI(); return; }
  }
  const keep = { set: FLIP.set, dir: FLIP.dir, style }, files = FLIP.files;
  toast('Loading that look…', 20000);
  try { await flipStart({ name: FLIP.name, fps: FLIP.fps, sets: FLIP.sets, styles: FLIP.styles, files }, keep); toast(`${lookName(style)} look.`); PROJ.dirty = true; }
  catch (e) { toast(e.message); }
  finally { FLIP.busy = false; syncFlipUI(); }
}
/* arena stages pick the camera that suits them, and put yours back when you leave */
function flipArenaSet() {
  if (!FLIP.on) return; const S = FLIP.sets;
  const topCap = s => s.dirs.some(d => d === 'N' || d === 'NE' || d === 'NW') && s.dirs.some(d => d === 'S' || d === 'SE' || d === 'SW');
  let want = FLIP.home || FLIP.set;
  if (SET.arena === 'topdown') { if (!topCap(S[want])) want = ['topdown8', 'topdown', 'iso8', 'iso', 'topdown4'].find(k => S[k]) || Object.keys(S).find(k => topCap(S[k])) || want; }
  else if (!flipAdj(S[want]).side) want = Object.keys(S).find(k => flipAdj(S[k]).side) || want;
  if (want !== FLIP.set) { if (!FLIP.home) FLIP.home = FLIP.set; flipUseSet(want, true); }
  play.ctl.dir = null;
}
function flipArenaLeave() { if (FLIP.on && FLIP.home) { const h = FLIP.home; FLIP.home = null; flipUseSet(h, true); } }

/* ================= export directions ================= */
function flipExportDirs() {
  if (!SET.dirs || SET.dirs === 'view') return [FLIP.dir];
  const set = flipCur(), want = SET.dirs === '8' ? ['S', 'N', 'E', 'W', 'SE', 'SW', 'NE', 'NW'] : ['S', 'N', 'E', 'W'];
  return want.filter(d => set.dirs.includes(d) || set.dirs.includes(MIRROR_DIR[d]));
}
{
  const before = sheetEntries;
  sheetEntries = function () {
    if (!FLIP.on) return before();
    const ids = exportAnimations().map(A => A.id), dirs = flipExportDirs(), one = !SET.dirs || SET.dirs === 'view', out = [];
    for (const d of dirs) for (const id of ids) {
      const face = dirVec(d)[0] < -0.1 ? -1 : 1;
      out.push({ A: ANIM[id], tag: one ? id : `${id}_${DIR_NAME[d]}`, dir: one ? undefined : DIR_NAME[d], face, renderAsync: () => renderAnimFramesAsync(makeFlipAnim(flipCur(), id, FLIP.moves.find(m => m.id === id), d), { fx: SET.expFx, face, dir: d }), render: () => { return renderAnimFrames(makeFlipAnim(flipCur(), id, FLIP.moves.find(m => m.id === id), d), { fx: SET.expFx, face, dir: d }); } });
    }
    return out;
  };
}

/* ================= project records ================= */
function flipRecord() {
  const sets = {};
  for (const [k, s] of Object.entries(FLIP.sets)) {
    const anims = {};
    for (const [id, a] of Object.entries(s.anims)) { const looks = Object.fromEntries(Object.entries(a.looks).filter(([, look]) => FLIP.urls.has(look.image)).map(([style, look]) => [style, { image: look.image, cell: look.cell, pivot: look.pivot, dirs: look.dirs, durations: look.durations, playbacks: look.playbacks }])); if (Object.keys(looks).length) anims[id] = { id, frames: a.frames, loop: a.loop, fps: a.fps, notes: a.notes, edit: a.edit, looks }; }
    sets[k] = { id: s.id, label: s.label, elev: s.elev, dirs: s.dirs, anims };
  }
  const paths = [...FLIP.urls.keys()];
  return { app: 'Sprite Puppeteer', kind: 'project', version: 1, name: PROJ.name || niceName(FLIP.name), body: 'sheets', cur: FLIP.set, views: {},
    frameEdits: APP.frameEdits || {}, flip: { name: FLIP.name, fps: FLIP.fps, set: FLIP.home || FLIP.set, style: FLIP.style, dir: FLIP.dir, sets }, paths, images: paths.map(p => FLIP.urls.get(p)) };
}
function dataBlob(u) {
  const i = u.indexOf(','), head = u.slice(5, i), bin = atob(u.slice(i + 1)), a = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) a[k] = bin.charCodeAt(k);
  return new Blob([a], { type: head.split(';')[0] || 'image/png' });
}
const recMoves = r => new Set(Object.values((r.flip && r.flip.sets) || {}).flatMap(s => Object.keys(s.anims || {}))).size;
async function openFlipRecord(p) {
  // a saved copy of a sample that has since gained moves is brought up to date (it holds no edits of its own, only the camera and direction)
  const sk = p.flip && typeof SAMPLE_INFO === 'object' && SAMPLE_INFO[p.flip.name] ? p.flip.name : null;
  if (sk && !p.sample && !Object.keys(p.frameEdits || {}).length && !Object.values(p.flip.sets).some(s => Object.values(s.anims).some(a => a.edit))) {
    const smp = await sampleData(sk).catch(() => null);
    if (smp && smp.flip && smp.flip.style === p.flip.style && recMoves(smp) > recMoves(p)) {
      const gained = recMoves(smp) - recMoves(p);
      p = { ...smp, flip: { ...smp.flip, set: p.flip.set, dir: p.flip.dir } };
      setTimeout(() => { PROJ.sig = null; PROJ.dirty = true; }, 0);   // saved again by the next autosave
      setTimeout(() => toast(`${niceName(sk)} updated with ${gained} new move${gained > 1 ? 's' : ''}.`, 4200), 1800);
    }
  }
  const files = new Map();
  p.paths.forEach((path, k) => files.set(path, dataBlob(p.images[k])));   // decoded here: the artifact frame blocks fetch() of data: URLs
  const f = { ...p.flip, sets: structuredClone(p.flip.sets) }, info = typeof SAMPLE_INFO === 'object' && SAMPLE_INFO[f.name], styles = info && info.looks && info.looks.includes(f.style) ? info.looks.slice() : [f.style];   // a sample offers all its looks; the rest load when picked
  await flipStart({ name: f.name, fps: f.fps || 12, sets: f.sets, styles, files }, { set: f.set, style: f.style, dir: f.dir });
  APP.frameEdits = p.frameEdits || {}; useAnims(BT.id); selectAnim(ANIM[SET.anim] || ANIM.idle);
}

/* ================= panel ================= */
function syncFlipUI() {
  const on = FLIP.on; $('selFps').disabled = on; $('selFps').title = on ? 'Set by the sprite sheets' : '';
  const sp = $('selFormat').querySelector('option[value="spine"]'); if (sp) sp.disabled = on;
  if (on && SET.format === 'spine') { SET.format = 'sheet'; if (typeof syncFormatUI === 'function') syncFormatUI(); }
  const lb = $('lookbar');   // the stage's look switch: only when there is a choice
  if (lb) { lb.hidden = !on || FLIP.styles.length < 2; if (!lb.hidden) lb.innerHTML = FLIP.styles.map(st => `<button type="button" data-look="${esc(st)}" aria-pressed="${st === FLIP.style}" title="${esc(lookName(st))} look${lookReady(st) ? '' : ' (loads the first time you pick it)'}">${esc(lookName(st))}</button>`).join(''); }
  if (!on) return;
  const set = flipCur();
  $('flipSets').innerHTML = Object.values(FLIP.sets).map(s => `<button type="button" class="chip2 solo" data-set="${esc(s.id)}" aria-current="${s.id === FLIP.set}" title="${s.dirs.length} direction${s.dirs.length > 1 ? 's' : ''}${s.elev != null ? ` · camera ${s.elev}° down` : ''}">${esc(s.label)}</button>`).join('');
  const shown = COMPASS.filter(d => set.dirs.includes(d) || set.dirs.includes(MIRROR_DIR[d]));
  const chip = d => { const mir = !set.dirs.includes(d); return `<button type="button" class="chip2 solo" data-dir="${d}" aria-current="${d === FLIP.dir}" title="${DIR_LABEL[d]}${mir ? ': the ' + DIR_LABEL[MIRROR_DIR[d]].toLowerCase() + ' frames, mirrored' : ''}">${DIR_ARROW[d]} ${DIR_LABEL[d]}${mir ? ' ⇋' : ''}</button>`; };
  const grid = shown.length > 2; $('flipDirs').classList.toggle('compass', grid);   // eight or four directions sit on a compass
  $('flipDirs').innerHTML = grid ? ['NW', 'N', 'NE', 'W', '', 'E', 'SW', 'S', 'SE'].map(d => d && shown.includes(d) ? chip(d) : '<span></span>').join('') : shown.map(chip).join('');
  const lookInfo = st => { const s0 = Object.values(FLIP.sets)[0], a0 = s0 && Object.values(s0.anims).find(a => a.looks[st]); return a0 ? `${a0.looks[st].cell[0]}×${a0.looks[st].cell[1]} frames` : ''; };
  $('selFlipStyle').innerHTML = FLIP.styles.map(st => `<option value="${esc(st)}"${st === FLIP.style ? ' selected' : ''}>${esc(lookName(st))}${lookInfo(st) ? ' · ' + lookInfo(st) : ''}</option>`).join('');
  $('selFlipStyle').disabled = FLIP.styles.length < 2;
  const mirrored = shown.length > set.dirs.length;
  $('flipNote').textContent = `${Object.keys(set.anims).length} moves · ${set.dirs.length} drawn direction${set.dirs.length > 1 ? 's' : ''}${mirrored ? ' (⇋ are mirrored)' : ''} · ${FLIP.fps} fps. Frames play exactly as drawn; hit and hurt boxes come from the pixels.`;
}
$('flipSets').addEventListener('click', async e => { const b = e.target.closest('[data-set]'); if (!b || FLIP.busy) return; FLIP.home = null; await flipUseSet(b.dataset.set); PROJ.dirty = true; });
$('flipDirs').addEventListener('click', e => { const b = e.target.closest('[data-dir]'); if (b) flipSetDir(b.dataset.dir); });
$('selFlipStyle').addEventListener('change', e => flipUseStyle(e.target.value));
$('lookbar').addEventListener('click', async e => {
  const b = e.target.closest('[data-look]'); if (!b || b.getAttribute('aria-pressed') === 'true') return;
  const lb = $('lookbar'); lb.querySelectorAll('button').forEach(x => x.disabled = true); b.textContent += '…';
  try { await flipUseStyle(b.dataset.look); } finally { syncFlipUI(); }
});
$('bSheets').onclick = () => $('fSheets').click();
$('fSheets').onchange = async e => { const list = [...e.target.files]; e.target.value = ''; if (list.length) await loadSheetFiles(list); };
/* a folder dropped on the stage */
stageEl.addEventListener('drop', e => {
  const items = [...(e.dataTransfer.items || [])], entries = items.map(it => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
  const names = [...(e.dataTransfer.files || [])].map(f => f.name);
  if (!entries.some(en => en.isDirectory) && !names.some(n => /\.json$/i.test(n) && !/\.puppet\.json$/i.test(n))) return;
  e.preventDefault(); e.stopImmediatePropagation(); $('drop').hidden = true;
  const out = [];
  const walk = (en, pre) => new Promise(res => {
    if (en.isFile) en.file(f => { out.push(Object.assign(f, { relPath: pre + f.name })); res(); }, () => res());
    else { const rd = en.createReader(), all = []; const next = () => rd.readEntries(async batch => { if (!batch.length) { for (const c of all) await walk(c, pre + en.name + '/'); res(); } else { all.push(...batch); next(); } }, () => res()); next(); }
  });
  (async () => { for (const en of entries) await walk(en, ''); await loadSheetFiles(out); })();
}, true);
syncFlipUI();
