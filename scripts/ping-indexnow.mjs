// Notify IndexNow-enabled engines (Bing, Yandex, Naver, Seznam, Yep — NOT Google) that
// the site changed. No account needed: the key file at public/<key>.txt proves ownership.
// Run after a meaningful deploy: `npm run ping-indexnow`. Etiquette per indexnow.org: only
// ping when content actually changed, and not more than once per 5 minutes per URL.
const KEY = 'a3bac2723ff1fc140982840d282edf8d'
const URLS = [
  'https://www.keyframe.it.com/',
  'https://www.keyframe.it.com/spine-alternative',
  'https://www.keyframe.it.com/pixi-spine',
  'https://www.keyframe.it.com/slot-symbol-animation',
]

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'www.keyframe.it.com', key: KEY, urlList: URLS }),
})
console.log(`IndexNow ping for ${URLS.length} URLs: HTTP ${res.status}${res.status === 200 || res.status === 202 ? ' (accepted)' : ''}`)
