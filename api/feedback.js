// Feedback ATTACHMENT storage: puts uploaded files in Vercel Blob and returns their URLs.
// The browser then includes those links in its own client-side Web3Forms submission —
// Web3Forms' free tier is client-side-only (server relays and native attachments are
// paid features), so delivery stays in the client and only file storage lives here.
//
// Client sends JSON: { files: [{name, type, dataUrl}] } — kept under Vercel's 4.5 MB
// function body limit by the client (~3 MB of files; base64 inflates by 4/3).
import { put } from '@vercel/blob'

const MAX_FILES = 4 // 3 picked files + the optional canvas snapshot
const MAX_TOTAL = 4 * 1024 * 1024 // decoded bytes
const ALLOWED_EXT = /\.(png|jpe?g|webp|gif|json|zip|atlas|skel|txt)$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' })
  const { files } = req.body ?? {}
  if (!Array.isArray(files) || !files.length) return res.status(400).json({ ok: false, error: 'no files' })

  const links = []
  let skipped = 0
  let total = 0
  for (const f of files.slice(0, MAX_FILES)) {
    try {
      const name = String(f?.name ?? 'file').replace(/[^\w.\- ]/g, '_').slice(0, 80)
      const b64 = String(f?.dataUrl ?? '').split(',')[1] ?? ''
      const bytes = Buffer.from(b64, 'base64')
      total += bytes.length
      if (!ALLOWED_EXT.test(name) || !bytes.length || total > MAX_TOTAL) { skipped++; continue }
      const blob = await put(`feedback/${name}`, bytes, {
        access: 'public',
        addRandomSuffix: true, // unguessable URL — the only index of these is the feedback email
        contentType: typeof f?.type === 'string' && f.type ? f.type : undefined,
      })
      links.push({ name, url: blob.url, kb: Math.round(bytes.length / 1024) })
    } catch {
      skipped++ // Blob store not created yet, quota, decode failure — report, don't fail
    }
  }
  if (files.length > MAX_FILES) skipped += files.length - MAX_FILES
  return res.status(200).json({ ok: true, links, skipped })
}
