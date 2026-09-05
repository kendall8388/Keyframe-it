import { head, put } from '@vercel/blob'
import { createHash } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { validateShareDoc } from '../server/shareValidation.mjs'

const origin = 'https://www.keyframe.it.com'
const idPattern = /^[a-f0-9]{32}$/
const requests = new Map()
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function parseUpload(body) {
  if (!body || typeof body.token !== 'string' || body.token.length > 64000 || !/^[\w-]+$/.test(body.token)) throw new Error('Invalid snapshot.')
  const text = gunzipSync(Buffer.from(body.token,'base64url'), {maxOutputLength:2_000_000}).toString('utf8')
  const doc = validateShareDoc(text)
  const token = gzipSync(JSON.stringify(doc)).toString('base64url')
  if (typeof body.thumbnail !== 'string' || body.thumbnail.length > 400_000 || !body.thumbnail.startsWith('data:image/png;base64,')) throw new Error('Invalid thumbnail.')
  const image = Buffer.from(body.thumbnail.slice(22), 'base64')
  if (image.length < 33 || image.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' || image.toString('ascii',12,16) !== 'IHDR') throw new Error('Invalid PNG.')
  const w = image.readUInt32BE(16), h = image.readUInt32BE(20)
  if (!w || !h || w > 1200 || h > 1200) throw new Error('Thumbnail is too large.')
  const title = String(doc.name || 'Shared animation').slice(0,120)
  const id = createHash('sha256').update(token).update(image).digest('hex').slice(0,32)
  return {id, token, image, title}
}
async function readSnapshot(id) {
  const blob = await head(`shares/${id}/snapshot.json`)
  const response = await fetch(blob.url)
  if (!response.ok) throw new Error('Snapshot unavailable')
  return response.json()
}
export default async function handler(req,res) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return res.status(503).json({error:'Hosted sharing is not configured. Use a snapshot link instead.'})
  try {
    if (req.method === 'POST') {
      if (req.headers.origin !== origin && req.headers.origin !== 'https://keyframe.it.com') return res.status(403).json({error:'Create share links from Keyframe.it.'})
      // A small per-instance burst guard supplements Vercel's platform firewall.
      const now = Date.now(), ip = String(req.headers['x-real-ip'] ?? req.headers['x-forwarded-for'] ?? 'unknown')
      for (const [key,value] of requests) if (value.until < now) requests.delete(key)
      const bucket = requests.get(ip) ?? {count:0,until:now+3600000}
      if (++bucket.count > 10 || requests.size > 5000) return res.status(429).json({error:'Too many share requests. Try later or use a snapshot link.'})
      requests.set(ip,bucket)
      let upload
      try { upload = parseUpload(req.body) } catch {return res.status(400).json({error:'The snapshot or thumbnail is invalid or too large.'})}
      const {id, token, image, title} = upload
      // Content-derived names make retries idempotent and keep published snapshots immutable.
      try {await head(`shares/${id}/snapshot.json`)} catch {
        const thumbnail = await put(`shares/${id}/preview.png`,image,{access:'public',addRandomSuffix:false,allowOverwrite:true,contentType:'image/png'})
        await put(`shares/${id}/snapshot.json`,JSON.stringify({token,title,thumbnail:thumbnail.url}),{access:'public',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'})
      }
      return res.status(201).json({url:`${origin}/s/${id}`})
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({error:'Method not allowed'})
    const id = String(req.query.id ?? '')
    if (!idPattern.test(id)) return res.status(400).json({error:'Invalid share ID'})
    const snapshot = await readSnapshot(id)
    res.setHeader('Cache-Control','public, max-age=300, s-maxage=86400')
    if (req.query.data === '1') return res.status(200).json({token:snapshot.token})
    const title = escape(snapshot.title), url = `${origin}/s/${id}`, thumbnail = escape(snapshot.thumbnail)
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.status(200).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Keyframe.it</title><meta name="robots" content="noindex,follow"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="Watch this animation and remix it in the free Keyframe.it editor."><meta property="og:url" content="${url}"><meta property="og:image" content="${thumbnail}"><meta name="twitter:card" content="summary_large_image"><link rel="stylesheet" href="/discovery.css"></head><body><header class="site-nav"><a class="brand-link" href="/?tour=1">Keyframe.it</a><a href="/examples">More animations</a></header><main class="article"><h1 id="share-title">${title}</h1><div class="preview"><canvas width="600" height="600" aria-label="Shared animation preview"></canvas><div class="preview-bottom"><label>Clip <select id="share-clip" aria-label="Animation clip"></select></label><button id="share-play" disabled>Play</button></div></div><p id="share-status" role="status">Loading snapshot…</p><a id="share-remix" class="button primary" hidden>Remix in Keyframe.it ↗</a><p>Anyone with this link can view and remix this snapshot. Shared artwork is flattened. <a href="/?editor=1">Create your own animation</a>.</p></main><script type="module" src="/share.js"></script></body></html>`)
  } catch {
    return res.status(req.method === 'POST' ? 503 : 404).json({error:req.method === 'POST' ? 'Could not host this preview. Use a snapshot link or try later.' : 'This shared animation is unavailable.'})
  }
}
