import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

// Buy-me-a-coffee + feedback dropdown, sitting next to the Problems button.
//
// Feedback email delivery uses Web3Forms (https://web3forms.com): a free, backend-less form API.
// The destination inbox is configured on Web3Forms' side and tied to an opaque ACCESS KEY — so the
// email address never appears in this client code. Set the key via the VITE_WEB3FORMS_KEY env var
// (preferred) or paste it into the fallback below. Until a key is set, the form explains it isn't
// configured yet; the coffee link works regardless.
const WEB3FORMS_KEY: string = import.meta.env.VITE_WEB3FORMS_KEY || 'da97dc2f-acb0-42e0-8ce6-212761ba8394'
const COFFEE_URL = 'https://buymeacoffee.com/0daygames'

// Inlined coffee-cup icon (currentColor so it tints with the toolbar like the other buttons).
const COFFEE = (
  <svg viewBox="0 0 1024 1024" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M768 192a192 192 0 1 1-8 383.808A256.128 256.128 0 0 1 512 768H320A256 256 0 0 1 64 512V160a32 32 0 0 1 32-32h640a32 32 0 0 1 32 32v32zm0 64v256a128 128 0 1 0 0-256zM96 832h640a32 32 0 1 1 0 64H96a32 32 0 1 1 0-64zm32-640v320a192 192 0 0 0 192 192h192a192 192 0 0 0 192-192V192H128z" />
  </svg>
)

type Kind = 'suggestion' | 'bug'

export function SupportMenu() {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'menu' | 'form'>('menu')
  const [kind, setKind] = useState<Kind>('suggestion')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  // a one-shot request from elsewhere (e.g. the Help modal) opens the dropdown straight to the form
  const feedbackOpen = useStore((s) => s.feedbackOpen)
  const feedbackKind = useStore((s) => s.feedbackKind)
  useEffect(() => {
    if (!feedbackOpen) return
    setKind(feedbackKind)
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
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: WEB3FORMS_KEY.trim(),
          subject: `[Keyframe.it ${kind}] ${message.trim().slice(0, 60)}`,
          from_name: 'Keyframe.it feedback',
          // reply-to lets us answer if the user left an email (optional)
          replyto: email.trim() || undefined,
          kind,
          message: message.trim(),
          reply_email: email.trim() || '(not provided)',
          page: location.href,
          user_agent: navigator.userAgent,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`)
      setStatus('Thanks! Your ' + kind + ' was sent. 🙏')
      setMessage('')
      setEmail('')
      setTimeout(() => { setView('menu'); setStatus('') }, 1600)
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
              <button className="support-link" onClick={() => { setKind('suggestion'); setView('form') }}>💡 Suggest a feature</button>
              <button className="support-link" onClick={() => { setKind('bug'); setView('form') }}>🐞 Report a bug</button>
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
              />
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
