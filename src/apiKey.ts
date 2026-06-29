// Storage for the user's Anthropic API key, shared by the AI modals.
//
// "Remember on this device" = localStorage (persists across sessions). When off, the key lives in
// sessionStorage only — kept until the tab/window closes, never written to disk. The remember
// PREFERENCE is stored separately so an unchecked box stays unchecked, without persisting the key.
const KEY = 'spine-studio:anthropic-key'
const PREF = 'spine-studio:anthropic-key-remember'

/** The stored key, from localStorage (remembered) or sessionStorage (this-tab-only). */
export function loadApiKey(): string {
  return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY) ?? ''
}

/** Whether the key is (or should be) remembered on this device. Defaults to true. */
export function apiKeyRemembered(): boolean {
  if (localStorage.getItem(KEY) != null) return true
  if (sessionStorage.getItem(KEY) != null) return false
  return localStorage.getItem(PREF) !== '0'
}

/** Persist just the remember preference (no key value). */
export function setRememberPref(remember: boolean): void {
  if (remember) localStorage.removeItem(PREF)
  else localStorage.setItem(PREF, '0')
}

/** Save the key to the appropriate store for the current remember preference. */
export function saveApiKey(key: string, remember: boolean): void {
  const k = key.trim()
  setRememberPref(remember)
  if (!k) { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); return }
  if (remember) { localStorage.setItem(KEY, k); sessionStorage.removeItem(KEY) }
  else { sessionStorage.setItem(KEY, k); localStorage.removeItem(KEY) }
}

/** Wipe the key from both stores (keeps the remember preference). */
export function clearApiKey(): void {
  localStorage.removeItem(KEY)
  sessionStorage.removeItem(KEY)
}
