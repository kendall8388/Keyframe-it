import { del, head, put, BlobNotFoundError } from '@vercel/blob'
import { createHash, timingSafeEqual } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { validateShareDoc } from '../server/shareValidation.mjs'

const origin = 'https://www.keyframe.it.com'
const idPattern = /^[a-f0-9]{32}$/
const managementPattern = /^[a-f0-9]{64}$/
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
  const contentId = createHash('sha256').update(token).update(image).digest('hex').slice(0,32)
  if (body.managementToken != null && (typeof body.managementToken !== 'string' || !managementPattern.test(body.managementToken))) throw new Error('Invalid management key.')
  const managementHash = body.managementToken ? createHash('sha256').update(body.managementToken).digest('hex') : null
  // A fresh creator capability gives each publication its own immutable identity.
  // Its random secret is never written to a public blob or returned in a URL.
  const id = managementHash ? managementHash.slice(0,32) : contentId
  return {id, contentId, token, image, title, managementHash}
}
function hasManagementKey(secret, expected) {
  if (typeof secret !== 'string' || typeof expected !== 'string' || !managementPattern.test(secret) || !managementPattern.test(expected)) return false
  const actual = createHash('sha256').update(secret).digest()
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'))
}
export function createShareHandler(storage = { head, put, del }, read = fetch) {
 const requests = new Map()
 const readRecord = async path => {
   let blob
   try { blob = await storage.head(path) } catch (error) { if (error instanceof BlobNotFoundError || error?.name === 'BlobNotFoundError') return null; throw error }
   const response = await read(blob.url, { cache: 'no-store' })
   if (!response.ok) throw new Error('Snapshot unavailable')
   return response.json()
 }
 const revoked = id => readRecord(`shares/${id}/unpublished.json`)
 const removeArtwork = id => storage.del([`shares/${id}/snapshot.json`, `shares/${id}/preview.png`, `shares/${id}/publication.json`])
 return async function handler(req,res) {
  // Management must take effect on the next request to a Studio share URL.
  // Copies downloaded elsewhere, and external social caches, cannot be recalled.
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('Vercel-CDN-Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return res.status(503).json({error:'Hosted sharing is not configured. Use a snapshot link instead.'})
  try {
    if (req.method === 'POST' || req.method === 'DELETE') {
      if (req.headers.origin !== origin && req.headers.origin !== 'https://keyframe.it.com') return res.status(403).json({error:'Create share links from Keyframe.it.'})
      // A small per-instance burst guard supplements Vercel's platform firewall.
      const now = Date.now(), ip = String(req.headers['x-real-ip'] ?? req.headers['x-forwarded-for'] ?? 'unknown')
      for (const [key,value] of requests) if (value.until < now) requests.delete(key)
      const key = `${req.method}:${ip}`, bucket = requests.get(key) ?? {count:0,until:now+3600000}
      if (++bucket.count > (req.method === 'DELETE' ? 30 : 10) || requests.size > 5000) return res.status(429).json({error:'Too many share requests. Try later or use a snapshot link.'})
      requests.set(key,bucket)
    }
    if (req.method === 'DELETE') {
      const id = String(req.query.id ?? ''), secret = req.body?.managementToken
      if (!idPattern.test(id) || typeof secret !== 'string' || !managementPattern.test(secret)) return res.status(403).json({error:'This browser does not have the management key for that link.'})
      const gone = await revoked(id), snapshot = gone ? null : await readRecord(`shares/${id}/snapshot.json`)
      const publication = !gone && !snapshot ? await readRecord(`shares/${id}/publication.json`) : null
      const expected = gone?.managementHash || snapshot?.managementHash || publication?.managementHash
      // A pending upload may have an unknown outcome. Its capability-derived ID
      // permits cancellation before publication, without granting ownership of legacy links.
      const ownPending = !gone && !snapshot && !publication && createHash('sha256').update(secret).digest('hex').slice(0,32) === id
      if (!ownPending && !hasManagementKey(secret, expected)) return res.status(403).json({error:'This browser does not have the management key for that link.'})
      if (!gone) await storage.put(`shares/${id}/unpublished.json`,JSON.stringify({managementHash:expected || createHash('sha256').update(secret).digest('hex'),unpublishedAt:Date.now()}),{access:'public',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json',cacheControlMaxAge:60})
      await removeArtwork(id)
      return res.status(200).json({ok:true,id,status:'unpublished'})
    }
    if (req.method === 'POST') {
      let upload
      try { upload = parseUpload(req.body) } catch {return res.status(400).json({error:'The snapshot or thumbnail is invalid or too large.'})}
      const {id, contentId, token, image, title, managementHash} = upload
      if (await revoked(id)) return res.status(410).json({error:'This link was unpublished. Create a new share to publish again.'})
      const existing = await readRecord(`shares/${id}/snapshot.json`)
      if (existing && existing.contentId && existing.contentId !== contentId) return res.status(409).json({error:'This share is a fixed snapshot. Create a new link for different artwork.'})
      if (!existing) {
        // Atomically bind a new capability to its first payload before any artwork
        // writes. Concurrent retries with different contents cannot replace it.
        let publication = await readRecord(`shares/${id}/publication.json`)
        if (!publication) {
          try { await storage.put(`shares/${id}/publication.json`,JSON.stringify({contentId,managementHash}),{access:'public',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'}); publication = {contentId,managementHash} }
          catch (error) { publication = await readRecord(`shares/${id}/publication.json`); if (!publication) throw error }
        }
        if (publication.contentId !== contentId || publication.managementHash !== managementHash) return res.status(409).json({error:'This share is a fixed snapshot. Create a new link for different artwork.'})
        const thumbnail = await storage.put(`shares/${id}/preview.png`,image,{access:'public',addRandomSuffix:false,allowOverwrite:true,contentType:'image/png'})
        await storage.put(`shares/${id}/snapshot.json`,JSON.stringify({token,title,thumbnail:thumbnail.url,contentId,...(managementHash?{managementHash}:{})}),{access:'public',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'})
      }
      // A simultaneous unpublish wins over a still-finishing upload.
      if (await revoked(id)) { await removeArtwork(id); return res.status(410).json({error:'This link was unpublished.'}) }
      return res.status(201).json({id,url:`${origin}/s/${id}`,managed:!!managementHash})
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({error:'Method not allowed'})
    const id = String(req.query.id ?? '')
    if (!idPattern.test(id)) return res.status(400).json({error:'Invalid share ID'})
    if (await revoked(id)) {
      if (req.query.data === '1' || req.method === 'HEAD') return res.status(410).json({error:'This shared animation was unpublished by its creator.'})
      res.setHeader('Content-Type','text/html; charset=utf-8')
      return res.status(410).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Preview unpublished · Keyframe.it Studio</title><link rel="stylesheet" href="/discovery.css"><script src="/theme.js"></script></head><body><header class="site-nav"><a class="brand-link" href="/">Keyframe.it Studio</a><a href="/examples">Explore animations</a></header><main class="article"><p class="eyebrow">Off stage for now</p><h1>This preview was unpublished.</h1><p>Its creator has taken this Studio link offline.</p><a class="button primary" href="/examples">Find something else to make your own →</a></main></body></html>`)
    }
    const snapshot = await readRecord(`shares/${id}/snapshot.json`)
    if (!snapshot) return res.status(404).json({error:'This shared animation is unavailable.'})
    if (req.query.data === '1') return res.status(200).json({token:snapshot.token})
    const title = escape(snapshot.title), url = `${origin}/s/${id}`, thumbnail = escape(snapshot.thumbnail)
    res.setHeader('Content-Type','text/html; charset=utf-8')
    return res.status(200).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Keyframe.it</title><meta name="robots" content="noindex,follow"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="Watch this animation and remix it in the free Keyframe.it editor."><meta property="og:url" content="${url}"><meta property="og:image" content="${thumbnail}"><meta name="twitter:card" content="summary_large_image"><link rel="stylesheet" href="/discovery.css"></head><body><header class="site-nav"><a class="brand-link" href="/?tour=1">Keyframe.it</a><a href="/examples">More animations</a></header><main class="article"><h1 id="share-title">${title}</h1><div class="preview"><canvas width="600" height="600" aria-label="Shared animation preview"></canvas><div class="preview-bottom"><label>Clip <select id="share-clip" aria-label="Animation clip"></select></label><button id="share-play" disabled>Play</button></div></div><p id="share-status" role="status">Loading snapshot…</p><a id="share-remix" class="button primary" hidden>Remix in Keyframe.it ↗</a><p>Anyone with this link can view and remix this snapshot. Shared artwork is flattened. <a href="/?editor=1">Create your own animation</a>.</p></main><script type="module" src="/share.js"></script></body></html>`)
  } catch {
    return res.status(503).json({error:req.method === 'DELETE' ? 'Could not finish unpublishing. Keep the management key and try again.' : req.method === 'POST' ? 'Could not host this preview. Use a snapshot link or try later.' : 'This shared animation is temporarily unavailable.'})
  }
 }
}
export default createShareHandler()
