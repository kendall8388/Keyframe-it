// Browser edition entry point (the local edition loads js/main.js straight away instead).
//  1. answer the page's fetch('/api/…') calls in the page (backend.js) — the same routes app.py has
//  2. register web-sw.js so <img>, texture loads and download links find library files too
//  3. add the fal key button, reconnect any paid jobs left running, then start the app
import { handle, isApiPath, resumeJobs } from './backend.js';
import { initKeyUI } from './keyui.js';
import { initPuppeteerSink } from './puppeteer.js';

const realFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const href = input instanceof Request ? input.url : String(input);
  const url = new URL(href, location.href);
  if (url.origin === location.origin && isApiPath(url.pathname)) {
    return handle(new Request(input instanceof Request ? input : url.href, init));
  }
  return realFetch(input, init);
};

async function serviceWorker() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    await navigator.serviceWorker.register('web-sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return true;
    // first visit: the worker claims this page as it activates
    return await new Promise(res => {
      navigator.serviceWorker.addEventListener('controllerchange', () => res(true), { once: true });
      setTimeout(() => res(!!navigator.serviceWorker.controller), 4000);
    });
  } catch (e) { console.warn('MeshForge: service worker unavailable', e); return false; }
}

const swOk = await serviceWorker();
initKeyUI();
await import('../main.js');
initPuppeteerSink();
resumeJobs().catch(e => console.warn('MeshForge: could not resume jobs', e));
if (!swOk) {
  const { toast } = await import('../util.js');
  toast('This browser blocks service workers here (private window?), so thumbnails, textures and downloads from the library may not load. A normal window works best.', 'info');
}
