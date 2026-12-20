// The stage: draws the result (and the original, to compare) at whole-pixel zooms, pans and zooms,
// and turns pointer input into pixel coordinates for the touch-up tools.
import { touchGestures } from './touch.js';
const ZOOMS = [0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128];
const GAP = 24;  // device px between the two panes of "side by side"

export class Viewer {
  /** hooks: { frame() → { W, H, res, src, srcRect, dstRect } | null, tool() → name,
   *          paint(phase, x, y, event) (result pixel coords), pick(x, y), hover(x, y | null), changed() } */
  constructor(stage, canvas, hooks) {
    Object.assign(this, { stage, canvas, hooks, ctx: canvas.getContext('2d'), z: 4, ox: 0, oy: 0, mode: 'result', grid: false, bg: 'check', split: 0.5, dims: null });
    this.dpr = 1;
    new ResizeObserver(() => this.resize()).observe(stage);
    this.bind();
    this.resize();
  }

  resize() {
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const w = Math.max(1, Math.round(this.stage.clientWidth * dpr)), h = Math.max(1, Math.round(this.stage.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h || this.dpr !== dpr) {
      const cx = this.canvas.width / 2, cy = this.canvas.height / 2;
      this.canvas.width = w; this.canvas.height = h;
      if (this.dims) { this.ox += w / 2 - cx; this.oy += h / 2 - cy; }
      this.dpr = dpr;
    }
    this.draw();
  }

  /** total width in output px of what's shown (two panes side by side) */
  span(W) { return this.mode === 'side' ? W * 2 : W; }

  fit() {
    const f = this.hooks.frame();
    if (!f) return;
    const cw = this.canvas.width, ch = this.canvas.height;
    const gap = this.mode === 'side' ? GAP : 0;
    const k = Math.min((cw * 0.9 - gap) / this.span(f.W), ch * 0.88 / f.H);
    this.z = k >= 1 ? Math.floor(k) : ZOOMS.filter((z) => z <= k).pop() || ZOOMS[0];
    const tw = this.span(f.W) * this.z + gap;
    this.ox = Math.round((cw - tw) / 2); this.oy = Math.round((ch - f.H * this.z) / 2);
    this.dims = [f.W, f.H];
    this.draw();
    this.hooks.changed?.();
  }

  /** fit when the result's size changed (a new picture, a new width), else keep the view */
  refit() {
    const f = this.hooks.frame();
    if (!f) { this.dims = null; this.draw(); return; }
    if (!this.dims || this.dims[0] !== f.W || this.dims[1] !== f.H) this.fit(); else this.draw();
  }

  zoomTo(z, cx = this.canvas.width / 2, cy = this.canvas.height / 2) {
    z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z));
    const k = z / this.z;
    this.ox = Math.round(cx - (cx - this.ox) * k); this.oy = Math.round(cy - (cy - this.oy) * k);
    this.z = z;
    this.draw();
    this.hooks.changed?.();
  }
  zoomStep(dir, cx, cy) {
    const next = dir > 0 ? ZOOMS.find((z) => z > this.z + 1e-6) : [...ZOOMS].reverse().find((z) => z < this.z - 1e-6);
    if (next) this.zoomTo(next, cx, cy);
  }
  /** zoom in CSS percent (what the label shows) */
  percent() { return Math.round(this.z / this.dpr * 100); }

  /** left edge (device px) of the result pane */
  resX(W) { return this.mode === 'side' ? this.ox + W * this.z + GAP : this.ox; }

  toPixel(ev) {
    const f = this.hooks.frame();
    if (!f) return null;
    const r = this.canvas.getBoundingClientRect();
    const mx = (ev.clientX - r.left) * this.dpr, my = (ev.clientY - r.top) * this.dpr;
    const x = Math.floor((mx - this.resX(f.W)) / this.z), y = Math.floor((my - this.oy) / this.z);
    return { x, y, inside: x >= 0 && y >= 0 && x < f.W && y < f.H, mx, my };
  }

  bind() {
    const c = this.canvas;
    let drag = null, space = false;
    const typing = (e) => /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
    // Space pans; keep it from also pressing whichever button has focus
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !typing(e) && !(e.target.closest && e.target.closest('dialog'))) { e.preventDefault(); if (!space) { space = true; this.stage.classList.add('panning'); } } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { if (!typing(e) && space) e.preventDefault(); space = false; this.stage.classList.remove('panning'); } });
    window.addEventListener('blur', () => { space = false; this.stage.classList.remove('panning'); });
    this.spaceDown = () => space;
    c.addEventListener('pointerdown', (e) => {
      const f = this.hooks.frame();
      if (!f) return;
      c.setPointerCapture(e.pointerId);
      const p = this.toPixel(e);
      const tool = this.hooks.tool();
      const divX = this.ox + f.W * this.z * this.split;
      if (this.mode === 'split' && Math.abs(p.mx - divX) < 10 * this.dpr && !space && e.button === 0) { drag = { kind: 'split' }; return; }
      if (space || e.button === 1 || tool === 'move' || this.mode === 'source') {
        drag = { kind: 'pan', x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy };
        this.stage.classList.add('panning');
        return;
      }
      if (e.button === 2) { if (p.inside) this.hooks.pick(p.x, p.y); return; }
      drag = { kind: 'paint' };
      this.hooks.paint('down', p.x, p.y, e);
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.toPixel(e);
      if (p) this.hooks.hover(p.inside ? p.x : null, p.inside ? p.y : null);
      if (!drag) return;
      if (drag.kind === 'pan') {
        this.ox = drag.ox + Math.round((e.clientX - drag.x) * this.dpr); this.oy = drag.oy + Math.round((e.clientY - drag.y) * this.dpr);
        this.draw();
      } else if (drag.kind === 'split') {
        const f = this.hooks.frame();
        this.split = Math.max(0, Math.min(1, (p.mx - this.ox) / (f.W * this.z)));
        this.draw();
      } else this.hooks.paint('move', p.x, p.y, e);
    });
    const end = (e) => {
      if (drag && drag.kind === 'paint') { const p = this.toPixel(e); this.hooks.paint('up', p ? p.x : -1, p ? p.y : -1, e); }
      if (drag && drag.kind === 'pan' && !space) this.stage.classList.remove('panning');
      drag = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => this.hooks.hover(null, null));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    // two fingers: pan, and pinch to step the zoom (one finger keeps the tools)
    let pinch = null;
    touchGestures(c, {
      start: (g) => { pinch = { ...g, ox: this.ox, oy: this.oy }; },
      move: (g) => {
        if (!pinch || !this.hooks.frame()) return;
        const ratio = g.d / pinch.d;
        if (ratio > 1.3 || ratio < 1 / 1.3) {
          const r = c.getBoundingClientRect();
          this.zoomStep(ratio > 1 ? 1 : -1, (g.x - r.left) * this.dpr, (g.y - r.top) * this.dpr);
          pinch = { ...g, ox: this.ox, oy: this.oy };
          return;
        }
        this.ox = pinch.ox + Math.round((g.x - pinch.x) * this.dpr); this.oy = pinch.oy + Math.round((g.y - pinch.y) * this.dpr);
        this.draw();
      },
      end: () => { pinch = null; this.hooks.changed?.(); },
    });
    c.addEventListener('wheel', (e) => {
      if (!this.hooks.frame()) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const cx = (e.clientX - r.left) * this.dpr, cy = (e.clientY - r.top) * this.dpr;
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) { this.ox -= Math.round(e.deltaX * this.dpr); this.draw(); return; }
      this.zoomStep(e.deltaY < 0 ? 1 : -1, cx, cy);
    }, { passive: false });
  }

  colors() {
    const cs = getComputedStyle(this.stage);
    const v = (n) => cs.getPropertyValue(n).trim();
    return { stage: v('--stage') || '#0c0b10', a: v('--check-a') || '#1a1920', b: v('--check-b') || '#23222b', ink: v('--stage-ink') || '#aaa', accent: v('--accent') || '#f0679e' };
  }

  paneBg(x, y, w, h, col) {
    const ctx = this.ctx;
    if (this.bg === 'dark' || this.bg === 'light') { ctx.fillStyle = this.bg === 'dark' ? '#14131a' : '#f2f1f6'; ctx.fillRect(x, y, w, h); return; }
    const s = Math.max(4, Math.round(8 * this.dpr)), key = `${col.a}|${col.b}|${s}`;
    if (this.patKey !== key) {
      const p = document.createElement('canvas');
      p.width = p.height = s * 2;
      const px = p.getContext('2d');
      px.fillStyle = col.a; px.fillRect(0, 0, s * 2, s * 2);
      px.fillStyle = col.b; px.fillRect(s, 0, s, s); px.fillRect(0, s, s, s);
      this.pat = ctx.createPattern(p, 'repeat'); this.patKey = key;
    }
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = this.pat; ctx.fillRect(0, 0, w, h); ctx.restore();
  }

  draw() {
    const ctx = this.ctx, cw = this.canvas.width, ch = this.canvas.height;
    const col = this.colors();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = col.stage; ctx.fillRect(0, 0, cw, ch);
    const f = this.hooks.frame();
    if (!f) return;
    const { W, H } = f, z = this.z, w = W * z, h = H * z, y = this.oy;
    const drawRes = (x) => {
      if (!f.res) return;
      ctx.imageSmoothingEnabled = false;
      if (f.ghosts?.length) {
        ctx.save(); ctx.globalAlpha=.32;
        for (const ghost of f.ghosts) if (ghost) ctx.drawImage(ghost,x,y,w,h);
        ctx.restore();
      }
      ctx.drawImage(f.res, x, y, w, h);
    };
    const drawSrc = (x) => {
      if (!f.src) return;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const s = f.srcRect, d = f.dstRect;
      ctx.drawImage(f.src, s.sx, s.sy, s.sw, s.sh, x + d.x * z, y + d.y * z, d.w * z, d.h * z);
    };
    if (this.mode === 'side') {
      const rx = this.resX(W);
      this.paneBg(this.ox, y, w, h, col); drawSrc(this.ox);
      this.paneBg(rx, y, w, h, col); drawRes(rx);
      this.gridLines(rx, y, W, H, col);
      this.frameLine(this.ox, y, w, h, col); this.frameLine(rx, y, w, h, col);
    } else {
      this.paneBg(this.ox, y, w, h, col);
      if (this.mode === 'source') drawSrc(this.ox);
      else if (this.mode === 'split') {
        const sx = Math.round(this.ox + w * this.split);
        ctx.save(); ctx.beginPath(); ctx.rect(this.ox, y, sx - this.ox, h); ctx.clip(); drawSrc(this.ox); ctx.restore();
        ctx.save(); ctx.beginPath(); ctx.rect(sx, y, this.ox + w - sx, h); ctx.clip(); drawRes(this.ox); this.gridLines(this.ox, y, W, H, col); ctx.restore();
        ctx.fillStyle = col.accent; ctx.fillRect(sx - Math.round(this.dpr), y - 6 * this.dpr, Math.max(2, Math.round(2 * this.dpr)), h + 12 * this.dpr);
        ctx.beginPath(); ctx.arc(sx, y + h / 2, 7 * this.dpr, 0, Math.PI * 2); ctx.fill();
      } else { drawRes(this.ox); this.gridLines(this.ox, y, W, H, col); }
      this.frameLine(this.ox, y, w, h, col);
    }
  }

  gridLines(x0, y0, W, H, col) {
    if (!this.grid || this.z < 6) return;
    const ctx = this.ctx, z = this.z;
    ctx.save();
    ctx.globalAlpha = 0.22; ctx.fillStyle = col.ink;
    for (let i = 1; i < W; i++) ctx.fillRect(x0 + i * z, y0, 1, H * z);
    for (let j = 1; j < H; j++) ctx.fillRect(x0, y0 + j * z, W * z, 1);
    ctx.restore();
  }
  frameLine(x, y, w, h, col) {
    const ctx = this.ctx;
    ctx.save(); ctx.globalAlpha = 0.35; ctx.strokeStyle = col.ink; ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    ctx.restore();
  }
}
