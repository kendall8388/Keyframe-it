'use strict';
/* "Describe a move": asks Claude (through the page's sample capability) for keyframes,
   then turns the reply into a custom move you can refine in the Edit tab.
   Only works where the page runs inside claude.ai; elsewhere the card explains that. */
const AI = { sample: null, ctl: null, ready: false };
(window.claude && typeof window.claude.use === 'function' ? window.claude.use('sample') : Promise.resolve(null))
  .then(s => { AI.sample = s; AI.ready = true; syncAiCard(); }, () => { AI.ready = true; syncAiCard(); });
function syncAiCard() {
  const on = !!AI.sample;
  $('bAi').disabled = !on || !!AI.ctl;
  if (!AI.ctl) $('aiNote').textContent = on ? 'Claude drafts the keys; you refine them by dragging joints.' : AI.ready ? 'Drafting with Claude works when this tool runs on claude.ai. Here, build moves by hand, or let an AI agent draft them through the Keyframe MCP connector (npx keyframe-mcp).' : 'Checking whether Claude is available…';
}
setTimeout(syncAiCard, 0);

function aiPrompt(desc) {
  const type = BT.id, chans = channelsFor(type), rest = BT.p0();
  const main = APP.rig.mainHand === 'L' ? 'left (uarmL / farmL)' : 'right (uarmR / farmR)';
  const lines = Object.entries(chans).map(([k, m]) => `- ${k}: ${m[0]}; ${m[1]}, ${m[2]} to ${m[3]}, rest ${rest[k]}`).join('\n');
  const human = type === 'humanoid' ? `
Conventions for this skeleton:
- Angles are degrees; positive turns clockwise on screen. The character faces right (+x is forward).
- Arms hang down at 0. For an upper arm, -90 points straight forward, -180 straight up, +90 straight back.
- Forearm bend is relative to the upper arm; negative bends the hand forward and up.
- Torso and head lean forward with positive values.
- Feet use inverse kinematics: fLx/fLy and fRx/fRy move each foot from where it is drawn, in pixels of a 314-pixel-tall reference body. Negative fLy lifts the left foot. Feet stay planted unless you move them.
- y moves the whole body: positive sinks into a crouch, negative rises into the air (when rising, lift the feet by the same amount so they leave the ground).
- The weapon hand is the ${main} arm.` : `
Conventions: angles are degrees, positive turns clockwise on screen; the character faces right (+x is forward); x and y move the whole body in pixels of a reference body about 314 pixels tall (positive y sinks).`;
  return `You are keyframing a move for a 2D pixel-art ${BODY[type].name.toLowerCase()} character in a skeletal animation tool.
${human}
Pose channels (name: meaning; unit, range, rest value):
${lines}

Animate like a good game animator: a clear anticipation before the main action, a fast main action (use ease "snap" into the key where a blow lands), follow-through past the pose, then a settle. Use 4 to 10 keys. The first key is at t = 0. A one-shot move ends back at the rest pose at t = dur. A loop must flow back into its first key, so do not repeat the first key at t = dur. Typical lengths: attacks 0.6–1.2 s, special moves 1–2.5 s, loops 0.6–2 s.
In each key list only the channels that differ from rest; any channel you leave out is at its rest value in that key.
Optional events: {"t", "type"} with type one of impact (add "at": "haR", "haL", "soR" or "soL"), slam, cast (add "at": a hand), step (add "at": "soL" or "soR"), launch, land, cheer.

Reply with only one JSON object, no other text, in this shape:
{"name": "Short name", "dur": 1.0, "loop": false, "keys": [{"t": 0, "ease": "io", "pose": {}}, {"t": 0.3, "ease": "out", "pose": {"torso": -8, "uarmR": 30}}], "events": [{"t": 0.45, "type": "impact", "at": "haR"}]}
Allowed eases: io, in, out, lin, snap, back, hold.

The move to animate: ${desc}`;
}
function aiToCustom(j, desc) {
  if (!j || typeof j !== 'object' || !Array.isArray(j.keys)) throw new Error('no keys');
  const chans = channelsFor(BT.id), okEase = new Set(EDIT_EASES.map(e => e[0]));
  const dur = clamp(+j.dur || 1, 0.2, 6); const byT = new Map();
  for (const k of j.keys) {
    if (!k || typeof k !== 'object') continue; const t = round3(clamp(+k.t || 0, 0, dur)); const pose = {};
    for (const [c, v] of Object.entries(k.pose || {})) if (chans[c] && Number.isFinite(+v)) pose[c] = round3(clamp(+v, chans[c][2], chans[c][3]));
    byT.set(t, { t, ease: okEase.has(k.ease) ? k.ease : 'io', pose });
  }
  const keys = [...byT.values()].sort((a, b) => a.t - b.t); if (!keys.length) throw new Error('no keys');
  if (keys[0].t > 0) keys.unshift({ t: 0, ease: 'io', pose: {} });
  const events = (Array.isArray(j.events) ? j.events : []).map(e => {
    const def = EVENT_TYPES.find(x => x[2].type === e.type && (!x[2].at || x[2].at === e.at)) || EVENT_TYPES.find(x => x[2].type === e.type); if (!def) return null;
    const at = e.at && APP.rig.J[e.at] ? e.at : def[2].at; return { ...def[2], ...(at ? { at } : {}), t: round3(clamp(+e.t || 0, 0, dur)) };
  }).filter(Boolean);
  const name = String(j.name || desc).replace(/\s+/g, ' ').trim().slice(0, 28) || 'Drafted move';
  return makeCustom({ name, dur: round3(dur), loop: !!j.loop, keys, events });
}
const AI_ERR = {
  cancelled: 'Stopped.', rate_limited: 'Too many requests right now. Try again in a minute.', session_expired: 'Sign in to claude.ai again, then try once more.',
  invalid_json: 'The draft came back in a form the tool could not read. Try again, or describe the move a little differently.',
  refused: 'Claude declined that description. Try describing the move differently.', empty_completion: 'No draft came back. Try a shorter description.',
  prompt_too_large: 'That description is too long. Shorten it and try again.'
};
$('bAi').onclick = async () => {
  const desc = $('aiText').value.trim(); if (!desc) { toast('Describe the move first, for example “a spinning overhead slam”.'); $('aiText').focus(); return; }
  if (!AI.sample || AI.ctl) return;
  AI.ctl = new AbortController(); $('bAi').disabled = true; $('bAiStop').hidden = false; $('aiNote').textContent = 'Thinking…';
  try {
    const j = await AI.sample.json(aiPrompt(desc), { signal: AI.ctl.signal, cache: false, onText: ({ text }) => { $('aiNote').textContent = `Writing keyframes… (${text.length} characters)`; } });
    pushHistory('drafted move'); const c = aiToCustom(j, desc); saveCustomLocal();
    if (APP.mode !== 'edit') setMode('edit');
    refreshKeep(c.id); seek(0); studio.playing = true; updatePlayIcon();
    $('aiNote').textContent = `Drafted “${c.name}” with ${c.keys.length} keys${c.events.length ? ` and ${c.events.length} event${c.events.length === 1 ? '' : 's'}` : ''}. Pause and drag joints to refine it.`;
  } catch (e) {
    const code = e && e.code;
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) { AI.sample = null; $('aiNote').textContent = 'Claude is not available for this page, so moves are built by hand here.'; }
    else $('aiNote').textContent = AI_ERR[code] || (e instanceof Error ? 'The reply did not contain usable keyframes. Try again.' : 'Could not reach Claude. Try again.');
  } finally { AI.ctl = null; $('bAiStop').hidden = true; $('bAi').disabled = !AI.sample; }
};
$('bAiStop').onclick = () => { if (AI.ctl) AI.ctl.abort(); };
