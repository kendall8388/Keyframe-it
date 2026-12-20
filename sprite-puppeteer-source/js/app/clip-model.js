'use strict';
/* A clip is a sequence of references to source frames. Artwork is never rewritten. */
function frameTime(A, i) { return A.flip?.starts ? A.flip.starts[clamp(i, 0, A.flip.frames - 1)] : i * frameStep(A); }
function frameDuration(A, i) { return A.flip?.durations ? A.flip.durations[clamp(i, 0, A.flip.frames - 1)] / 1000 : frameStep(A); }
function frameAt(A, t) { return A.flip ? flipIndex(A, t) : clamp(Math.floor(t / frameStep(A) + 1e-6), 0, frameCount(A) - 1); }
function frameTimingLabel(A) { if (!A.flip) return `${SET.fps} fps`; const ds = A.flip.durations; return ds.some(ms => Math.abs(ms - ds[0]) > .001) ? 'variable frame timing' : `${+(1000 / ds[0]).toFixed(2)} fps`; }
function syncSheetController(ctl) {
  const A = ctl.anim, dir = flipWant(ctl); if (!A?.flip || !flipCur()?.anims[A.id]) return;
  if (A.flip.camera === FLIP.set && A.flip.direction === dir) return;
  ctl.anim = makeFlipAnim(flipCur(), A.id, FLIP.moves.find(m => m.id === A.id), dir); ctl.lastT = -1e-6;
}
function sourceFrame(A, i) { return A.flip?.sequence ? A.flip.sequence[i] : i; }
function sheetPlan(set, id, row) {
  const a = set.anims[id], L = lookOf(set, id), n = L.dirs[row].length, e = a.edit || {};
  const start = clamp(Number.isInteger(e.start) ? e.start : 0, 0, n - 1), end = clamp(Number.isInteger(e.end) ? e.end : n - 1, start, n - 1);
  let sequence = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const candidate = e.order || L.playbacks?.[row], order = ['forward', 'reverse', 'pingpong', 'pingpong_reverse'].includes(candidate) ? candidate : 'forward';
  if (order === 'reverse' || order === 'pingpong_reverse') sequence.reverse();
  if (order.startsWith('pingpong') && sequence.length > 2) sequence = sequence.concat(sequence.slice(1, -1).reverse());
  // Preserve repeated frame references (including ping-pong) when dragging thumbnails.
  if (Array.isArray(e.sequence) && e.sequence.length === sequence.length &&
      e.sequence.every(i => Number.isInteger(i) && i >= start && i <= end)) sequence = e.sequence.slice();
  const durations = sequence.map(i => { const ms = +(e.holds?.[i] ?? L.durations?.[row]?.[i]); return Number.isFinite(ms) && ms > 0 ? ms : 1000 / (a.fps || FLIP.fps); });
  let total = 0; const starts = durations.map(ms => { const t = total; total += ms / 1000; return t; });
  return { sequence, durations, starts, total, order, start, end, n, row };
}
function applySheetPlan(A, set, id, row) {
  const p = sheetPlan(set, id, row), fps = A.flip.fps, original = A.events;
  Object.assign(A.flip, p, { frames: p.sequence.length }); A.dur = p.total;
  if (typeof set.anims[id].edit?.loop === 'boolean') A.loop = set.anims[id].edit.loop;
  A.events = [];
  for (const e of original) {
    const first = e.f ?? Math.floor(e.t * fps), last = e.fEnd ?? (e.type === 'impact' ? first + 1 : first);
    for (let i = 0; i < p.sequence.length; i++) if (p.sequence[i] >= first && p.sequence[i] <= last) {
      const from = i;
      while (i + 1 < p.sequence.length && p.sequence[i + 1] >= first && p.sequence[i + 1] <= last) i++;
      A.events.push({ ...e, t: p.starts[from] + Math.min(.001, p.durations[from] / 2000), f: from, fEnd: i });
    }
  }
  if (A.flip.proj) {
    const P = A.flip.proj, rel = p.sequence.indexOf(P.rel), back = P.back == null ? -1 : p.sequence.indexOf(P.back);
    if (rel < 0) delete A.flip.proj;
    else { P.sourceRel = P.rel; P.rel = rel; P.back = back > rel ? back : null; }
  }
  return A;
}
function frameEditKey(A, index, dir) {
  const prefix = A.flip ? ['sheet', FLIP.set, FLIP.style, dir || FLIP.dir, A.id] : ['rig', BT.id, VIEWS.cur, A.id, A.variant || ''];
  return JSON.stringify([...prefix, sourceFrame(A, index)]);
}
function frameEdit(A, index, dir) {
  const edits = APP.frameEdits || {}, direct = edits[frameEditKey(A, index, dir)];
  if (direct || !A.flip) return direct;
  const rd = flipResolveLook(flipCur(), A.id, dir || FLIP.dir); if (!rd.mirror) return;
  const data = edits[frameEditKey(A, index, rd.row)]; if (!data) return;
  const mirror = b => [-b[0] - b[2], b[1], b[2], b[3]];
  return { ...data, ...(data.shift ? { shift: [-data.shift[0], data.shift[1]] } : {}), ...(data.hurt ? { hurt: mirror(data.hurt) } : {}), ...(data.hit ? { hit: data.hit.map(mirror) } : {}), ...(data.events ? { events: data.events.map(e => ({ ...e, x: -(e.x || 0) })) } : {}) };
}
function applyAnimationEvents(A, dir) {
  const base = A.events.slice(); A.events = [];
  for (let i = 0; i < frameCount(A); i++) {
    const data = frameEdit(A, i, dir), t = frameTime(A, i), end = t + frameDuration(A, i);
    if (data?.events !== undefined) {
      for (const e of data.events) {
        A.events.push({ ...e, manual: e.manual !== false, t: t + .0001, f: i, fEnd: i, ...(e.type === 'impact' ? { dmg: [16, 26] } : {}) });
        if (e.type === 'throw' && A.flip?.proj) { A.flip.proj.rel = i; A.flip.proj.sourceRel = sourceFrame(A, i); }
      }
    } else A.events.push(...base.filter(e => e.t >= t - 1e-6 && e.t < end - 1e-6));
  }
  if (A.flip?.proj && !A.events.some(e => e.type === 'throw')) delete A.flip.proj;
  if (A.flip?.proj && A.flip.proj.back != null && A.flip.proj.back <= A.flip.proj.rel) A.flip.proj.back = null;
  A.events.sort((a, b) => a.t - b.t); return A;
}
function exportAnimations() {
  if (SET.which === 'all') return ANIMS;
  if (SET.which === 'selected') return ANIMS.filter(A => (SET.selectedMoves || []).includes(A.id));
  return studio.ctl.anim ? [studio.ctl.anim] : [];
}
