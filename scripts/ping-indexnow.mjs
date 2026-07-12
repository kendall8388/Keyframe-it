// Notify IndexNow-enabled engines (Bing, Yandex, Naver, Seznam, Yep — NOT Google) that
// the site changed. No account needed: the key file at public/<key>.txt proves ownership.
// Run after a meaningful deploy: `npm run ping-indexnow`. Etiquette per indexnow.org: only
// ping when content actually changed, and not more than once per 5 minutes per URL.
const KEY = 'a3bac2723ff1fc140982840d282edf8d'
const URL = 'https://www.keyframe.it.com/'

const res = await fetch(`https://api.indexnow.org/indexnow?url=${encodeURIComponent(URL)}&key=${KEY}`)
console.log(`IndexNow ping for ${URL}: HTTP ${res.status}${res.status === 200 || res.status === 202 ? ' (accepted)' : ''}`)
