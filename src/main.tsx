// Keep the public page light; existing MCP clients can still call ready() at the root URL.
const params = new URLSearchParams(location.search)
let editor: Promise<unknown> | undefined
function openEditor() {
  return editor ??= (async () => {
    document.dispatchEvent(new Event('keyframe:editor-open'))
    document.getElementById('static-intro')?.setAttribute('hidden', '')
    document.querySelector<HTMLLinkElement>('#discovery-theme')?.remove()
    try { localStorage.setItem('kf:hasOpenedEditor', '1') } catch { /* storage disabled */ }
    const loading = document.createElement('div')
    loading.setAttribute('role','status')
    loading.textContent = 'Opening Keyframe.it…'
    const light = document.documentElement.dataset.theme === 'light'
    Object.assign(loading.style,{position:'fixed',inset:'0',display:'grid',placeItems:'center',background:light ? '#e9edf2' : '#141a23',color:light ? '#24303d' : '#c9d4e0',font:'16px system-ui',zIndex:'100'})
    document.body.append(loading)
    try {await import('./editorMain')} finally {loading.remove()}
  })()
}
const facade = Object.fromEntries(['ready', 'describe', 'help'].map(method => [method, async (...args: unknown[]) => {
  await openEditor()
  const api = (window as any).keyframe
  if (api === facade) throw new Error('The editor could not start. Reload to try again.')
  if (method !== 'ready') await api.ready()
  return api[method](...args)
}]))
;(window as any).keyframe = facade
// The homepage is for everyone, returning visitors included (they get a "welcome back" bar with a
// Continue button, see discovery.ts). The editor opens only when a link asks for it.
if (params.has('editor') || params.has('example') || params.has('remix') || params.has('from')) {
  void openEditor().catch(error => {
    const message = document.createElement('p')
    message.textContent = 'The editor could not load. Please reload. ' + (error instanceof Error ? error.message : '')
    document.getElementById('root')!.append(message)
  })
} else {
  void import('./discovery').catch(() => { /* static content and links still work */ })
}
