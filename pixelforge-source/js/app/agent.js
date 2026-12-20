// window.pixelforge: PixelForge for AI agents (and scripts). An agent that can run JavaScript in
// the page (Claude in Chrome, Claude Cowork, ChatGPT agent, Playwright…) loads a picture, tries
// settings, LOOKS at each result as a PNG and exports, without clicking through the panels.
// Everything returns plain JSON or data URLs; every call that changes the result waits for it.

const HELP = `PixelForge agent API (window.pixelforge). All calls are async unless noted.
  ready()                         wait until the page is ready; returns getState()
  help()                          this text (sync)
  getState()                      what's open, sizes, palette, settings, last error (sync)
  loadImage(src, {name})          a picture: URL, data URL, Blob or File. GIFs load all frames.
  loadFrames([src…], {name, fps}) frames of one animation, in order
  loadSheet(src, {cols, rows, count, json, name, fps})  a sprite sheet: an even grid, or its Aseprite/TexturePacker JSON (object or URL)
  setSettings(partial)            change settings (deep merge); returns the result summary
  applyLook(id)                   a starting look: ${'${LOOKS}'}
  getPalette() (sync)             the result's colours as hex
  setPalette(list | presetId)     use exactly these colours (['#1a1c2c', …]) or a preset palette by id
  renderPreview({frame, scale, compare})  PNG data URL of a frame; compare: true puts the original on the left
  renderContactSheet({max, scale})        PNG data URL of up to max frames in a grid, numbered
  paint([{x, y, color}], {frame}) touch up pixels: color '#rrggbb', null to erase, 'auto' to restore
  setFrame(i) / play() / pause()
  exportFile(kind, {download})    kind: png | gif | sheet | zip | palette; returns { name, size, dataUrl? (≤2 MB) }
  sendToPuppeteer()               open the result in Sprite Puppeteer (this tab): an animation as sheets, a still to rig
  editFrame({index, delay, x, y, duplicate, to}) zero-based, delay in ms, offsets in result pixels
  saveProject()                   save the open project in this browser
  settingsCode() (sync) / useSettingsCode(code)

Settings (defaults in brackets):
  size: { width [64] 4–1024, height, lock [true] (height follows the picture), fit fit|crop|stretch (lock false), pad [0] 0–16 }
  resample: dominant [crisp, keeps each cell's main colour] | area [soft average] | nearest [already pixel art]
  lines [1] 0–3: how hard thin dark lines fight to survive (dominant only)
  prep: { brightness, contrast, saturation [-1–1, 0], hue [-180–180], smooth [0] 0–3 (flattens photo noise) }
  background: { mode off|auto|color, color '#rrggbb' (color mode), tol [0.07] 0.01–0.25 }
  alpha [128]: edge alpha threshold
  palette: { mode auto|fit|fixed|custom, count [16] 2–256 (auto, fit), id (fit, fixed), custom ['#hex'…], locked ['#hex'…] (always kept), accents [true] }
  dither: { style none|checker|bayer2|bayer4|bayer8|fs|atkinson, amount 0–1, smoothOnly (gradients only) }
  cleanup: { strays [true], silhouette [true] }
  outline: { style none|outside|inside|selout, corners, color null (darkest) | '#hex' }
  animation: { stable [0.03] 0–0.1: pixels that barely change keep their colour (less flicker) }
Tips: start with applyLook('clean') or 'outlined', set size.width to the sprite size you want, render a preview,
then adjust one thing at a time. fs/atkinson dithers shimmer in animations; use bayer4 or checker there.`;

export function initAgent(api) {
  const { S } = api;
  const toDataUrl = async (canvas) => {
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/png' }) : await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return blobToDataUrl(blob);
  };
  const blobToDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const toFile = async (src, name = 'picture.png') => {
    if (src instanceof File) return src;
    if (src instanceof Blob) return new File([src], name, { type: src.type || 'image/png' });
    const res = await fetch(String(src));
    if (!res.ok) throw new Error(`Could not fetch ${String(src).slice(0, 80)} (${res.status})`);
    const blob = await res.blob();
    const guess = String(src).startsWith('data:') ? name : decodeURIComponent(String(src).split(/[?#]/)[0].split('/').pop() || name);
    return new File([blob], /\.[a-z0-9]+$/i.test(guess) ? guess : `${guess}.${(blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: blob.type });
  };
  const summary = () => {
    const st = pf.getState();
    return { ok: !st.lastError, error: st.lastError || undefined, resultSize: st.resultSize, colors: st.palette.length, palette: st.palette };
  };
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const merge = (a, b) => {
    for (const [k, v] of Object.entries(b || {})) {
      if (['__proto__','constructor','prototype'].includes(k)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], v);
      else a[k] = v;
    }
    return a;
  };

  const pf = {
    version: 1,
    async ready() { await api.startup(); await api.settled(); return pf.getState(); },
    async saveProject() { if (!S.doc || !await api.saveProject()) throw Error('Could not save the picture'); return {ok:true} },
    async editFrame(args) { await api.editFrame(args); return pf.getState(); },
    help() { return HELP.replace('${LOOKS}', api.LOOKS.map((l) => l.id).join(', ')) + `\nPalettes: ${api.PALETTES.map((p) => `${p.id} (${p.colors.length})`).join(', ')}`; },
    getState() {
      const d = S.doc, r = S.result;
      return {
        open: !!d, name: d ? d.name : null, kind: d ? d.kind : null, frames: d ? d.frames.length : 0, frame: S.cur,
        sourceSize: d ? [d.frames[S.cur].w, d.frames[S.cur].h] : null,
        resultSize: r && r.frames[S.cur] ? [r.frames[S.cur].w, r.frames[S.cur].h] : null,
        palette: r ? r.palette.map(hex) : [], fps: d ? d.fps : null,
        delays: d ? d.frames.map(f=>f.delay || Math.round(1000/d.fps)) : [],
        tags: d ? d.tags.map((t) => ({ ...t })) : [], settings: JSON.parse(JSON.stringify(S.settings)), look: S.look,
        touchedFrames: api.touchedFrames(), busy: S.running || S.pending, lastError: S.lastError || null,
      };
    },
    async loadImage(src, { name } = {}) {
      const f = await toFile(src, name ? `${name}.png` : 'picture.png');
      if (!(await api.openFiles([f]))) throw new Error('The replacement was not opened. Your current project is still here.');
      if (name && S.doc) S.doc.name = name;
      await api.settled();
      document.getElementById('sliceDlg').open && document.getElementById('sliceDlg').close('cancel');
      return pf.getState();
    },
    async loadFrames(srcs, { name, fps } = {}) {
      const files = [];
      for (let i = 0; i < srcs.length; i++) files.push(await toFile(srcs[i], `frame_${String(i).padStart(3, '0')}.png`));
      if (!(await api.openFiles(files, { keepOrder: true }))) throw new Error('The replacement was not opened. Your current project is still here.');
      if (S.doc) {
        if (name) S.doc.name = name;
        if (fps) S.doc.fps = fps;
        if (S.doc.frames.length > 1 && S.doc.kind !== 'animation') { S.doc.kind = 'animation'; S.docVer++; api.run(); }
        api.showUI();
      }
      await api.settled();
      return pf.getState();
    },
    async loadSheet(src, { cols, rows, count = 0, json = null, name, fps } = {}) {
      const img = await toFile(src, `${name || 'sheet'}.png`);
      if (json) {
        const data = typeof json === 'string' ? await (await fetch(json)).json() : json;
        const jf = new File([JSON.stringify(data)], img.name.replace(/\.[a-z0-9]+$/i, '.json'), { type: 'application/json' });
        if (!(await api.openFiles([img, jf]))) throw new Error('The replacement was not opened. Your current project is still here.');
      } else {
        const { decodeImage, sliceGrid, guessGrid } = await import('./io.js');
        const full = await decodeImage(img);
        const g = cols && rows ? { cols, rows } : guessGrid(full);
        const frames = sliceGrid(full, g.cols, g.rows, count);
        if (!frames.length) throw new Error('That sheet has no frames with anything in them');
        await api.setDoc({ name: name || 'sheet', kind: frames.length > 1 ? 'animation' : 'image', frames, tags: [], groups: [], fps: fps || 12, from: '' });
      }
      if (S.doc) { if (name) S.doc.name = name; if (fps) S.doc.fps = fps; }
      await api.settled();
      return pf.getState();
    },
    async setSettings(partial) {
      api.change((s) => merge(s, partial), 'agent');
      await api.settled();
      return summary();
    },
    async applyLook(id) {
      const L = api.LOOKS.find((l) => l.id === id);
      if (!L) throw new Error(`No look "${id}". Looks: ${api.LOOKS.map((l) => l.id).join(', ')}`);
      S.look = id;
      api.change((s) => Object.assign(s, api.applyLook(s, L)), 'look');
      await api.settled();
      return summary();
    },
    getPalette() { return S.result ? S.result.palette.map(hex) : []; },
    async setPalette(list) {
      if (typeof list === 'string') {
        if (!api.PALETTES.some((p) => p.id === list)) throw new Error(`No palette "${list}". Palettes: ${api.PALETTES.map((p) => p.id).join(', ')}`);
        return pf.setSettings({ palette: { mode: 'fixed', id: list } });
      }
      return pf.setSettings({ palette: { mode: 'custom', custom: list.slice() } });
    },
    async renderPreview({ frame = S.cur, scale = 0, compare = false } = {}) {
      await api.settled();
      const f = api.finalFrame(frame);
      if (!f) throw new Error('Nothing is open (loadImage first)');
      const k = scale || Math.max(1, Math.min(16, Math.floor(384 / Math.max(f.w, f.h))));
      const res = api.frameCanvas(f, S.result.palette, k);
      if (!compare) return toDataUrl(res);
      const keep = S.cur;
      S.cur = frame;
      const info = api.frameInfo();
      S.cur = keep;
      const c = document.createElement('canvas');
      c.width = f.w * k * 2 + 8; c.height = f.h * k;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      const s = info.srcRect, d = info.dstRect;
      x.drawImage(info.src, s.sx, s.sy, s.sw, s.sh, d.x * k, d.y * k, d.w * k, d.h * k);
      x.drawImage(res, f.w * k + 8, 0);
      return toDataUrl(c);
    },
    async renderContactSheet({ max = 16, scale = 0 } = {}) {
      await api.settled();
      const frames = api.finalFrames();
      if (!frames.length) throw new Error('Nothing is open');
      const step = Math.max(1, Math.ceil(frames.length / max)), pick = [];
      for (let i = 0; i < frames.length && pick.length < max; i += step) pick.push(i);
      const cw = Math.max(...pick.map((i) => frames[i].w)), ch = Math.max(...pick.map((i) => frames[i].h));
      const k = scale || Math.max(1, Math.min(8, Math.floor(160 / Math.max(cw, ch))));
      const cols = Math.ceil(Math.sqrt(pick.length));
      const c = document.createElement('canvas');
      c.width = cols * (cw * k + 4); c.height = Math.ceil(pick.length / cols) * (ch * k + 16);
      const x = c.getContext('2d');
      x.fillStyle = '#c8c6d0'; x.fillRect(0, 0, c.width, c.height);
      x.font = '11px monospace'; x.fillStyle = '#222';
      pick.forEach((i, n) => {
        const col = n % cols, row = (n / cols) | 0;
        x.drawImage(api.frameCanvas(frames[i], S.result.palette, k), col * (cw * k + 4), row * (ch * k + 16) + 14);
        x.fillText(`#${i}`, col * (cw * k + 4) + 2, row * (ch * k + 16) + 11);
      });
      return toDataUrl(c);
    },
    async paint(pixels, { frame = S.cur } = {}) {
      await api.settled();
      const painted = api.paintPixels(frame, pixels);
      api.setFrame(frame);
      return { painted };
    },
    setFrame(i) { api.setFrame(i); return S.cur; },
    play() { api.play(); },
    pause() { api.stopPlay(); },
    async exportFile(kind = 'png', { download = true, embed = false } = {}) {
      const r = await api.exportFile(kind);
      if (download) {
        const { download: dl } = await import('./exporter.js');
        dl(r.blob, r.name);
        if (r.json) dl(r.json, r.jsonName);
      }
      return { name: r.name, size: r.blob.size, type: r.blob.type, dataUrl: r.blob.size <= (embed ? 64e6 : 2e6) ? await blobToDataUrl(r.blob) : undefined, json: r.json ? JSON.parse(await r.json.text()) : undefined };
    },
    async sendToPuppeteer() { return api.sendToPuppeteer({ sameTab: true }); },
    settingsCode() { return api.settingsCode(); },
    async useSettingsCode(code) { const s = api.readCode(code); api.change((x) => Object.assign(x, s), 'code'); await api.settled(); return summary(); },
  };
  window.pixelforge = pf;
}
