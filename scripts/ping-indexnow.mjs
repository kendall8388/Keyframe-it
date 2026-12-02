// Notify IndexNow-enabled engines (Bing, Yandex, Naver, Seznam, Yep — NOT Google) that
// the site changed. No account needed: the key file at public/<key>.txt proves ownership.
// Run after a meaningful deploy: `npm run ping-indexnow`. Etiquette per indexnow.org: only
// ping when content actually changed, and not more than once per 5 minutes per URL.
const KEY = 'a3bac2723ff1fc140982840d282edf8d' // gitleaks:allow -- public domain-verification value
import { readFileSync } from 'node:fs'
const URLS = [
  'https://www.keyframe.it.com/',
  'https://www.keyframe.it.com/examples',
  'https://www.keyframe.it.com/learn',
  ...JSON.parse(readFileSync('content/examples.json','utf8')).map(e => `https://www.keyframe.it.com/examples/${e.id}`),
  ...JSON.parse(readFileSync('content/guides.json','utf8')).map(e => `https://www.keyframe.it.com/learn/${e.id}`),
]

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'www.keyframe.it.com', key: KEY, urlList: URLS }),
})
console.log(`IndexNow ping for ${URLS.length} URLs: HTTP ${res.status}${res.status === 200 || res.status === 202 ? ' (accepted)' : ''}`)
