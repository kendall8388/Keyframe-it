// MeshForge (browser edition) download fallback. MeshForge fetches a finished model straight from
// the provider's CDN; fal.ai's CDN allows that from a web page, but a few model providers host
// their files on servers that don't. For those, the page asks this function to fetch the PUBLIC
// result URL instead. It never sees the visitor's fal key (results are public links), only fetches
// from the hosts below, and only for requests coming from this site.
export const config = { runtime: 'edge' }

const ALLOWED = [
  /(^|\.)fal\.media$/,
  /(^|\.)fal\.ai$/,
  /(^|\.)fal\.run$/,
  /^storage\.googleapis\.com$/,
  /(^|\.)meshy\.ai$/,
  /(^|\.)tripo3d\.(ai|com)$/,
  /(^|\.)hyper3d\.(ai|com)$/,
]
const MAX_BYTES = 250 * 1024 * 1024

export default async function handler(request) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  // same-site only: this is a fallback for MeshForge's own downloads, not an open proxy
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return new Response('Forbidden', { status: 403 })
  let target
  try { target = new URL(new URL(request.url).searchParams.get('url') || '') } catch { return new Response('Bad url', { status: 400 }) }
  if (target.protocol !== 'https:' || target.username || target.password || !ALLOWED.some(re => re.test(target.hostname))) {
    return new Response('Host not allowed', { status: 403 })
  }
  if (target.hostname === 'storage.googleapis.com' && !/^\/(falserverless|fal-|isaac-)/.test(target.pathname)) {
    return new Response('Bucket not allowed', { status: 403 })
  }
  const upstream = await fetch(target, { redirect: 'follow', headers: { 'User-Agent': 'MeshForge download (keyframe.it.com)' } })
  if (!upstream.ok) return new Response(`Upstream ${upstream.status}`, { status: 502 })
  try { if (!ALLOWED.some(re => re.test(new URL(upstream.url).hostname))) return new Response('Redirected off the allowed hosts', { status: 403 }) } catch { /* no final url: the request itself was checked */ }
  const length = Number(upstream.headers.get('content-length') || 0)
  if (length > MAX_BYTES) return new Response('File too large', { status: 413 })
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      ...(length ? { 'Content-Length': String(length) } : {}),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
