const known = ['itchio','alternativeto','youtube','reddit','hackernews','producthunt','github','mcp','bluesky']
export function referralSource(): string {
  try {
    const explicit = new URLSearchParams(location.search).get('utm_source')?.toLowerCase()
    if (explicit && known.includes(explicit)) { sessionStorage.setItem('kf:referral',explicit); return explicit }
    const saved = sessionStorage.getItem('kf:referral')
    if (saved && known.includes(saved)) return saved
    const host = document.referrer ? new URL(document.referrer).hostname : ''
    const source = host.endsWith('.itch.io') || host==='itch.io' ? 'itchio' : host==='alternativeto.net' ? 'alternativeto' : 'direct'
    if (source!=='direct') sessionStorage.setItem('kf:referral',source)
    return source
  } catch { return 'direct' }
}
