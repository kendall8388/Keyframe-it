'use strict';
/* Custom moves made in the Edit tab, and touch-ups layered onto built-in moves.
   Both are plain data (saved in rig files and in this browser), turned into animations here. */

/* ---------- channels: every value a pose can hold, with what it means ---------- */
const CHANNELS = {
  humanoid: {
    x: ['Body forward / back', 'px', -80, 80], y: ['Body down (+) / up (−)', 'px', -140, 80],
    pelvis: ['Hip tilt', 'deg', -35, 35], torso: ['Torso lean (+ forward)', 'deg', -75, 75], head: ['Head tilt (+ forward)', 'deg', -50, 50],
    uarmL: ['Left upper arm (− forward, + back)', 'deg', -200, 200], farmL: ['Left forearm bend (− forward)', 'deg', -150, 150],
    uarmR: ['Right upper arm (− forward, + back)', 'deg', -200, 200], farmR: ['Right forearm bend (− forward)', 'deg', -150, 150],
    fLx: ['Left foot forward', 'px', -90, 90], fLy: ['Left foot down (+) / lifted (−)', 'px', -140, 20],
    fRx: ['Right foot forward', 'px', -90, 90], fRy: ['Right foot down (+) / lifted (−)', 'px', -140, 20],
    toeL: ['Left toe roll (+ heel up)', 'deg', -40, 40], toeR: ['Right toe roll (+ heel up)', 'deg', -40, 40],
    footL: ['Left foot follows shin', 'amount', 0, 1], footR: ['Right foot follows shin', 'amount', 0, 1],
    tsx: ['Torso width', 'scale', 0.8, 1.2], tsy: ['Torso height', 'scale', 0.8, 1.2], hsx: ['Head width', 'scale', 0.8, 1.2], hsy: ['Head height', 'scale', 0.8, 1.2],
    sx: ['Whole body width (squash)', 'scale', 0.7, 1.3], sy: ['Whole body height (stretch)', 'scale', 0.7, 1.3],
    rot: ['Tip over backward (+) / forward (−)', 'deg', -90, 90], spin: ['Somersault', 'deg', 0, 360],
    knee: ['Knees bend forward (1) or as drawn (0)', 'flag', 0, 1],
    blink: ['Eyes closed', 'amount', 0, 1], mouth: ['Mouth open', 'amount', 0, 1], handL: ['Left hand swap art on', 'flag', 0, 1], handR: ['Right hand swap art on', 'flag', 0, 1], alt: ['Alternate swap art on', 'flag', 0, 1],
    glow: ['Glow strength', 'amount', 0, 2.5], wind: ['Wind on cloth (+ blows back)', 'amount', -1.5, 1.5], trail: ['Motion smear on', 'flag', 0, 1], alpha: ['Visible', 'flag', 0, 1]
  }
};
function channelsFor(type) {
  if (CHANNELS[type]) return CHANNELS[type];
  const p = BODY[type].p0(), out = {};
  for (const k of Object.keys(p)) {
    if (['face', 'turn', 'rotPx', 'rotShift', 'rotGround', 'flash', 'liftLen', 'waves'].includes(k) || typeof p[k] !== 'number') continue;
    const px = /^[xy]$|[XY]$|lunge/.test(k), sc = /s[xy]$|^wsx$/.test(k);
    if (k === 'blink' || k === 'mouth') { out[k] = [k === 'blink' ? 'Eyes closed' : 'Mouth open', 'amount', 0, 1]; continue; } if (k === 'alt') { out[k] = ['Alternate swap art on', 'flag', 0, 1]; continue; }
    out[k] = [k, px ? 'px' : sc ? 'scale' : k === 'glow' ? 'amount' : k === 'alpha' ? 'flag' : 'deg', px ? -120 : sc ? 0.6 : k === 'glow' ? 0 : -180, px ? 120 : sc ? 1.4 : k === 'glow' ? 2.5 : 180];
  }
  return (CHANNELS[type] = out);
}
/* which pose channels a dragged joint controls (Edit tab) */
const DRAG_MAP = {
  humanoid: { headTop: ['head'], neck: ['torso'], hip: ['x', 'y'], crotch: ['pelvis'], elL: ['uarmL'], haL: ['uarmL', 'farmL'], elR: ['uarmR'], haR: ['uarmR', 'farmR'], anL: ['fLx', 'fLy'], soL: ['fLx', 'fLy'], anR: ['fRx', 'fRy'], soR: ['fRx', 'fRy'] },
  quadruped: { nose: ['head'], jaw: ['neck'], withers: ['spine'], mid: ['x', 'y'], rump: ['pitch'], tail1: ['tail1'], tail2: ['tail1', 'tail2'], fnP: ['fnX', 'fnY'], ffP: ['ffX', 'ffY'], hnP: ['hnX', 'hnY'], hfP: ['hfX', 'hfY'] },
  flyer: { headTop: ['head'], neck: ['body'], hip: ['x', 'y'], tail: ['tail'], wLm: ['wL1'], wLt: ['wL1', 'wL2'], wRm: ['wR1'], wRt: ['wR1', 'wR2'], ftL: ['legL'], ftR: ['legR'] },
  serpent: { h0: ['lift', 'head'], h1: ['lift'], s3: ['x', 'y'], tt: ['amp', 'phase'] },
  blob: { top: ['wob', 'tsy'], core: ['x', 'y'], left: ['sideL'], right: ['sideR'], base: ['lean'] }
};
const MIRROR_PAIRS = [['uarmL', 'uarmR'], ['farmL', 'farmR'], ['fLx', 'fRx'], ['fLy', 'fRy'], ['toeL', 'toeR'], ['footL', 'footR'], ['wL1', 'wR1'], ['wL2', 'wR2'], ['legL', 'legR'], ['sideL', 'sideR'], ['fnX', 'ffX'], ['fnY', 'ffY'], ['hnX', 'hfX'], ['hnY', 'hfY']];

/* ---------- custom moves ---------- */
var CUSTOM = { list: [] };     // var, not const: the one-file build may ask for it before this line runs; { id, name, key, type, dur, loop, keys: [{t, ease, pose}], events: [{t, type, at}] }
var TOUCH = {};                // `${type}.${animId}.${variant}` -> { blend, keys: [{t, d: {channel: delta}}] }
const touchKey = A => `${BT ? BT.id : 'humanoid'}.${A.id}.${A.variant || ''}`;
const EDIT_EASES = [['io', 'Smooth'], ['out', 'Ease out'], ['in', 'Ease in'], ['lin', 'Linear'], ['snap', 'Snap'], ['back', 'Overshoot'], ['hold', 'Hold']];

function customPoseAt(c, t) {
  const keys = c.keys; const P = BODY[c.type].p0(); if (!keys.length) return P;
  const chans = Object.keys(channelsFor(c.type));
  const val = (k, key) => key.pose[k] != null ? key.pose[k] : P[k];
  if (keys.length === 1 || t <= keys[0].t && !c.loop) { for (const k of chans) P[k] = val(k, keys[0]); return P; }
  let a, b, u, ease;
  const last = keys[keys.length - 1];
  if (t >= last.t) {
    if (c.loop) { a = last; b = keys[0]; const span = c.dur - last.t + keys[0].t; u = span > 0 ? (t - last.t) / span : 1; ease = keys[0].ease; }
    else { for (const k of chans) P[k] = val(k, last); return P; }
  } else if (t < keys[0].t) { a = last; b = keys[0]; const span = c.dur - last.t + keys[0].t; u = span > 0 ? (t + c.dur - last.t) / span : 1; ease = keys[0].ease; }
  else { let i = 1; while (i < keys.length && keys[i].t < t) i++; a = keys[i - 1]; b = keys[i]; u = (t - a.t) / ((b.t - a.t) || 1); ease = b.ease; }
  const e = (Ease[ease || 'io'] || Ease.io)(clamp(u, 0, 1));
  for (const k of chans) { const va = val(k, a), vb = val(k, b); P[k] = CHANNELS_KIND(c.type, k) === 'flag' ? (e < 0.5 ? va : vb) : va + (vb - va) * e; }
  return P;
}
const CHANNELS_KIND = (type, k) => (channelsFor(type)[k] || [])[1];
function customDef(c) {
  const rest = BODY[c.type].p0();
  return {
    id: c.id, name: c.name, key: c.key || '', dur: c.dur, loop: !!c.loop, types: [c.type], custom: c, events: (c.events || []).map(e => ({ ...e })),
    trailBones: c.trailBones || (BODY[c.type].bones.some(b => b.id === 'farmR') ? ['farmL', 'farmR'] : null),
    pose(t, I) {
      const P = customPoseAt(c, clamp(t, 0, c.dur));
      if (I !== 1) for (const k in P) { const kind = CHANNELS_KIND(c.type, k); if (kind === 'deg' || kind === 'px') P[k] = rest[k] + (P[k] - rest[k]) * I; else if (kind === 'scale') P[k] = 1 + (P[k] - 1) * I; }
      return P;
    }
  };
}
function customFor(type) { return CUSTOM ? CUSTOM.list.filter(c => c.type === type) : []; }
function newCustomId() { let n = 1; while (CUSTOM.list.some(c => c.id === 'c' + n)) n++; return 'c' + n; }
function freeHotkey() { for (const k of '123456789') if (!Object.values(ANIM).some(A => A.key === k)) return k; return ''; }
function makeCustom(o) {
  const type = BT.id, rest = BODY[type].p0(), chans = Object.keys(channelsFor(type));
  const pose0 = {}; for (const k of chans) pose0[k] = rest[k];
  const c = { id: newCustomId(), name: o.name || 'New move', key: o.key ?? freeHotkey(), type, dur: o.dur || 1, loop: !!o.loop, keys: o.keys || [{ t: 0, ease: 'io', pose: { ...pose0 } }, { t: o.dur || 1, ease: 'io', pose: { ...pose0 } }], events: o.events || [] };
  CUSTOM.list.push(c); return c;
}
/* bake a built-in move into editable keys */
function bakeAnim(A, step = 0.12) {
  const chans = Object.keys(channelsFor(BT.id));
  const dur = A.dur - (A.holds || []).reduce((s2, h) => s2 + h.d, 0);   // without hit-stop holds
  const n = Math.max(2, Math.round(dur / step)); const keys = [];
  for (let i = 0; i <= n; i++) {
    const t = +(dur * i / n).toFixed(3); const P = A.pose(forwardTime(A, t), 1); const pose = {};
    for (const k of chans) if (typeof P[k] === 'number') pose[k] = +P[k].toFixed(3);
    keys.push({ t, ease: 'io', pose });
  }
  if (A.loop) keys.pop();
  return makeCustom({ name: `${A.name}${A.variantName ? ' ' + A.variantName : ''} copy`, key: '', dur: +dur.toFixed(3), loop: A.loop, keys, events: A.events.map(e => ({ ...e, t: +baseTime(A, e.t).toFixed(3) })) });
}
const baseTime = (A, t) => A.timeMap ? A.timeMap(t) : t;
function forwardTime(A, tb) { if (!A.holds) return tb; let off = 0; for (const h of A.holds) if (h.t < tb) off += h.d; return tb + off; }

/* ---------- touch-ups: small pose fixes that blend in and out around a frame ---------- */
function touchOffset(T, t) {
  const ks = T.keys, bl = Math.max(0.02, T.blend ?? 0.12), out = {}; if (!ks.length) return out;
  const add = (d, w) => { if (w > 0) for (const k in d) out[k] = (out[k] || 0) + d[k] * w; };
  const fall = x => { const u = 1 - Math.abs(x) / bl; return u <= 0 ? 0 : smooth(u); };
  if (t <= ks[0].t) { add(ks[0].d, fall(ks[0].t - t)); return out; }
  const n = ks.length - 1; if (t >= ks[n].t) { add(ks[n].d, fall(t - ks[n].t)); return out; }
  let i = 0; while (ks[i + 1].t < t) i++;
  const a = ks[i], b = ks[i + 1];
  if (b.t - a.t <= 2 * bl) { const u = smooth((t - a.t) / ((b.t - a.t) || 1)); add(a.d, 1 - u); add(b.d, u); }
  else { add(a.d, fall(t - a.t)); add(b.d, fall(b.t - t)); }
  return out;
}
function applyTouchUps(A) {
  if (!TOUCH) return A; const T = TOUCH[touchKey(A)]; if (!T || !T.keys.length) return A;
  const inner = A.pose;
  return Object.assign({}, A, { touched: T, pose(t, I) { const P = inner(t, I); const off = touchOffset(T, t); for (const k in off) P[k] = (P[k] ?? 0) + off[k]; return P; } });
}
function saveCustomLocal() { if (window.sparringOnly) return; try { localStorage.setItem('sprite-puppeteer:custom', JSON.stringify({ custom: CUSTOM.list, touch: TOUCH })); } catch (e) { } }
try { const s = JSON.parse(localStorage.getItem('sprite-puppeteer:custom') || 'null'); if (s) { if (Array.isArray(s.custom)) CUSTOM.list = s.custom; if (s.touch) Object.assign(TOUCH, s.touch); } } catch (e) { }
