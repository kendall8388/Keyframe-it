// The editor's light/dark theme. public/theme.js (loaded in <head>, shared with the home page,
// Sprite Puppeteer and MeshForge) owns the setting and puts data-theme on <html>; styles.css
// switches its tokens on that. Canvas code can't use CSS variables, so it reads the few colours
// it needs from here, and redraws when the theme changes.
export type ThemeMode = 'system' | 'light' | 'dark'
type ThemeApi = { mode(): ThemeMode; resolved(): 'light' | 'dark'; set(mode: ThemeMode): void }
const api = (): ThemeApi | undefined => (window as unknown as { KeyframeTheme?: ThemeApi }).KeyframeTheme

export const themeMode = (): ThemeMode => api()?.mode() ?? 'system'
export const resolvedTheme = (): 'light' | 'dark' =>
  api()?.resolved() ?? (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
export function setThemeMode(mode: ThemeMode) {
  const a = api()
  if (a) a.set(mode)
  else document.documentElement.dataset.theme = mode === 'light' ? 'light' : 'dark'
}

let cache: Record<string, string> | null = null
/** A CSS colour token from :root (e.g. 'stage-bg'), with a fallback for tests / no DOM. */
export function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  cache ??= {}
  if (!(name in cache)) cache[name] = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || fallback
  return cache[name]
}

/** Run cb whenever the theme changes (data-theme on <html>). Returns an unsubscribe. */
export function onThemeChange(cb: () => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => {}
  const obs = new MutationObserver(() => { cache = null; cb() })
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => obs.disconnect()
}
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  new MutationObserver(() => { cache = null }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
}
