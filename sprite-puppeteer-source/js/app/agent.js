'use strict';
/* Scripting API for AI agents: window.spritePuppeteer.
   Everything an agent needs to drive the tool without clicking: pick a character and camera, play and inspect
   moves as images, draft keyframed moves, change settings and export. keyframe-mcp (the Keyframe.it MCP
   server) exposes these as puppeteer_* tools; any browser automation can call them directly too.
   Every method is async and returns plain JSON. Failures throw, with a message that says what to do instead.
   Images come back as { dataUrl: 'data:image/png;base64,…' }; files as { artifact: { name, mimeType, dataUrl } }. */
(() => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const need = (ok, msg) => { if (!ok) throw new Error(msg); };
  const r3 = v => Math.round(v * 1000) / 1000;
  const isSheet = () => typeof FLIP === 'object' && FLIP && FLIP.on;
  const touched = () => { PROJ.dirty = true; };
  /* wait until a character is loaded and nothing is mid-load */
  async function settle() {
    need(!EXPORT_JOB, 'An export is running. Wait for it to finish or cancel it first.');
    for (let i = 0; i < 1200 && (!APP.S || PROJ.busy || (typeof FLIP === 'object' && FLIP.busy)); i++) await wait(50);
    need(APP.S, 'No character is loaded yet. Try loadSample("orc") or loadImage(dataUrl).');
  }
  function findMove(id) {
    if (id == null || id === '') return studio.ctl.anim;
    const s = String(id).toLowerCase();
    const A = ANIM[id] || ANIMS.find(a => a.id.toLowerCase() === s || a.name.toLowerCase() === s);
    need(A, `Unknown move "${id}". This character's moves: ${ANIMS.map(a => a.id).join(', ')}.`);
    return A;
  }
  const customIds = () => new Set((CUSTOM.list || []).map(c => c.id));
  function moveInfo(A) {
    const b = A.base || A, o = { id: A.id, name: A.name, key: A.key || null, loop: !!A.loop, dur: r3(A.dur), frames: frameCount(A), group: A.group || null };
    if (customIds().has(A.id)) o.custom = true;
    if (b.variants) { o.style = A.variant; o.styles = b.variants.map(v => ({ id: v.id, name: v.name })); }
    if (A.events && A.events.length) o.events = [...new Set(A.events.map(e => e.type))];
    return o;
  }
  function settingsNow() {
    return { bg: SET.bg, fps: SET.fps, scale: SET.scale, speed: SET.speed, intensity: SET.I, glow: SET.glow, fx: SET.fx, smear: SET.smear, stepped: SET.stepped,
      bones: SET.bones, exportFx: SET.expFx, format: SET.format, which: SET.which, dirs: SET.dirs, outline: SET.outline, rotsprite: SET.rotsprite, facing: SET.face, arena: SET.arena };
  }
  function state() {
    const A = studio.ctl.anim, S = APP.S;
    return {
      ok: true, character: PROJ.name || (S && S.name) || APP.baseName, kind: isSheet() ? 'sprite-sheet' : 'rigged', body: BT.id, mode: APP.mode,
      project: { id: PROJ.id, saved: !!PROJ.id && PROJ.ok && PROJ.savedAt > 0, dirty: !!PROJ.dirty, sample: !PROJ.id },
      size: S ? { w: S.body.w, h: S.body.h } : null,
      move: A ? { id: A.id, name: A.name, playing: !!studio.playing, time: r3(studio.t), dur: r3(A.dur) } : null,
      moves: ANIMS.map(moveInfo),
      camera: isSheet() ? { set: FLIP.set, dir: FLIP.dir, style: FLIP.style, styles: FLIP.styles.slice(), sets: Object.values(FLIP.sets).map(s => ({ id: s.id, label: s.label, dirs: s.dirs.slice() })) } : null,
      views: isSheet() ? null : { current: VIEWS.cur, available: Object.keys(VIEWS.list).length ? Object.keys(VIEWS.list) : [VIEWS.cur] },
      settings: settingsNow(),
      canCreateMoves: !isSheet(), canExportSpine: !isSheet(),
    };
  }

  /* settings go through the page's own controls, so the panel, saving and every side effect stay in step */
  const CONTROLS = {
    bg: ['selBg', 'select'], fps: ['selFps', 'select'], scale: ['selScale', 'select'], dirs: ['selDirs', 'select'], format: ['selFormat', 'select'],
    outline: ['selOutline', 'select'], rotsprite: ['selRot', 'select'], speed: ['sSpeed', 'slider'], intensity: ['sInt', 'slider'], glow: ['sGlow', 'slider'],
    hitStop: ['sHit', 'slider'], overshoot: ['sOver', 'slider'], follow: ['sFollow', 'slider'], stepped: ['cStep', 'check'], smear: ['cSmear', 'check'],
    fx: ['cFx', 'check'], bones: ['cBones', 'check'], exportFx: ['cExpFx', 'check'], dummy: ['cDummy', 'check'], which: ['segWhich', 'seg'], facing: ['segFace', 'seg'],
  };
  function setControl(key, value) {
    const c = CONTROLS[key]; need(c, `Unknown setting "${key}". Settings: ${Object.keys(CONTROLS).join(', ')}.`);
    const el = $(c[0]); need(el, `The ${key} control is missing.`);
    if (c[1] === 'select') {
      const opts = [...el.options].map(o => o.value); need(opts.includes(String(value)), `${key} must be one of ${opts.join(', ')}.`);
      el.value = String(value); el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (c[1] === 'slider') {
      const v = +value; need(Number.isFinite(v), `${key} must be a number.`);
      el.value = String(clamp(v, +el.min, +el.max)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (c[1] === 'check') {
      el.checked = !!value; el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const b = el.querySelector(`button[data-v="${CSS.escape(String(value))}"]`);
      need(b, `${key} must be one of ${[...el.querySelectorAll('button')].map(x => x.dataset.v).join(', ')}.`); b.click();
    }
  }

  /* a rendered strip of one move: every frame, plus the box that holds them all */
  function renderMove(A, pad) {
    const s = renderAnimFrames(A, { fx: SET.expFx });
    return { s, box: unionBox([s], pad == null ? Math.round(6 * U) : pad) };
  }
  const png = c => c.toDataURL('image/png');
  function frameCanvas(s, f, box, scale, background) {
    const bgc = background && SET.bg !== 'checker' ? buildBackdrop(SET.bg, s.W, s.H, s.ground) : null;
    return cropScaled(f.rgba, s.W, box, scale, bgc, [0, 0]);
  }
  function checkerFill(x, w, h, cell) {
    for (let y = 0; y < h; y += cell) for (let i = 0; i < w; i += cell) { x.fillStyle = ((i / cell + y / cell) & 1) ? '#2A2C31' : '#34373E'; x.fillRect(i, y, cell, cell); }
  }
  const blobToDataUrl = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  /* the page's CSP blocks fetch() of data: URLs, so decode by hand */
  function dataUrlToFile(dataUrl, name) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(dataUrl)); need(m, 'Pass the image as a data: URL (data:image/png;base64,…).');
    const bytes = m[2] ? Uint8Array.from(atob(m[3]), ch => ch.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]));
    return new File([bytes], name, { type: m[1] || 'application/octet-stream' });
  }
  /* exports normally end in a download; while an agent asks for one, offerFile hands the file back here instead */
  async function capture(run) {
    let got = null; window.__spCapture = (name, blob, detail) => { got = { name, blob, detail }; };
    try { await run(); } finally { window.__spCapture = null; }
    return got;
  }

  const api = {
    /* ---------- discovery ---------- */
    async help() {
      return { ok: true, api: 'window.spritePuppeteer', methods: METHODS.map(([name, args, about]) => ({ name, args, about })), recipes: RECIPES,
        notes: 'Two kinds of character: "rigged" (one image with a skeleton; built-in moves plus moves you create) and "sprite-sheet" (every frame already drawn; pick camera set and direction, no rig). Call getState first.' };
    },
    async ready() { await settle(); return { ok: true, character: state().character, kind: state().kind }; },
    async getState() { await settle(); return state(); },
    async describe() { await settle(); return state(); },
    async sessionInfo() { return { ok: true, projectId: PROJ.id, name: PROJ.name || APP.baseName, dirty: !!PROJ.dirty, revision: APP.ver }; },
    async listMoves() { await settle(); return { ok: true, current: studio.ctl.anim && studio.ctl.anim.id, moves: ANIMS.map(moveInfo) }; },

    /* ---------- characters ---------- */
    async loadSample(name = 'orc') {
      const n = String(name).toLowerCase(); need(['orc', 'knight', 'golem'].includes(n), 'Samples: "orc" or "knight" (sprite sheets: side, isometric and top-down) or "golem" (a rigged pixel-art sprite).');
      if (n === 'golem') await loadSample(); else need(await loadSampleNamed(n), `The ${n} sample could not be loaded.`);
      await settle(); if (ANIM.idle) { studio.next = null; selectAnim(ANIM.idle); seek(0); studio.playing = true; updatePlayIcon(); }
      return state();
    },
    async loadImage(dataUrl, opts = {}) {
      const name = String(opts.name || 'sprite.png').replace(/[\\/]/g, '_').slice(0, 80);
      const ok = await loadFile(dataUrlToFile(dataUrl, name)); need(ok !== false, 'That file could not be loaded. Use a PNG, GIF, WebP or JPEG, an .aseprite/.ase or a .psd.');
      await settle(); touched(); return state();
    },
    async setBodyType(type) {
      await settle(); need(!isSheet(), 'Sprite-sheet characters have no rig, so no body type.');
      need(BODY[type], `Body types: ${Object.keys(BODY).join(', ')}.`); changeBodyType(type); touched(); return state();
    },
    async autoFitRig() {
      await settle(); need(!isSheet(), 'Sprite-sheet characters have no rig to fit.'); $('bAutoFit').click(); await wait(50); touched();
      return { ok: true, joints: Object.fromEntries(Object.entries(APP.rig.J).map(([k, v]) => [k, [Math.round(v[0]), Math.round(v[1])]])) };
    },

    /* ---------- playback and view ---------- */
    async setMode(mode) {
      await settle(); need(['animate', 'rig', 'edit', 'play'].includes(mode), 'Modes: animate, rig, edit, play.');
      need(!(isSheet() && (mode === 'rig' || mode === 'edit')), 'Sprite-sheet characters have Animate and Play only.');
      $('tab-' + mode).click(); return { ok: true, mode: APP.mode };
    },
    async playMove(move, opts = {}) {
      await settle(); const A = findMove(move);
      if (APP.mode === 'play' || APP.mode === 'rig') $('tab-animate').click();
      studio.next = null; selectAnim(A); seek(clamp(+opts.time || 0, 0, A.dur));
      studio.playing = opts.play !== false; updatePlayIcon();
      return { ok: true, move: moveInfo(A), playing: studio.playing };
    },
    async pause() { studio.playing = false; updatePlayIcon(); return { ok: true, time: r3(studio.t) }; },
    async resume() { studio.playing = true; updatePlayIcon(); return { ok: true }; },
    async seek(t) { await settle(); const A = studio.ctl.anim; seek(clamp(+t || 0, 0, A.dur)); return { ok: true, move: A.id, time: r3(studio.t) }; },
    async setStyle(move, style) {
      await settle(); const A = findMove(move), b = A.base || A; need(b.variants, `${A.name} has no styles.`);
      need(b.variants.some(v => v.id === style), `${A.name} styles: ${b.variants.map(v => v.id).join(', ')}.`); setVariant(A.id, style); touched();
      return { ok: true, move: moveInfo(ANIM[A.id]) };
    },
    /* sprite sheets: camera set and direction. Rigged: the drawn view (side, front, back, fq, bq). Both: facing. */
    async setView(opts = {}) {
      await settle();
      if (isSheet()) {
        if (opts.set != null) { need(FLIP.sets[opts.set], `Camera sets: ${Object.keys(FLIP.sets).join(', ')}.`); await flipUseSet(opts.set); }
        if (opts.dir != null) {
          const set = flipCur(), d = String(opts.dir).toUpperCase(); const ok = set.dirs.includes(d) || set.dirs.includes(MIRROR_DIR[d]);
          need(ok, `${set.label || FLIP.set} directions: ${[...new Set(set.dirs.concat(set.dirs.map(x => MIRROR_DIR[x]).filter(Boolean)))].join(', ')}.`); flipSetDir(d);
        }
      } else {
        if (opts.view != null) { need(VIEWS.list[opts.view] || opts.view === VIEWS.cur, `Views on this character: ${Object.keys(VIEWS.list).join(', ') || VIEWS.cur}.`); switchView(opts.view); syncViewsUI(); }
        need(opts.set == null && opts.dir == null, 'set and dir are for sprite-sheet characters. Rigged characters use view and facing.');
      }
      if (opts.look != null) await api.setLook(opts.look);
      if (opts.facing != null) { need(opts.facing === 1 || opts.facing === -1, 'facing is 1 (right) or -1 (left).'); setControl('facing', opts.facing); }
      return state();
    },
    /* sprite sheets: switch look (the sample orc has pixel and hd; HD loads per camera on demand) */
    async setLook(look) {
      await settle(); need(isSheet(), 'Looks belong to sprite-sheet characters. Rigged characters use setStyle for move styles.');
      need(FLIP.styles.includes(look), `Looks: ${FLIP.styles.join(', ')}.`);
      if (look !== FLIP.style) { await flipUseStyle(look); await settle(); }
      need(FLIP.style === look, `The ${look} look could not be loaded.`);
      return state();
    },
    async setSettings(patch = {}) {
      need(!EXPORT_JOB, 'An export is running. Wait for it to finish or cancel it first.');
      need(patch && typeof patch === 'object', 'Pass an object, for example {bg: "checker", fps: 12}.');
      for (const [k, v] of Object.entries(patch)) setControl(k, v);
      return { ok: true, settings: settingsNow() };
    },

    /* ---------- moves ---------- */
    /* the channel list, conventions and JSON shape for createMove (the same brief the in-page "Describe a move" uses) */
    async moveGuide() {
      await settle(); need(!isSheet(), 'Sprite-sheet characters play their drawn frames; custom moves need a rigged character (loadSample("golem") or loadImage).');
      const rest = BT.p0();
      const channels = Object.fromEntries(Object.entries(channelsFor(BT.id)).map(([k, m]) => [k, { meaning: m[0], unit: m[1], min: m[2], max: m[3], rest: rest[k] }]));
      const brief = aiPrompt('').split('\nReply with only one JSON object')[0].trim();
      return { ok: true, body: BT.id, channels, eases: EDIT_EASES.map(e => e[0]), events: EVENT_TYPES.map(([id, label, e]) => ({ type: e.type, at: e.at || null, label })), brief,
        shape: { name: 'Short name', dur: 1.0, loop: false, keys: [{ t: 0, ease: 'io', pose: {} }, { t: 0.3, ease: 'out', pose: { torso: -8, uarmR: 30 } }], events: [{ t: 0.45, type: 'impact', at: 'haR' }] } };
    },
    async createMove(spec, opts = {}) {
      await settle(); need(!isSheet(), 'Custom moves need a rigged character. Sprite sheets play their drawn frames.');
      need(spec && typeof spec === 'object' && Array.isArray(spec.keys) && spec.keys.length, 'spec needs keys: [{t, ease, pose}]. Read moveGuide() for channels and the shape.');
      const replace = opts.replace || spec.replace;
      if (replace) { const old = CUSTOM.list.find(c => c.id === replace); need(old, `No custom move "${replace}" to replace. Custom moves: ${CUSTOM.list.map(c => c.id).join(', ') || 'none'}.`); }
      pushHistory('agent move');
      const old = replace ? CUSTOM.list.find(c => c.id === replace) : null; if (old) CUSTOM.list.splice(CUSTOM.list.indexOf(old), 1);
      const c = aiToCustom(spec, spec.name || 'Agent move'); if (old) { c.id = old.id; c.key = old.key; }   // a replacement keeps its id and hotkey
      saveCustomLocal();
      if (APP.mode === 'play' || APP.mode === 'rig') $('tab-animate').click();
      refreshKeep(c.id); seek(0); studio.playing = true; updatePlayIcon(); touched();
      return { ok: true, id: c.id, name: c.name, key: c.key, dur: c.dur, loop: c.loop, keys: c.keys.length, events: c.events.length, replaced: !!old, note: 'Values outside a channel\'s range were clamped. Check it with renderContactSheet.' };
    },
    async deleteMove(id) {
      need(!EXPORT_JOB, 'An export is running. Wait for it to finish or cancel it first.');
      const c = CUSTOM.list.find(x => x.id === id); need(c, `Only custom moves can be deleted. Custom moves: ${CUSTOM.list.map(x => x.id).join(', ') || 'none'}.`);
      pushHistory('delete move'); CUSTOM.list.splice(CUSTOM.list.indexOf(c), 1); for (const k of Object.keys(TOUCH)) if (k.split('.')[1] === c.id) delete TOUCH[k];
      saveCustomLocal(); refreshKeep('idle'); touched(); return { ok: true, deleted: id };
    },
    /* Play mode: trigger a move the way a key press would (the character returns to idle on its own) */
    async trigger(move) {
      await settle(); const A = findMove(move); if (APP.mode !== 'play') { $('tab-play').click(); await wait(100); }
      trigger(A.id); await wait(50); return { ok: true, state: play.state };
    },

    /* ---------- images ---------- */
    async renderFrame(opts = {}) {
      await settle(); const A = findMove(opts.move), { s, box } = renderMove(A);
      const i = opts.frame != null ? clamp(Math.round(+opts.frame), 0, s.frames.length - 1) : frameAt(A, +opts.time || 0);
      const c = frameCanvas(s, s.frames[i], box, clamp(Math.round(+opts.scale || 2), 1, 8), !!opts.background);
      return { ok: true, move: A.id, frame: i, frames: s.frames.length, time: r3(s.frames[i].te), width: c.width, height: c.height, dataUrl: png(c) };
    },
    async renderContactSheet(opts = {}) {
      await settle(); const A = findMove(opts.move), { s, box } = renderMove(A), N = s.frames.length;
      const n = clamp(Math.round(+opts.samples || Math.min(N, 12)), 1, Math.min(N, 36));
      // cells fit about 220 px on their longest side (pixel-exact when that means enlarging); scale overrides
      const fit = 220 / Math.max(box.w, box.h), scale = opts.scale ? clamp(+opts.scale, 0.1, 6) : fit >= 1 ? clamp(Math.floor(fit), 1, 4) : fit;
      const idx = n >= N ? s.frames.map((_, i) => i) : [...new Set(Array.from({ length: n }, (_, k) => Math.round(k * (N - 1) / Math.max(1, n - 1))))];
      const cols = clamp(Math.round(+opts.columns || Math.ceil(Math.sqrt(idx.length * 1.6))), 1, idx.length), rows = Math.ceil(idx.length / cols);
      const cw = Math.max(1, Math.round(box.w * scale)), ch = Math.max(1, Math.round(box.h * scale)), lab = 16, gap = 6;
      const out = document.createElement('canvas'); out.width = cols * (cw + gap) + gap; out.height = rows * (ch + lab + gap) + gap;
      const x = out.getContext('2d'); x.fillStyle = '#15171B'; x.fillRect(0, 0, out.width, out.height); x.imageSmoothingEnabled = false;
      const cell = document.createElement('canvas'); cell.width = cw; cell.height = ch; const cx = cell.getContext('2d');
      idx.forEach((i, k) => {
        const px = gap + (k % cols) * (cw + gap), py = gap + Math.floor(k / cols) * (ch + lab + gap);
        checkerFill(cx, cw, ch, 8); cx.imageSmoothingEnabled = scale < 1; cx.drawImage(frameCanvas(s, s.frames[i], box, 1, false), 0, 0, cw, ch);
        x.drawImage(cell, px, py + lab); x.fillStyle = '#C9CCD2'; x.font = '11px monospace'; x.fillText(`#${i}  ${r3(s.frames[i].te)}s`, px + 2, py + 11);
      });
      return { ok: true, move: A.id, name: A.name, loop: !!A.loop, frames: N, shown: idx, frameSize: { w: box.w, h: box.h }, scale: r3(scale), dataUrl: png(out) };
    },
    /* the stage exactly as shown, background and all */
    async renderStage() { await settle(); studio.dirty = true; await wait(60); return { ok: true, mode: APP.mode, dataUrl: png($('view')) }; },

    /* ---------- files ---------- */
    async exportFile(opts = {}) {
      await settle(); need(!EXPORT_JOB, 'An export is running. Wait for it to finish or cancel it first.'); const fmt = String(opts.format || 'sheet');
      const FMT = ['sheet', 'godot', 'unity', 'gm', 'frames', 'spine', 'gif', 'project'];
      need(FMT.includes(fmt), `Formats: ${FMT.join(', ')}.`);
      if (fmt === 'project') {
        const rec = projectRecord(); rec.name = PROJ.name || niceName(APP.baseName);
        const name = `${slugId(rec.name).replace(/_/g, '-')}.puppet.json`;
        return { ok: true, artifact: { name, mimeType: 'application/json', dataUrl: await blobToDataUrl(new Blob([JSON.stringify(rec)], { type: 'application/json' })) } };
      }
      need(!(fmt === 'spine' && isSheet()), 'Spine needs a rigged character. Sprite-sheet characters export as sheet, godot, unity, gm or frames.');
      if (opts.move != null || fmt === 'gif') { const A = findMove(opts.move); if (A !== studio.ctl.anim) { studio.next = null; selectAnim(A); } }
      const keep = { format: SET.format, which: SET.which, dirs: SET.dirs, selectedMoves: SET.selectedMoves };
      if (fmt !== 'gif') SET.format = fmt;
      if (opts.moves) { need(Array.isArray(opts.moves) || ['current', 'all', 'selected'].includes(opts.moves), 'moves is current, all, selected, or an array of move IDs.'); if (Array.isArray(opts.moves)) { need(opts.moves.every(id => ANIM[id]), 'Choose move IDs from listMoves.'); SET.selectedMoves = opts.moves.slice(); SET.which = 'selected'; } else SET.which = opts.moves === 'all' ? 'all' : opts.moves === 'selected' ? 'selected' : 'one'; }
      if (opts.dirs) { need(['view', '4', '8'].includes(String(opts.dirs)), 'dirs is "view", "4" or "8".'); SET.dirs = String(opts.dirs); }
      let got;
      try { got = await capture(() => runExportJob(() => fmt === 'gif' ? exportGif() : exportChosen(), fmt, false)); }
      finally { Object.assign(SET, keep); }
      need(got, 'The export produced no file.');
      return { ok: true, detail: got.detail || '', artifact: { name: got.name, mimeType: got.blob.type || (got.name.endsWith('.gif') ? 'image/gif' : 'application/zip'), dataUrl: await blobToDataUrl(got.blob) } };
    },

    /* ---------- projects (this browser's library) ---------- */
    async listProjects() {
      const list = await IDB.list().catch(() => []);
      return { ok: true, current: PROJ.id, projects: list.sort((a, b) => b.updated - a.updated).map(p => ({ id: p.id, name: p.name, updated: new Date(p.updated).toISOString(), views: p.views, sheets: p.sheets, body: p.body })) };
    },
    async openProject(id) {
      const p = await IDB.get(id).catch(() => null); need(p, `No project "${id}". Call listProjects.`);
      await openProjectById(id); await settle(); return state();
    },
    async saveProject(opts = {}) {
      await settle(); if (opts.name) PROJ.name = String(opts.name).slice(0, 60);
      PROJ.dirty = false; await saveProjectNow(true); need(PROJ.id && PROJ.ok && PROJ.savedAt > 0, 'Browser storage is blocked, so projects cannot be saved here. Use exportFile({format:"project"}).');
      lsSet('sp-last-project', PROJ.id); syncProjectChip(); return { ok: true, projectId: PROJ.id, name: PROJ.name };
    },
  };

  const METHODS = [
    ['getState', '()', 'Character, kind (rigged or sprite-sheet), moves, camera or views, settings. Start here.'],
    ['listMoves', '()', 'Every move with id, key, loop, duration, frame count and styles.'],
    ['loadSample', '(name)', '"orc" or "knight" (sprite sheets in side, isometric and top-down sets) or "golem" (rigged).'],
    ['loadImage', '(dataUrl, {name})', 'Load your own PNG/GIF/WebP/JPEG, .aseprite or .psd as a new rigged character; the skeleton auto-fits.'],
    ['setBodyType', '(type)', 'Rigged only: humanoid, quadruped, serpent, flyer or blob.'],
    ['autoFitRig', '()', 'Rigged only: re-fit the skeleton to the art; returns joint positions.'],
    ['playMove', '(move, {time, play})', 'Show a move on the stage (Animate mode), from a time, playing or paused.'],
    ['pause / resume / seek', '(t)', 'Stage playback.'],
    ['setStyle', '(move, style)', 'Rigged only: pick a style (variant) of a built-in move, e.g. idle → heavy.'],
    ['setView', '({set, dir, look, view, facing})', 'Sprite sheets: camera set (side, iso8, topdown8…), direction (S, SE, E…) and look. Rigged: drawn view. Both: facing 1 or -1.'],
    ['setLook', '(look)', 'Sprite sheets: switch look, e.g. the sample orc\'s "pixel" (128 px frames, default) or "hd" (256 px painted frames; loads the first time).'],
    ['setSettings', '({bg, fps, scale, speed, intensity, glow, fx, smear, stepped, bones, exportFx, format, which, dirs, outline, rotsprite, facing})', 'Change settings through the panel controls. bg: crypt, checker, plain, green.'],
    ['setMode', '(mode)', 'animate, rig, edit or play (sprite sheets: animate and play).'],
    ['moveGuide', '()', 'Rigged only: pose channels with units, ranges and rest values, conventions, eases, events and the createMove shape.'],
    ['createMove', '(spec, {replace})', 'Rigged only: add a keyframed move {name, dur, loop, keys:[{t, ease, pose}], events}. replace: an existing custom move id.'],
    ['deleteMove', '(id)', 'Delete a custom move.'],
    ['trigger', '(move)', 'Play mode: fire a move like a key press.'],
    ['renderFrame', '({move, frame|time, scale, background})', 'One frame as a PNG (transparent unless background).'],
    ['renderContactSheet', '({move, samples, scale, columns})', 'Labelled grid of frames, each cell about 220 px: the best way to judge a move.'],
    ['renderStage', '()', 'The stage as shown, background included.'],
    ['exportFile', '({format, move, moves, dirs})', 'format: sheet, godot, unity, gm, frames, spine (rigged only), gif (one move) or project. moves: current, all, selected or an array of move IDs. dirs: view, 4 or 8.'],
    ['listProjects / openProject / saveProject', '(id) / ({name})', 'This browser\'s project library.'],
    ['help', '()', 'This list.'],
  ];
  const RECIPES = [
    'Look around: getState() → renderContactSheet({move:"idle"}) → playMove("attack").',
    'Sprite sheets: setView({set:"iso8", dir:"S"}) then renderContactSheet({move:"walk"}); exportFile({format:"godot", moves:"all", dirs:"8"}).',
    'Your own art: loadImage(dataUrl, {name:"hero.png"}) → getState() → autoFitRig() if the joints look off → renderContactSheet({move:"walk"}).',
    'New move (rigged): moveGuide() → createMove({name:"Spin kick", dur:0.9, loop:false, keys:[…], events:[{t:0.45, type:"impact", at:"soR"}]}) → renderContactSheet({move:<returned id>}) → refine with createMove(spec, {replace:id}).',
    'Deliver: exportFile({format:"sheet", moves:"all"}) or ({format:"gif", move:"idle"}); saveProject({name:"Hero"}) keeps it in this browser.',
  ];

  window.spritePuppeteer = Object.freeze(api);
})();
