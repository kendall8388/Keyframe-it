/* Touch gestures for the stage: a plain script, loaded before zoom.js, which uses it. */
(function () {
  // One finger keeps working the tools; two fingers pan and pinch-zoom the view. The stage's own
  // pointer handlers know nothing about this: a first finger is held back for a moment (so a second
  // finger landing right after makes a gesture, not a stray stroke), then replayed to them.
  function touchGestures(el, g) {
    const pts = new Map();
    let pending = null, timer = 0, gesture = null, locked = false, passing = false, toolId = null;
    const replay = (e, type) => { passing = true; try { el.dispatchEvent(new PointerEvent(type, e)); } finally { passing = false; } };
    const frame = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
    const commit = () => { clearTimeout(timer); const e = pending; pending = null; if (!e) return; toolId = e.pointerId; replay(e, 'pointerdown'); };
    const touch = e => e.pointerType === 'touch' && !passing;
    el.addEventListener('pointerdown', e => {
      if (!touch(e)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, e });
      if (pts.size === 1) {
        locked = false;
        e.stopImmediatePropagation(); e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch {}
        pending = e; timer = setTimeout(commit, 90);
        return;
      }
      e.stopImmediatePropagation(); e.preventDefault();
      if (pts.size !== 2) return;
      if (pending) { clearTimeout(timer); pending = null; }
      else if (toolId !== null) { const t = pts.get(toolId); if (t) replay(t.e, 'pointerup'); }  // finish the stroke where it is
      toolId = null;
      try { el.setPointerCapture(e.pointerId); } catch {}
      gesture = frame();
      g.start(gesture);
    }, true);
    el.addEventListener('pointermove', e => {
      if (!touch(e) || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, e });
      if (gesture) { e.stopImmediatePropagation(); if (pts.size >= 2) g.move(frame(), gesture); return; }
      if (locked) { e.stopImmediatePropagation(); return; }
      if (pending) {
        if (Math.hypot(e.clientX - pending.clientX, e.clientY - pending.clientY) < 6) { e.stopImmediatePropagation(); return; }
        commit();
      }
    }, true);
    const up = e => {
      if (!touch(e) || !pts.delete(e.pointerId)) return;
      if (gesture) {
        e.stopImmediatePropagation();
        if (pts.size < 2) { gesture = null; g.end?.(); locked = pts.size > 0; }
        return;
      }
      if (locked) { e.stopImmediatePropagation(); if (!pts.size) locked = false; return; }
      if (pending && pending.pointerId === e.pointerId) commit();  // a tap: start, then this ends it
      if (toolId === e.pointerId) toolId = null;
    };
    el.addEventListener('pointerup', up, true);
    el.addEventListener('pointercancel', up, true);
  }
  window.touchGestures = touchGestures;
})();
