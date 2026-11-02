// Only non-personal, allowlisted activity reaches the site's existing analytics.
(() => {
  if (!['www.keyframe.it.com', 'keyframe.it.com'].includes(location.hostname)) return;
  // Opt in only after enabling custom-event reporting on a supported analytics plan.
  if (document.querySelector('meta[name="puppeteer-events"]')?.content !== 'enabled') return;
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  const values = { format: new Set(['sheet','godot','unity','gm','frames','spine','gif','looks']), kind: new Set(['sheet','rigged','image','layered','project']), sample: new Set(['orc','knight','golem']) };
  const events = new Set(['import_complete', 'sample_open', 'play_test', 'export_complete', 'export_cancel', 'export_error']);
  document.addEventListener('puppeteer:usage', event => {
    const name = event.detail?.name?.replace(/^puppeteer_/, '');
    if (!events.has(name)) return;
    const data = {};
    for (const key of ['format', 'kind', 'sample']) {
      const value = event.detail.properties?.[key];
      if (values[key].has(value)) data[key] = value;
    }
    try { window.va('event', { name: `puppeteer_${name}`, data }); } catch (_) { }
  });
})();
