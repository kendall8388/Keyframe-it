// PixelForge's worker: holds the source frames and runs the conversion off the page's thread.
import { run } from './core/pipeline.js';
import { detectScale } from './core/resample.js';

let frames = [];
const cache = new Map();

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'frames') { frames = m.frames; cache.clear(); return; }
  if (m.type === 'detect') { self.postMessage({ type: 'detect', id: m.id, scale: frames[m.index || 0] ? detectScale(frames[m.index || 0]) : 1 }); return; }
  if (m.type !== 'run') return;
  try {
    let last = 0;
    const r = run(frames, m.settings, {
      animated: m.animated, cache,
      onProgress: (done, total, stage) => {
        const now = Date.now();
        if (now - last > 120) { last = now; self.postMessage({ type: 'progress', id: m.id, done, total, stage }); }
      },
    });
    self.postMessage({ type: 'result', id: m.id, ...r }, r.frames.map((f) => f.idx.buffer));
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: err && err.message ? err.message : String(err) });
  }
};
