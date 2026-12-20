'use strict';
// Snapshot only the empty UI, before any project, key or user input exists.
// The second renderer has its own rig, sheet caches and controller. Never run boot or storage writes there.
const rivalTemplate = window.sparringOnly ? null : document.body.cloneNode(true);
rivalTemplate?.querySelectorAll('script').forEach(s => s.remove());
let rivalFrame = null, rivalLoad = 0;

async function prepareOpponent(record) {
  SET.mode = 'animate'; SET.rival = false; SET.arena = 'room'; SET.speed = 1;
  useAnims(BT.id); initPaintUI(); initFaceUI(); setMode('animate');
  await openProjectRecord(record);
  const c = makeCtl(31), h = APP.S.body.h, d = stageDims('animate');
  const w = Math.max(d.W, Math.ceil(h*2.8)), buf = makeBuf(w,d.H);
  c.place = { x: Math.round(w/2), y: d.ground };
  const env = { ...envStudio(), fx:false, shadow:true, loopPhase:false };
  const attacks = ANIMS.filter(a => !a.projectile && (a.events.some(e => e.type === 'impact' || e.dmg) ||
    (ATTACKY.test(a.id) && Array.from({length:frameCount(a)},(_,i) => frameEdit(a,i)?.hit?.length).some(Boolean))));
  return {
    h, moves: ANIM, attacks,
    render(id,t,face,dt) {
      const a = ANIM[id] || ANIM.idle;
      if (c.anim !== a || c.face !== face || t < c.te) { c.anim = a; c.sim.reset(); c.lastT = -1e-6; c.face = face; }
      advanceTo(c,t,env,dt); c.te = t; c.pose = evalPose(c,t,SET.I);
      renderScene(buf,c,env);
      return { buf, boxes: frameBoxes(c,c.anim,t), origin:c.place };
    }
  };
}

async function chooseOpponent() {
  const id = $('opponent').value, ticket = ++rivalLoad;
  rivalFrame?.remove(); rivalFrame = null;
  ARENA.guest = null;
  $('opponentNote').textContent = '';
  if (!id) { ARENA.rival = SET.rival ? makeRival() : null; return; }
  ARENA.rival = null;
  $('opponentNote').textContent = 'Loading saved character…';
  try {
    const record = await IDB.get(id);
    if (ticket !== rivalLoad) return;
    if (!record) throw Error();
    const frame = document.createElement('iframe');
    frame.hidden = true; frame.title = 'Opponent renderer';
    document.body.append(frame); rivalFrame = frame;
    const win = frame.contentWindow, doc = frame.contentDocument;
    win.sparringOnly = true;
    const base = doc.createElement('base'); base.href = document.baseURI; doc.head.append(base);
    doc.body.replaceWith(doc.importNode(rivalTemplate,true));
    const sources = [...document.scripts].filter(s => /^js\/(app|data|anim|rig|core)\/[\w-]+\.js$/.test(s.getAttribute('src')) &&
      !/\/(boot|agent|bridge|starters)\.js$/.test(s.src) && (!s.src.includes('/data/') || s.src.endsWith('/golem.js')));
    await Promise.all(sources.map(s => new Promise((resolve,reject) => {
      const script = doc.createElement('script'); script.async = false; script.src = s.src;
      script.onload = resolve; script.onerror = reject; doc.head.append(script);
    })));
    if (ticket !== rivalLoad) return;
    const guest = await win.prepareOpponent(record);
    if (ticket !== rivalLoad) return;
    ARENA.guest = guest; SET.rival = $('cRival').checked = true;
    ARENA.rival = makeRival(); ARENA.hp = 100;
    $('opponentNote').textContent = guest.attacks.length ? record.name + ' · saved moves and hitboxes' : 'No attack found. This opponent is a moving target.';
  } catch {
    if (ticket !== rivalLoad) return;
    rivalFrame?.remove(); rivalFrame = null;
    $('opponent').value = ''; ARENA.rival = SET.rival ? makeRival() : null;
    $('opponentNote').textContent = 'Could not load that opponent. Try another saved project.';
  }
}
async function listOpponents() {
  const menu = $('opponent'), id = menu.value;
  try {
    const entries = await IDB.list();
    menu.replaceChildren(new Option('Mirror match',''), ...entries.filter(e => e.id !== PROJ.id).map(e => new Option(e.name,e.id)));
    if ([...menu.options].some(o => o.value === id)) menu.value = id;
    else if (id) chooseOpponent();
    if (!menu.value) $('opponentNote').textContent = menu.length === 1 ? 'Save a second project to face another character.' : 'Choose a saved project to spar with it.';
  } catch { $('opponentNote').textContent = 'Browser storage unavailable. Mirror match is available.'; }
}
function guestLogic(R,dt) {
  const g = ARENA.guest, c = R.ctl, p = play.ctl.place, B = APP.S.body;
  const dx = p.x-c.place.x, dy = SET.arena === 'topdown' ? p.y-c.place.y : 0;
  R.cd -= dt;
  if (R.state !== 'idle' && R.state !== 'walk' && R.t >= c.anim.dur) {
    if (!R.hp) R.hp = 100;
    rivalStart('idle');
  }
  if (R.state === 'walk' || R.state === 'idle') {
    c.face = Math.sign(dx) || c.face;
    const far = Math.abs(dx) > B.w*.8, off = Math.abs(dy) > B.h*.07;
    if (far || off) {
      if (g.moves.walk && R.state !== 'walk') rivalStart('walk');
      const step = B.h * SET.speed * dt;
      if (far) c.place.x += c.face * Math.min(step,Math.abs(dx));
      if (off) c.place.y += Math.sign(dy) * Math.min(step*.7,Math.abs(dy));
    } else if (R.cd <= 0 && g.attacks.length) {
      rivalStart(g.attacks[Math.floor(R.rng()*g.attacks.length)].id); R.cd = 1 + R.rng();
    } else if (R.state !== 'idle') rivalStart('idle');
  }
  R.dt = dt; R.t += dt * SET.speed;
  if (R.t >= c.anim.dur && LOCO.has(R.state)) R.t %= c.anim.dur;
}
function drawGuest(R) {
  const g = ARENA.guest, c = R.ctl, k = APP.S.body.h/g.h;
  const {buf,boxes,origin} = g.render(c.anim.id,R.t,c.face,R.dt);
  const left = Math.round(c.place.x-origin.x*k), top = Math.round(c.place.y-origin.y*k);
  for (let y = Math.max(0,top); y < Math.min(BUF.H,top+buf.H*k); y++) {
    const row = Math.floor((y-top)/k)*buf.W;
    for (let x = Math.max(0,left); x < Math.min(BUF.W,left+buf.W*k); x++) {
      const color = buf.u32[row+Math.floor((x-left)/k)];
      if (color >>> 24) BUF.u32[y*BUF.W+x] = color;
    }
  }
  const fit = b => b && [left+b[0]*k,top+b[1]*k,b[2]*k,b[3]*k];
  R.boxes = { hurt:fit(boxes.hurt), hit:boxes.hit.map(h => ({...h,box:fit(h.box)})) };
}
