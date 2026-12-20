'use strict';
/* Tabs along the top of the right-hand panel. Each mode's cards are grouped and one group shows at a time;
   the Sprite card is shared by every mode. Cards say which group they belong to with data-tab. */
const ITABS = {
  animate: [['moves', 'Moves'], ['clips', 'Clips'], ['boxes', 'Boxes & events'], ['polish', 'Polish'], ['export', 'Export'], ['looks', 'Looks'], ['sprite', 'Sprite']],
  rig: [['skeleton', 'Skeleton'], ['parts', 'Parts'], ['extras', 'Face & FX'], ['sprite', 'Sprite']],
  edit: [['pose', 'Pose'], ['pixels', 'Pixels'], ['describe', 'Describe'], ['sprite', 'Sprite']],
  play: [['arena', 'Arena'], ['controls', 'Controls'], ['sprite', 'Sprite']]
};
const ITAB_CUR = (() => { try { return JSON.parse(localStorage.getItem('sp-itabs') || '{}') || {}; } catch (e) { return {}; } })();
const itabUsable = c => !(document.body.dataset.flip === '1' ? c.classList.contains('rig-only') : c.classList.contains('flip-only'));   // sprite-sheet characters hide rig cards
function syncITabs() {
  const mode = APP.mode, panel = $('panel-' + mode); if (!panel) return;
  const cards = [...panel.querySelectorAll(':scope > .card[data-tab]'), $('spriteCard')];
  const tabs = (ITABS[mode] || []).filter(([id]) => cards.some(c => c.dataset.tab === id && itabUsable(c)));
  let cur = ITAB_CUR[mode]; if (!tabs.some(([id]) => id === cur)) cur = tabs.length ? tabs[0][0] : null;
  const bar = $('itabs');
  bar.innerHTML = tabs.map(([id, name]) => `<button type="button" role="tab" data-t="${id}" aria-selected="${id === cur}" tabindex="${id === cur ? 0 : -1}">${name}</button>`).join('');
  bar.hidden = tabs.length < 2;
  for (const c of document.querySelectorAll('#inspector .card[data-tab]')) c.classList.toggle('itab-off', !!cur && c.dataset.tab !== cur);
}
/* open a group from code (for example after a load that needs the Sprite card) */
function showITab(id) { if (id !== 'boxes' && typeof BOX_TOOL === 'object') { BOX_TOOL.armed = false; BOX_TOOL.drag = null; $('bDrawBox').setAttribute('aria-pressed', 'false'); } if ((id === 'boxes' || id === 'clips') && APP.S) { seek(studio.t); if (id === 'boxes') { SET.boxes = true; $('cBoxes').checked = true; } } ITAB_CUR[APP.mode] = id; try { if (!window.sparringOnly) localStorage.setItem('sp-itabs', JSON.stringify(ITAB_CUR)); } catch (e) { } syncITabs(); }
$('itabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; showITab(b.dataset.t); $('inspector').scrollTop = 0; });
$('itabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const bs = [...$('itabs').querySelectorAll('[data-t]')], i = bs.findIndex(b => b.getAttribute('aria-selected') === 'true');
  const n = bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; if (!n) return;
  e.preventDefault(); e.stopPropagation(); showITab(n.dataset.t); $('itabs').querySelector(`[data-t="${n.dataset.t}"]`)?.focus();
});
new MutationObserver(syncITabs).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'data-flip'] });
syncITabs();
