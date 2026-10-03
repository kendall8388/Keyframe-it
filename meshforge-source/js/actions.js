// 3D-to-3D actions (rig / animate, remesh, retexture) and their dialog.
import { S } from './state.js';
import { $, errText, toast } from './util.js';
import { frontGroup } from './viewer.js';
import { cfg } from './generate.js';
import { refreshJobs } from './library.js';

// ---------- 3D-to-3D actions (rig / animate / retexture) ----------
let modalAction = null;
function openModal(title, desc, bodyHtml, onGo) {
  $('modalTitle').textContent = title;
  $('modalDesc').textContent = desc;
  $('modalBody').innerHTML = bodyHtml;
  modalAction = onGo;
  $('modalGo').textContent = 'Start';  // callers may relabel it after opening
  $('modal').classList.remove('side');
  $('modal').hidden = false;
}
function closeModal() {
  $('modal').hidden = true;
  $('clipPreview') && ($('clipPreview').hidden = true);
  $('modal').classList.remove('side');
  frontGroup.visible = false;
  if (S.currentModel) S.currentModel.rotation.y = 0;  // undo facing preview
}
$('modalCancel').onclick = closeModal;
$('modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
$('modalGo').onclick = async () => {
  if (!modalAction) return;
  $('modalGo').disabled = true;
  try { await modalAction(); } finally { $('modalGo').disabled = false; }
};

async function derive(jobId, model, options) {
  const res = await fetch(`/api/jobs/${jobId}/derive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, options }),
  });
  if (!res.ok) { toast('Failed to start: ' + await errText(res)); return; }
  S.selectedJob = (await res.json()).id;
  closeModal();
  await refreshJobs();
}

function openRigModal(j) {
  const lib = (cfg.animations_full?.length ? cfg.animations_full : cfg.animations) || [];
  const featured = new Set(cfg.animations.map(a => a.id));
  const cats = [...new Set(lib.map(a => a.category).filter(Boolean))].sort();
  const selClips = new Set();
  const mh = S.modelHeightUnits;
  const preHeight = mh > 0.5 && mh < 3 ? mh.toFixed(2) : '1.7';
  const heightHint = mh
    ? `Model measures ${mh.toFixed(2)} units tall — enter the character's real-world height.`
    : '';
  openModal('Rig / Animate',
    'Auto-rigs a humanoid model with Meshy (skeleton + skin weights), optionally applying motion clips. ' +
    'The skeleton is detected automatically — there are no manual joint markers, so the two things that guide it are ' +
    'height and facing: the character must face the yellow FRONT arrow now shown in the viewer.',
    `<div class="mrow">Character height (m) <input type="number" id="rigHeight" value="${preHeight}" step="0.1" min="0.1"></div>
     <div style="font-size:11.5px;color:var(--muted)">${heightHint}</div>
     <div class="mrow">Facing
       <select id="rigFacing">
         <option value="0">faces the arrow already</option>
         <option value="90">rotate 90°</option>
         <option value="180">rotate 180°</option>
         <option value="270">rotate 270°</option>
       </select>
     </div>
     <div style="font-size:11.5px;color:var(--muted)">Rotation previews live in the viewer and is baked in before rigging.</div>
     <div style="font-size:12px;color:var(--muted);margin-top:8px">Animation clips (optional, +$0.12 each) — hover a clip to preview:</div>
     <div class="clipTools">
       <input type="text" id="clipSearch" placeholder="Search ${lib.length} clips…">
       <select id="clipCat"><option value="">All categories</option>
         ${cats.map(c => `<option>${c}</option>`).join('')}</select>
     </div>
     <div id="clipPreview" hidden><img id="clipPreviewImg" alt=""></div>
     <div id="clipList"></div>`,
    async () => {
      const ids = [...selClips];
      const options = { height_meters: parseFloat($('rigHeight').value) || 1.7 };
      const yaw = parseInt($('rigFacing').value);
      if (yaw) options.facing_yaw = yaw;
      if (ids.length) options.animation_action_ids = ids;
      await derive(j.id, ids.length ? 'meshy-rig-anim' : 'meshy-rig', options);
    });
  $('modal').classList.add('side');
  frontGroup.visible = true;
  $('rigFacing').onchange = e => {
    if (S.currentModel) S.currentModel.rotation.y = parseInt(e.target.value) * Math.PI / 180;
  };
  const cost = () => {
    const n = selClips.size;
    $('modalCost').textContent = `Estimated cost: $${(0.20 + 0.12 * n).toFixed(2)}`
      + (n ? ` ($0.20 rig + ${n} clip${n > 1 ? 's' : ''} × $0.12)` : ' (rig only)');
  };
  const renderClips = () => {
    hidePreview();  // the rows are about to be replaced
    const q = $('clipSearch').value.trim().toLowerCase();
    const cat = $('clipCat').value;
    let items = lib.filter(a => (!cat || a.category === cat)
      && (!q || a.label.toLowerCase().includes(q)));
    if (!q && !cat) items = [...items].sort((a, b) =>
      (featured.has(b.id) - featured.has(a.id)) || (a.id - b.id));
    const shown = items.slice(0, 250);
    $('clipList').innerHTML = shown.map(a => `
      <label class="clipRow" data-gif="${a.gif || ''}">
        <input type="checkbox" value="${a.id}" ${selClips.has(a.id) ? 'checked' : ''}>
        <span class="cl">${a.label}</span>
        <span class="cc">${!q && !cat && featured.has(a.id) ? '★ popular' : (a.category || '')}</span>
      </label>`).join('')
      + (items.length > shown.length
        ? `<div class="clipMore">…${items.length - shown.length} more — refine your search</div>` : '');
    $('clipList').querySelectorAll('input').forEach(cb => cb.onchange = () => {
      cb.checked ? selClips.add(parseInt(cb.value)) : selClips.delete(parseInt(cb.value));
      cost();
    });
    $('clipList').querySelectorAll('.clipRow').forEach(r => {
      r.onmouseenter = () => showPreview(r);
    });
  };
  // The preview floats beside the dialog, level with the hovered row. (It used to sit above the
  // list, so showing it pushed the list down under the pointer: a different row got hovered, the
  // preview swapped, and the dialog jumped about.) It appears once its GIF has loaded.
  const pv = $('clipPreview'), pvImg = $('clipPreviewImg');
  let pvRow = null;
  const placePreview = () => {
    if (!pvRow || !pvRow.isConnected) return;
    const box = $('modalBox').getBoundingClientRect(), row = pvRow.getBoundingClientRect();
    const w = pv.offsetWidth || 150, h = pv.offsetHeight || 150;
    const left = box.left - w - 10 >= 8 ? box.left - w - 10 : Math.min(box.right + 10, innerWidth - w - 8);
    pv.style.left = `${left}px`;
    pv.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, row.top + row.height / 2 - h / 2))}px`;
  };
  function showPreview(r) {
    pvRow = r;
    if (!r.dataset.gif) { pv.hidden = true; return; }
    if (pvImg.getAttribute('src') === r.dataset.gif && pvImg.complete && pvImg.naturalWidth) { pv.hidden = false; placePreview(); return; }
    pv.hidden = true;
    pvImg.onload = () => { if (pvRow === r) { pv.hidden = false; placePreview(); } };
    pvImg.onerror = () => { if (pvRow === r) pv.hidden = true; };
    pvImg.src = r.dataset.gif;
  }
  const hidePreview = () => { pvRow = null; pv.hidden = true; };
  $('clipSearch').oninput = renderClips;
  $('clipCat').onchange = renderClips;
  $('clipList').onmouseleave = hidePreview;
  $('clipList').onscroll = hidePreview;
  renderClips();
  cost();
}

function openRemeshModal(j) {
  openModal('Remesh',
    'Rebuilds the mesh topology with Meshy — quad for clean, animation-ready retopo; triangle to decimate down to a polycount budget. Shape and textures are preserved. The stats panel (ⓘ) shows the current triangle count.',
    `<div class="mrow">Topology
       <select id="rmTopo">
         <option value="triangle" selected>triangle (decimate)</option>
         <option value="quad">quad (retopo)</option>
       </select>
     </div>
     <div class="mrow">Target polycount <input type="number" id="rmCount" value="30000" step="1000" min="100"></div>`,
    async () => {
      await derive(j.id, 'meshy-remesh', {
        topology: $('rmTopo').value,
        target_polycount: parseInt($('rmCount').value) || 30000,
      });
    });
  $('modalCost').textContent = 'Estimated cost: $0.20';
}

function openRetexModal(j) {
  openModal('Retexture',
    "Repaints the model's textures with Meshy 5 from a style prompt — geometry is unchanged.",
    `<textarea id="retexPrompt" placeholder="e.g. weathered bronze statue, verdigris patina&#10;or: pastel low-poly toy style"></textarea>
     <div class="mrow"><label class="opt" style="margin:0"><input type="checkbox" id="retexPbr"> PBR materials</label></div>`,
    async () => {
      const prompt = $('retexPrompt').value.trim();
      if (!prompt) { toast('Describe the texture style first'); return; }
      await derive(j.id, 'meshy-retexture', { text_style_prompt: prompt, pbr: $('retexPbr').checked });
    });
  $('modalCost').textContent = 'Estimated cost: $0.30';
}

export { closeModal, openModal, openRemeshModal, openRetexModal, openRigModal };
