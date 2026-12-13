/* Keyframe.it Studio switcher, shared by every tool. A file, not inline, because the site's CSP
   forbids inline scripts. Put a placeholder anywhere:
     <button data-studio-switch="pixelforge"></button>   (keyframe | puppeteer | meshforge | pixelforge | site)
   and it becomes "⁘ Keyframe.it Studio ▾", opening a menu of the four tools, the docs and home.
   window.KeyframeStudio.mount(el, current) does the same for elements made later (the 2D editor). */
(function () {
  var TOOLS = [
    { id: 'keyframe', cls: 'kf', name: 'Keyframe.it', what: '2D skeletal animation, like Spine', href: '/?editor=1', docs: '/docs/keyframe-it' },
    { id: 'puppeteer', cls: 'pp', name: 'Sprite Puppeteer', what: 'Rig, play-test and export pixel sprites', href: '/sprite-puppeteer', docs: '/docs/sprite-puppeteer' },
    { id: 'meshforge', cls: 'mf', name: 'MeshForge', what: 'Photo or prompt to a rigged 3D model', href: '/meshforge', docs: '/docs/meshforge' },
    { id: 'pixelforge', cls: 'px', name: 'PixelForge', what: 'Any picture or animation to pixel art', href: '/pixelforge', docs: '/docs/pixelforge' },
  ];
  var menu = null, owner = null;

  function build() {
    menu = document.createElement('div');
    menu.className = 'studio-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    var html = '<div class="studio-head">Keyframe.it Studio</div>';
    TOOLS.forEach(function (t) {
      html += '<a role="menuitem" class="studio-t-' + t.cls + '" data-id="' + t.id + '" href="' + t.href + '"><i class="dot"></i><b>' + t.name + '</b><span class="here"></span><small>' + t.what + '</small></a>';
    });
    html += '<a role="menuitem" class="studio-coffee" href="https://buymeacoffee.com/0daygames" target="_blank" rel="noopener"><span aria-hidden="true">☕</span><span><b>Buy me a coffee</b><small>Every tool here is free. A coffee keeps them that way.</small></span></a>';
    html += '<div class="studio-foot"><a role="menuitem" href="/studio" target="_blank" rel="noopener">Your studio</a><a role="menuitem" href="/updates" target="_blank" rel="noopener">What’s new</a><a role="menuitem" href="/showcase" target="_blank" rel="noopener">Showcase</a><a role="menuitem" href="/shares" target="_blank" rel="noopener">Shared links</a><a role="menuitem" data-studio-feedback href="/feedback" target="_blank" rel="noopener">Feedback</a><a role="menuitem" href="/">Studio home</a><a role="menuitem" data-docs href="/docs">Docs</a><a role="menuitem" href="/docs/faq">FAQ</a><a role="menuitem" data-contribute href="/contribute#first-tasks" target="_blank" rel="noopener">Contribute ↗</a></div>';
    menu.innerHTML = html;
    document.body.appendChild(menu);
    menu.addEventListener('keydown', function (e) {
      var items = [].slice.call(menu.querySelectorAll('a'));
      var i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'Tab') close(false);
    });
    document.addEventListener('pointerdown', function (e) {
      if (!menu.hidden && !menu.contains(e.target) && (!owner || !owner.contains(e.target))) close(false);
    }, true);
    window.addEventListener('resize', function () { close(false); });
    window.addEventListener('blur', function () { close(false); });
  }

  function open(btn) {
    if (!menu) build();
    owner = btn;
    var cur = btn.getAttribute('data-studio-switch');
    [].forEach.call(menu.querySelectorAll('a[data-id]'), function (a) {
      var here = a.getAttribute('data-id') === cur;
      if (here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      a.querySelector('.here').textContent = here ? 'you are here' : '';
      // other tools open in a new tab, so the work open here stays open
      if (here || cur === 'site') { a.removeAttribute('target'); a.removeAttribute('rel'); }
      else { a.target = '_blank'; a.rel = 'noopener'; }
    });
    var feedback = menu.querySelector('[data-studio-feedback]');
    feedback.href = '/feedback?tool=' + ({keyframe:'keyframe-it',puppeteer:'sprite-puppeteer',meshforge:'meshforge',pixelforge:'pixelforge'}[cur] || 'studio');
    var t = TOOLS.filter(function (x) { return x.id === cur; })[0];
    menu.querySelector('[data-docs]').href = t ? t.docs : '/docs';
    var contribute = menu.querySelector('[data-contribute]');
    contribute.href = '/contribute' + (t ? '?tool=' + t.docs.split('/').pop() : '') + '#first-tasks';
    contribute.setAttribute('aria-label', t ? 'Contribute to ' + t.name : 'Contribute to the Studio');
    menu.hidden = false;
    var r = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
    var left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    btn.setAttribute('aria-expanded', 'true');
    var first = menu.querySelector('a[aria-current]') || menu.querySelector('a');
    if (first) first.focus({ preventScroll: true });
  }
  function close(refocus) {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (owner) { owner.setAttribute('aria-expanded', 'false'); if (refocus) owner.focus(); }
  }

  function mount(el, current) {
    if (!el || el.getAttribute('data-studio-mounted')) return;
    if (current) el.setAttribute('data-studio-switch', current);
    el.setAttribute('data-studio-mounted', '1');
    el.classList.add('studio-switch');
    if (el.tagName === 'BUTTON') el.type = 'button';
    el.setAttribute('aria-haspopup', 'menu');
    el.setAttribute('aria-expanded', 'false');
    el.title = el.title || 'Keyframe.it Studio: switch tools, docs and FAQ';
    var compact = el.hasAttribute('data-studio-compact');  // dots + caret only, for a full toolbar
    if (compact) el.classList.add('studio-switch-compact');
    el.innerHTML = '<span class="studio-dots" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' + (compact ? '' : '<span class="studio-label">Keyframe.it Studio</span>') + '<span class="studio-caret" aria-hidden="true">▾</span>';
    el.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (menu && !menu.hidden && owner === el) close(false); else open(el);
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); open(el); }
    });
  }
  function mountAll() { [].forEach.call(document.querySelectorAll('[data-studio-switch]'), function (el) { mount(el); }); }
  window.KeyframeStudio = { mount: mount, tools: TOOLS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else mountAll();
})();
