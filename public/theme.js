/* Keyframe.it Studio: one light/dark setting for every page (home, guides, the 2D editor,
   Sprite Puppeteer and MeshForge). Load it in <head> as a plain script so the right colours are
   there on first paint (a file, not inline, because the site's CSP forbids inline scripts).

   localStorage "keyframe.theme" = "light" | "dark"; absent = follow the system.
   Sets <html data-theme="light|dark"> (always the resolved theme) and color-scheme, keeps
   <meta name="theme-color"> in step, wires any [data-theme-toggle] button, follows OS changes
   and other tabs, and exposes window.KeyframeTheme { mode(), resolved(), set(mode), toggle() }.
   Changes fire a "keyframe:theme" event on window with detail { theme, mode }. */
(function () {
  var KEY = 'keyframe.theme';
  var root = document.documentElement;
  var media = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  var memo = null;  // used when the browser blocks storage
  function stored() {
    try { var t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null; } catch (e) { return memo; }
  }
  function system() { return media && media.matches ? 'light' : 'dark'; }
  function resolved() { return stored() || system(); }
  function label(btn, t) {
    var next = t === 'light' ? 'dark' : 'light';
    btn.textContent = t === 'light' ? '☾' : '☀';
    btn.title = 'Switch to ' + next + ' mode';
    btn.setAttribute('aria-label', btn.title);
  }
  function apply() {
    var t = resolved();
    root.dataset.theme = t;
    root.style.colorScheme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f3f0e8' : '#11131b');
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) label(btns[i], t);
    try { window.dispatchEvent(new CustomEvent('keyframe:theme', { detail: { theme: t, mode: stored() || 'system' } })); } catch (e) { /* old browsers */ }
  }
  function set(mode) {
    try {
      if (mode === 'light' || mode === 'dark') localStorage.setItem(KEY, mode);
      else localStorage.removeItem(KEY);
    } catch (e) { memo = mode === 'light' || mode === 'dark' ? mode : null; }  /* storage blocked: this page only */
    apply();
  }
  function toggle() { set(resolved() === 'light' ? 'dark' : 'light'); }
  window.KeyframeTheme = { mode: function () { return stored() || 'system'; }, resolved: resolved, set: set, toggle: toggle };
  apply();
  if (media) {
    var onChange = function () { if (!stored()) apply(); };
    if (media.addEventListener) media.addEventListener('change', onChange); else if (media.addListener) media.addListener(onChange);
  }
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) apply(); });
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (b) { e.preventDefault(); toggle(); }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
