import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { APPLICATIONS, plainText } from './site-schema.mjs'

const escape = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function artFor(path) {
  if (path.startsWith('/gallery/')) return '/sprout/'+path.split('/').pop()+'.gif'
  if (/meshforge|3d-model|model-to-game/.test(path)) return '/studio-meshforge-orc.webp'
  if (/sprite|puppeteer/.test(path)) return '/sprite-puppeteer-orc-pixel-still.webp'
  if (/pixel|gallery|aseprite/.test(path)) return '/pixelforge-knight.gif'
  return '/pixelforge-noir-before.webp'
}

async function makeCard(path,title,filename) {
  const art=artFor(path)
  const badge=art.includes('knight')?'#ff93bc':art.includes('orc')?'#82dfc9':'#ffd36e'
  const lines=['']
  for (const word of title.split(/\s+/)) {
    if(lines.at(-1).length+word.length>19 && lines.at(-1)) lines.push('')
    lines[lines.length-1]=(lines.at(-1)+' '+word).trim()
  }
  const size=Math.min(57,Math.floor(360/lines.length),Math.floor(1050/Math.max(...lines.map(l=>l.length))))
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#151622"/>
    <rect x="738" y="50" width="414" height="530" rx="42" fill="#f6f3ec"/>
    <path d="M84 68l22 22-22 22-22-22Z" fill="${badge}"/>
    <g font-family="DejaVu Sans,Arial,sans-serif" font-weight="bold">
    <text x="126" y="102" font-size="34" fill="${badge}">Keyframe.it Studio</text>
    ${lines.map((l,i)=>`<text x="62" y="${337+(i-(lines.length-1)/2)*size*1.18}" font-size="${size}" fill="#fffaf0">${escape(l)}</text>`).join('')}
    <text x="64" y="553" font-size="23" fill="${badge}">${escape('keyframe.it.com'+path)}</text></g></svg>`
  const png=await sharp('public'+art).resize(400,500,{fit:'contain',background:'#00000000',kernel:art.endsWith('.gif')?'nearest':'lanczos3'}).png().toBuffer()
  await sharp(Buffer.from(svg)).composite([{input:png,left:745,top:65}]).png().toFile(filename)
}

export async function buildSocial(paths,origin) {
  mkdirSync('public/social',{recursive:true})
  const urls=[]
  const names=new Set()
  for(const path of paths){
    const app=APPLICATIONS.some(app=>app.path===path)
    const file=path==='/'?'index.html':path==='/player'?'player.html':'public'+path+(app?'/index.html':'.html')
    let html=readFileSync(file,'utf8')
    const title=plainText(html.match(/<title>([^<]+)<\/title>/i)[1]).replace(/ · Keyframe.it Studio$/,'')
    const src='/social/'+(path.slice(1).replaceAll('/','-')||'home')+'.png'
    if(names.has(src)) throw Error('Duplicate preview '+src)
    names.add(src)
    await makeCard(path,title,'public'+src)
    const meta=`<meta property="og:image" content="${origin}${src}"><meta property="og:image:alt" content="${escape(title)}"><meta name="twitter:image" content="${origin}${src}">`
    html=html.replace(/<meta (?:property="og:image(?::alt)?"|name="twitter:image")[^>]*>/gi,'')
      .replace(/^[ \t]+$/gm,'').replace(/<meta property="og:image:(?:width|height|type)"[^>]*>/g,'')
      .replace(/^[ \t]+$/gm,'').replace(/\n{3,}/g,'\n\n')
      .replace('</head>',meta+'<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/png"></head>').replaceAll(origin+'/og-image.png',origin+src)
    writeFileSync(file,html)
    const images=new Set()
    for(const [,url] of html.matchAll(/<img\b[^>]*?\bsrc="(\/[\w./-]+\.(?:png|jpe?g|webp|gif))"/gi)){
      if(!/favicon|icon-192|logo\.png|banner|advert/i.test(url)&&existsSync('public'+url)) images.add(url)
    }
    const entries=[...images].map(url=>`<image:image><image:loc>${origin}${url}</image:loc></image:image>`).join('')
    urls.push(`  <url><loc>${origin}${path}</loc>${entries}</url>`)
  }
  writeFileSync('public/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`)
}
