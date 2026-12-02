import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

// Buy-me-a-coffee + feedback dropdown, sitting next to the Problems button.
//
// Feedback email delivery uses Web3Forms (https://web3forms.com): a free, backend-less form API.
// The destination inbox is configured on Web3Forms' side and tied to an opaque ACCESS KEY — so the
// email address never appears in this client code. Set the key via the VITE_WEB3FORMS_KEY env var
// (preferred) or paste it into the fallback below. Until a key is set, the form explains it isn't
// configured yet; the coffee link works regardless.
const WEB3FORMS_KEY: string = import.meta.env.VITE_WEB3FORMS_KEY ?? 'da97dc2f-acb0-42e0-8ce6-212761ba8394' // gitleaks:allow -- public browser form destination
const COFFEE_URL = 'https://buymeacoffee.com/0daygames'

// Inlined coffee-cup icon (currentColor so it tints with the toolbar like the other buttons).
const COFFEE = (
  <svg viewBox="0 0 1024 1024" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M768 192a192 192 0 1 1-8 383.808A256.128 256.128 0 0 1 512 768H320A256 256 0 0 1 64 512V160a32 32 0 0 1 32-32h640a32 32 0 0 1 32 32v32zm0 64v256a128 128 0 1 0 0-256zM96 832h640a32 32 0 1 1 0 64H96a32 32 0 1 1 0-64zm32-640v320a192 192 0 0 0 192 192h192a192 192 0 0 0 192-192V192H128z" />
  </svg>
)

type Kind = 'suggestion' | 'bug'

type Attachment = { name: string; type: string; dataUrl: string; bytes: number }

const MAX_FILES = 3
const MAX_TOTAL = 3 * 1024 * 1024 // the /api/feedback body must stay under Vercel's 4.5MB limit after base64
const ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.json,.zip,.atlas,.skel,.txt'

const readFile = (f: File) =>
  new Promise<Attachment>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve({ name: f.name, type: f.type, dataUrl: String(r.result), bytes: f.size })
    r.onerror = () => reject(new Error(`couldn't read ${f.name}`))
    r.readAsDataURL(f)
  })

/** Downscaled JPEG of the live viewport canvas — the "what I'm looking at" attachment. */
function canvasSnapshot(): Attachment | null {
  const src = document.querySelector<HTMLCanvasElement>('canvas.viewport')
  if (!src || !src.width) return null
  const scale = Math.min(1, 1000 / src.width)
  const c = document.createElement('canvas')
  c.width = Math.round(src.width * scale)
  c.height = Math.round(src.height * scale)
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  const dataUrl = c.toDataURL('image/jpeg', 0.85)
  return { name: 'canvas-snapshot.jpg', type: 'image/jpeg', dataUrl, bytes: Math.round(dataUrl.length * 0.75) }
}

/** Doc/browser facts that make a bug reproducible without a back-and-forth. */
function appContext(): string {
  const s = useStore.getState()
  const d = s.doc
  return [
    `mode=${s.mode} anim=${d.animations.find((a) => a.id === s.activeAnimationId)?.name ?? '-'} playhead=${s.playhead.toFixed(2)}`,
    `doc: ${d.bones.length} bones, ${d.slots.length} parts, ${d.images.length} images, ${d.animations.length} clips, fps=${d.fps ?? 30}`,
    `page: ${location.href}`,
    `ua: ${navigator.userAgent}`,
  ].join('\n')
}

export function SupportMenu() {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'menu' | 'form'>('menu')
  const [kind, setKind] = useState<Kind>('suggestion')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [files, setFiles] = useState<Attachment[]>([])
  const [snapshot, setSnapshot] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)

  const addFiles = async (list: FileList | File[] | null) => {
    if (!list) return
    const incoming: Attachment[] = []
    for (const f of Array.from(list)) {
      if (!ACCEPT.split(',').some((ext) => f.name.toLowerCase().endsWith(ext))) {
        setStatus(`“${f.name}” isn't a supported type (images, .json, .zip, .atlas, .skel, .txt).`)
        continue
      }
      try { incoming.push(await readFile(f)) } catch { setStatus(`Couldn't read “${f.name}”.`) }
    }
    setFiles((cur) => {
      const next = [...cur, ...incoming].slice(0, MAX_FILES)
      const total = next.reduce((n, a) => n + a.bytes, 0)
      if (total > MAX_TOTAL) {
        setStatus('Attachments are limited to 3 MB total — for big projects use 📦 Package Project and a file-share link.')
        return cur
      }
      return next
    })
  }

  // a one-shot request from elsewhere (e.g. the Help modal) opens the dropdown straight to the form
  const feedbackOpen = useStore((s) => s.feedbackOpen)
  const feedbackKind = useStore((s) => s.feedbackKind)
  useEffect(() => {
    if (!feedbackOpen) return
    setKind(feedbackKind)
    setSnapshot(feedbackKind === 'bug') // a bug report almost always wants "what I'm seeing"
    setView('form')
    setStatus('')
    setOpen(true)
    useStore.getState().setFeedbackOpen(false) // consume the request
  }, [feedbackOpen, feedbackKind])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  // reset the inner view when the dropdown closes
  useEffect(() => { if (!open) { setView('menu'); setStatus('') } }, [open])

  const configured = WEB3FORMS_KEY.trim().length > 0

  const send = async () => {
    if (!message.trim()) { setStatus('Please describe it first.'); return }
    if (!configured) { setStatus('Feedback delivery isn’t configured yet.'); return }
    setBusy(true)
    setStatus('Sending…')
    try {
      const shot = snapshot ? canvasSnapshot() : null
      const allFiles = shot ? [...files, shot] : files

      // 1) store attachments via our endpoint (Vercel Blob) — Web3Forms attachments are a
      //    paid feature, so files become LINKS in the message instead
      let links: { name: string; url: string; kb: number }[] = []
      let skipped = 0
      if (allFiles.length) {
        try {
          const res = await fetch('/api/feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ files: allFiles.map(({ name, type, dataUrl }) => ({ name, type, dataUrl })) }),
          })
          const data = res.ok ? await res.json().catch(() => ({})) : {}
          if (data.ok) { links = data.links ?? []; skipped = data.skipped ?? 0 }
          else skipped = allFiles.length // endpoint present but storage unavailable
        } catch {
          skipped = allFiles.length // dev server / offline — send the text anyway
        }
      }

      // 2) deliver via Web3Forms from the browser (their free tier is client-side only)
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: WEB3FORMS_KEY.trim(),
          subject: `[Keyframe.it ${kind}] ${message.trim().slice(0, 60)}`,
          from_name: 'Keyframe.it feedback',
          replyto: email.trim() || undefined,
          kind,
          message: message.trim(),
          reply_email: email.trim() || '(not provided)',
          attachments: links.length ? links.map((l) => `${l.name} (${l.kb} KB): ${l.url}`).join('\n') : '(none)',
          app_context: appContext(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`)
      setStatus(
        skipped
          ? `Sent — but ${skipped} attachment${skipped > 1 ? 's' : ''} couldn't be uploaded. 🙏`
          : 'Thanks! Your ' + kind + ' was sent. 🙏',
      )
      setMessage('')
      setEmail('')
      setFiles([])
      setSnapshot(false)
      setTimeout(() => { setView('menu'); setStatus('') }, 2000)
    } catch (e) {
      setStatus('Could not send: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="menu" ref={ref}>
      <button
        className={'menu-btn tb-coffee' + (open ? ' on' : '')}
        title="Support development & send feedback"
        onClick={() => setOpen((o) => !o)}
        aria-label="Support & feedback"
      >
        {COFFEE}
      </button>
      {open && (
        <div className="menu-pop right support-pop">
          {view === 'menu' ? (
            <>
              <div className="support-head">Enjoying Keyframe.it?</div>
              <a className="support-coffee" href={COFFEE_URL} target="_blank" rel="noopener noreferrer">
                {COFFEE} Buy me a coffee
              </a>
              <div className="support-sub">Donations are optional and fund development. Thank you! 💛</div>
              <div className="support-divider" />
              <button className="support-link" onClick={() => { setKind('suggestion'); setSnapshot(false); setView('form') }}>💡 Suggest a feature</button>
              <button className="support-link" onClick={() => { setKind('bug'); setSnapshot(true); setView('form') }}>🐞 Report a bug</button>
            </>
          ) : (
            <>
              <div className="support-head">
                {kind === 'bug' ? '🐞 Report a bug' : '💡 Suggest a feature'}
                <button className="support-back" onClick={() => { setView('menu'); setStatus('') }}>← back</button>
              </div>
              <div className="support-kind">
                <button className={kind === 'suggestion' ? 'on' : ''} onClick={() => setKind('suggestion')}>Suggestion</button>
                <button className={kind === 'bug' ? 'on' : ''} onClick={() => setKind('bug')}>Bug</button>
              </div>
              <textarea
                rows={4}
                autoFocus
                placeholder={kind === 'bug' ? 'What happened? What did you expect? Steps to reproduce…' : 'What would you like to see?'}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onPaste={(e) => {
                  const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
                  if (imgs.length) { e.preventDefault(); void addFiles(imgs) }
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer?.files ?? null) }}
              />
              <div className="support-attach">
                <button className="mini" onClick={() => fileInput.current?.click()} disabled={files.length >= MAX_FILES}>
                  📎 Attach files…
                </button>
                <span className="support-attach-hint">or paste / drop a screenshot above</span>
                <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = '' }} />
              </div>
              {files.length > 0 && (
                <div className="support-files">
                  {files.map((f, i) => (
                    <span key={i} className="support-file">
                      {f.name} <i>({(f.bytes / 1024).toFixed(0)} KB)</i>
                      <button onClick={() => setFiles(files.filter((_, j) => j !== i))} title="Remove">✕</button>
                    </span>
                  ))}
                </div>
              )}
              <label className="support-snap">
                <input type="checkbox" checked={snapshot} onChange={(e) => setSnapshot(e.target.checked)} />
                Include a snapshot of my canvas
              </label>
              <input
                type="email"
                placeholder="Your email (optional — for a reply)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="support-send" disabled={busy || !message.trim()} onClick={send}>
                {busy ? 'Sending…' : 'Send'}
              </button>
              {!configured && <div className="support-note">Feedback delivery isn’t configured yet.</div>}
              {status && <div className="support-status">{status}</div>}
            </>
          )}
        </div>
      )}
    </div>
  )
}
