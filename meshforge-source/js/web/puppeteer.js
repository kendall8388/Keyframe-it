// Browser edition on keyframe.it.com: "Also open in Sprite Puppeteer" for the sprite dialog.
// The rendered sheets go to Sprite Puppeteer as a sprite-sheet character through the same
// IndexedDB hand-over Keyframe.it uses (database "keyframe-handoff", see Sprite Puppeteer's
// js/app/bridge.js): one PNG + JSON per sheet page under "<name>/<camera set>/", with a frame
// tag "<move>_<compass>" for every move and direction.
const PREF = 'meshforge.toPuppeteer';
const COMPASS = { down: 'S', down_left: 'SW', left: 'W', up_left: 'NW', up: 'N', up_right: 'NE', right: 'E', down_right: 'SE' };
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'move';

function putHandoff(h) {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open('keyframe-handoff', 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains('bundles')) q.result.createObjectStore('bundles'); };
    q.onerror = () => reject(q.error);
    q.onsuccess = () => {
      const d = q.result, tx = d.transaction('bundles', 'readwrite');
      tx.objectStore('bundles').put(h, 'next');
      tx.oncomplete = () => { d.close(); resolve(); };
      tx.onerror = tx.onabort = () => { d.close(); reject(tx.error || new Error('Could not hand the sheets over (storage full?)')); };
    };
  });
}

/** Sprite Puppeteer's camera set for a MeshForge view and its direction list (null = not supported) */
function setFor(v, dirs) {
  const compass = dirs.filter(d => COMPASS[d]);
  if (!compass.length) return null;
  if (v === 'side') return 'side';
  if (v === 'top') return compass.length >= 8 ? 'topdown8' : compass.length >= 4 ? 'topdown4' : 'topdown';
  if (v === 'iso') return 'iso8';
  return null;  // icons and portraits are stills, not characters
}

function buildFiles(name, captures) {
  const files = [], sets = new Set();
  // one size per view: the largest up to 256 px, else the smallest
  const byView = new Map();
  for (const c of captures) (byView.get(c.v) || byView.set(c.v, []).get(c.v)).push(c);
  for (const [v, list] of byView) {
    const pick = list.filter(c => c.cell <= 256).sort((a, b) => b.cell - a.cell)[0] || list.sort((a, b) => a.cell - b.cell)[0];
    const set = setFor(v, pick.dirs);
    if (!set) continue;
    sets.add(set);
    pick.pages.forEach((pg, pi) => {
      const recs = pick.recs.filter(r => r.page === pi && COMPASS[pick.dirs[r.row]]);
      if (!recs.length) return;
      // frames grouped by sheet and direction, in column order, each group one tag
      const groups = new Map();
      for (const r of recs) {
        const k = `${r.sheet}|${r.row}`;
        (groups.get(k) || groups.set(k, []).get(k)).push(r);
      }
      const frames = {}, frameTags = [];
      let i = 0, fps = 0;
      for (const [k, list] of groups) {
        list.sort((a, b) => a.col - b.col);
        const [sheet, row] = k.split('|');
        const tag = `${slug(sheet)}_${COMPASS[pick.dirs[+row]]}`;
        frameTags.push({ name: tag, from: i, to: i + list.length - 1, direction: 'forward' });
        fps ||= Math.round(list[0].fps) || 12;
        for (const r of list) {
          frames[`${tag}_${String(r.col).padStart(3, '0')}`] = {
            frame: { x: r.x, y: r.y, w: r.w, h: r.h }, rotated: false, trimmed: !!(r.sx || r.sy || r.w !== r.cell || r.h !== r.cell),
            spriteSourceSize: { x: r.sx, y: r.sy, w: r.w, h: r.h }, sourceSize: { w: r.cell, h: r.cell }, duration: Math.round(1000 / (r.fps || 12)),
          };
          i++;
        }
      }
      const p0 = recs[0];
      const stem = pg.file.replace(/\.png$/i, '');
      const json = { frames, meta: { app: 'MeshForge', image: pg.file, size: { w: pg.w, h: pg.h }, scale: '1', fps,
        pivot_px: { x: +(p0.pivot.x * p0.cell).toFixed(2), y: +((1 - p0.pivot.y) * p0.cell).toFixed(2) }, frameTags } };
      files.push({ path: `${name}/${set}/${pg.file}`, type: 'image/png', data: new Blob([pg.bytes], { type: 'image/png' }) });
      files.push({ path: `${name}/${set}/${stem}.json`, type: 'application/json', data: new Blob([JSON.stringify(json)], { type: 'application/json' }) });
    });
  }
  return { files, sets: [...sets] };
}

export function initPuppeteerSink() {
  if (!/^\/meshforge\/?$/.test(location.pathname)) return;  // only where Sprite Puppeteer is next door
  const foot = document.querySelector('#spriteDlg .spFoot');
  if (!foot) return;
  const label = document.createElement('label');
  label.id = 'spToPP';
  label.title = 'After rendering, open the side-scroller, top-down and isometric sheets in Sprite Puppeteer to play-test the character in its arena';
  label.innerHTML = '<input type="checkbox"> Also open in Sprite Puppeteer';
  const box = label.querySelector('input');
  try { box.checked = localStorage.getItem(PREF) === '1'; } catch {}
  box.onchange = () => { try { localStorage.setItem(PREF, box.checked ? '1' : '0'); } catch {} };
  foot.insertBefore(label, document.getElementById('spCancel'));

  globalThis.MESHFORGE_SPRITE_SINK = {
    wanted: () => box.checked,
    begin() {
      const tab = window.open('', '_blank');
      try { tab.document.title = 'Sprite Puppeteer'; tab.document.body.style.cssText = 'margin:0;display:grid;place-items:center;height:100vh;background:#141a23;color:#c9d4e0;font:16px system-ui,sans-serif'; tab.document.body.textContent = 'Rendering sprites for Sprite Puppeteer…'; } catch {}
      const captures = [];
      let done = false;
      return {
        capture: c => captures.push(c),
        async finish(name) {
          const { toast } = await import('../util.js');
          const { files, sets } = buildFiles(slug(name), captures);
          if (!files.length) { toast('Sprite Puppeteer plays side-scroller, top-down and isometric sheets in up to 8 directions. Tick one of those views to open it there.', 'info'); return; }
          await putHandoff({ kind: 'sheets', from: 'meshforge', name, files, createdAt: Date.now() });
          done = true;
          if (tab && !tab.closed) tab.location.replace('/sprite-puppeteer#from-keyframe');
          else toast('Your browser blocked the new tab for Sprite Puppeteer. Allow pop-ups for this site and render again.', 'info');
          toast(`Sent to Sprite Puppeteer: ${sets.join(', ')}.`, 'ok');
        },
        abort() { if (!done && tab && !tab.closed) tab.close(); done = true; },
        settle() { if (!done && tab && !tab.closed) tab.close(); },
      };
    },
  };
}
