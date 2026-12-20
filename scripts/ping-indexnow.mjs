// Notify IndexNow-enabled engines (Bing, Yandex, Naver, Seznam, Yep — NOT Google) that
// the site changed. No account needed: the key file at public/<key>.txt proves ownership.
// Run after a meaningful deploy: `npm run ping-indexnow`. Etiquette per indexnow.org: only
// ping when content actually changed, and not more than once per 5 minutes per URL.
const KEY = 'a3bac2723ff1fc140982840d282edf8d' // gitleaks:allow -- public domain-verification value
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const git = (...args)=>execFileSync('git',args,{encoding:'utf8'})
const origin='https://www.keyframe.it.com'
function paths(xml){
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([,url])=>{
    const u=new URL(url)
    if(u.origin!==origin || u.search || u.hash) throw Error('Unexpected URL '+url)
    return u.pathname
  })
}
const current=paths(readFileSync('public/sitemap.xml','utf8'))
const base=process.argv.find(arg=>arg.startsWith('--base='))?.slice(7)
let changed=current
if(base){
  if(!/^[a-f0-9]{40}$/.test(base)) throw Error('Expected previous production commit')
  const previous=paths(git('show',base+':public/sitemap.xml'))
  const files=git('diff','--no-renames','--name-only',base,'HEAD').trim().split('\n')
  changed=[...new Set([...current,...previous])].filter(path=>{
    if(!previous.includes(path)||!current.includes(path)) return true
    const name=path.slice(1)
    const file=path==='/'?'index.html':path==='/player'?'player.html':'public'+path+'.html'
    if(files.includes(file)) return true
    if(['pixelforge','meshforge','sprite-puppeteer'].includes(name))
      return files.some(f=>f.startsWith(name+'-source/')||f==='scripts/sync-'+name+'.mjs')
    if(path==='/'||path==='/player') return files.some(f=>f.startsWith('src/'))
    if(!files.some(f=>f.startsWith('public/') || f.startsWith('scripts/'))) return false
    const page=readFileSync(file,'utf8')
    return files.some(f=>
      (f.startsWith('public/')&&!f.endsWith('.html')&&page.includes('"'+f.slice(6)+'"')) ||
      (f==='scripts/gallery.mjs'&&page.includes('/sprout/')) ||
      (f==='scripts/site-social.mjs'&&page.includes('/social/')))
  })
}
const URLS=changed.map(path=>origin+path)
console.log('Changed public pages',URLS)
if(!URLS.length || process.argv.includes('--dry-run')) process.exit(0)
const proof=await fetch(origin+'/'+KEY+'.txt')
if(!proof.ok || (await proof.text()).trim()!==KEY) throw Error('Production key verification failed')
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST', signal: AbortSignal.timeout(30000),
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: 'www.keyframe.it.com', key: KEY, urlList: URLS }),
})
console.log(`IndexNow ping for ${URLS.length} URLs: HTTP ${res.status}${res.status === 200 || res.status === 202 ? ' (accepted)' : ''}`)
if (![200,202].includes(res.status)) process.exitCode=1
