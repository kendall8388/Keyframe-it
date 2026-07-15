// Feedback endpoint: stores attachments in Vercel Blob and forwards the message (with
// download links) to the Web3Forms inbox. Exists because Web3Forms file attachments are
// a paid feature — this keeps delivery free: files live in Blob, the email carries links.
//
// Client sends JSON: { kind, message, email?, context?, files?: [{name, type, dataUrl}] }
// Body must stay under Vercel's 4.5 MB function limit — the client enforces ~3 MB of
// files (base64 inflates by 4/3); we re-check everything here anyway.
import { put } from '@vercel/blob'

const WEB3FORMS_KEY = process.env.WEB3FORMS_KEY || 'da97dc2f-acb0-42e0-8ce6-212761ba8394'
const MAX_FILES = 3
const MAX_TOTAL = 3.5 * 1024 * 1024 // decoded bytes
const ALLOWED_EXT = /\.(png|jpe?g|webp|gif|json|zip|atlas|skel|txt)$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' })
  const { kind, message, email, context, files } = req.body ?? {}
  if (typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ ok: false, error: 'message required' })
  }

  // ---- store attachments (best-effort: a missing Blob store must not eat the report) ----
  const links = []
  let skipped = 0
  if (Array.isArray(files) && files.length) {
    const list = files.slice(0, MAX_FILES)
    let total = 0
    for (const f of list) {
      try {
        const name = String(f?.name ?? 'file').replace(/[^\w.\- ]/g, '_').slice(0, 80)
        const b64 = String(f?.dataUrl ?? '').split(',')[1] ?? ''
        const bytes = Buffer.from(b64, 'base64')
        total += bytes.length
        if (!ALLOWED_EXT.test(name) || !bytes.length || total > MAX_TOTAL) { skipped++; continue }
        const blob = await put(`feedback/${name}`, bytes, {
          access: 'public',
          addRandomSuffix: true, // unguessable URL — the only index of these is the email
          contentType: typeof f?.type === 'string' && f.type ? f.type : undefined,
        })
        links.push(`${name} (${(bytes.length / 1024).toFixed(0)} KB): ${blob.url}`)
      } catch {
        skipped++ // Blob store not created yet, quota, etc. — deliver the text regardless
      }
    }
  }

  // ---- forward to the Web3Forms inbox ----
  const kindStr = kind === 'bug' ? 'bug' : 'suggestion'
  const body = {
    access_key: WEB3FORMS_KEY,
    subject: `[Keyframe.it ${kindStr}] ${message.trim().slice(0, 60)}`,
    from_name: 'Keyframe.it feedback',
    replyto: typeof email === 'string' && email.trim() ? email.trim() : undefined,
    kind: kindStr,
    message: message.trim(),
    reply_email: (typeof email === 'string' && email.trim()) || '(not provided)',
    attachments: links.length ? links.join('\n') : '(none)',
    attachments_skipped: skipped || undefined,
    app_context: typeof context === 'string' ? context.slice(0, 2000) : undefined,
  }
  const r = await fetch('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok || !data.success) {
    return res.status(502).json({ ok: false, error: data.message || `delivery failed (${r.status})` })
  }
  return res.status(200).json({ ok: true, attached: links.length, skipped })
}
