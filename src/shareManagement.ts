/** Creator capabilities stay in this browser or an explicitly downloaded private backup. */
export const SHARE_MANAGEMENT_KEY = 'keyframe-studio:managed-shares:v1'
export const PUBLIC_SHARE_ORIGIN = 'https://www.keyframe.it.com'
const idPattern = /^[a-f0-9]{32}$/
const secretPattern = /^[a-f0-9]{64}$/
type ShareStorage = Pick<Storage, 'getItem' | 'setItem'>
export interface ManagedShare {
  id: string
  title: string
  createdAt: number
  managementToken: string
  status: 'pending' | 'published' | 'unpublished'
}
export const managedShareUrl = (record: Pick<ManagedShare, 'id'>) => `${PUBLIC_SHARE_ORIGIN}/s/${record.id}`
function validRecord(value: any): value is ManagedShare {
  return !!value && typeof value.id === 'string' && typeof value.managementToken === 'string' && idPattern.test(value.id) && secretPattern.test(value.managementToken) && typeof value.title === 'string' && value.title.length <= 120 && Number.isFinite(value.createdAt) && value.createdAt >= 0 && ['pending', 'published', 'unpublished'].includes(value.status)
}
export function readManagedShares(storage: ShareStorage = localStorage): ManagedShare[] {
  const raw = storage.getItem(SHARE_MANAGEMENT_KEY)
  if (!raw) return []
  if (raw.length > 2_000_000) throw new Error('The saved share-key library is too large to open.')
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw new Error('Saved share keys could not be read. Import your private key backup to restore them.') }
  if (!Array.isArray(value) || value.length > 1000 || !value.every(validRecord)) throw new Error('Saved share keys have an unsupported format. Import your private key backup to restore them.')
  return value.sort((a, b) => b.createdAt - a.createdAt)
}
export function rememberManagedShare(record: ManagedShare, storage: ShareStorage = localStorage) {
  if (!validRecord(record)) throw new Error('Invalid share management record.')
  const records = readManagedShares(storage).filter(r => r.id !== record.id)
  if (records.length >= 1000) throw new Error('The share-key library is full. Keep a private backup before removing older records.')
  records.unshift(record)
  try { storage.setItem(SHARE_MANAGEMENT_KEY, JSON.stringify(records)) } catch { throw new Error('This browser could not save the management key. Allow browser storage or choose a snapshot link instead.') }
}
async function managementId(secret: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('').slice(0, 32)
}
export async function prepareManagedShare(title: string, storage: ShareStorage = localStorage): Promise<ManagedShare> {
  const managementToken = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('')
  const record: ManagedShare = { id: await managementId(managementToken), title: String(title || 'Shared animation').slice(0, 120), createdAt: Date.now(), managementToken, status: 'pending' }
  // Save before sending: even a lost network response must leave the creator a way to unpublish.
  rememberManagedShare(record, storage)
  return record
}
export function shareKeyBackup(records = readManagedShares()) {
  return JSON.stringify({ app: 'Keyframe.it Studio private share keys', version: 1, warning: 'Private: anyone with these keys can unpublish the listed links. Do not upload this file to a public share or feedback attachment.', shares: records }, null, 2)
}
export async function restoreShareKeys(text: string, storage: ShareStorage = localStorage) {
  if (text.length > 2_000_000) throw new Error('This key backup is too large.')
  let backup: any
  try { backup = JSON.parse(text) } catch { throw new Error('Choose a Keyframe.it private share-key backup JSON file.') }
  if (backup?.app !== 'Keyframe.it Studio private share keys' || backup.version !== 1 || !Array.isArray(backup.shares) || backup.shares.length > 1000 || !backup.shares.every(validRecord)) throw new Error('That file is not a supported private share-key backup.')
  for (const record of backup.shares) if (await managementId(record.managementToken) !== record.id) throw new Error('A management key does not match its share link. No keys were imported.')
  const merged = new Map(readManagedShares(storage).map(r => [r.id, r]))
  for (const record of backup.shares as ManagedShare[]) {
    const current = merged.get(record.id)
    merged.set(record.id, current?.status === 'unpublished' ? current : record)
  }
  if (merged.size > 1000) throw new Error('The combined key library would exceed 1000 links.')
  storage.setItem(SHARE_MANAGEMENT_KEY, JSON.stringify([...merged.values()]))
  return backup.shares.length
}
export async function unpublishManagedShare(record: ManagedShare, storage: ShareStorage = localStorage, request: typeof fetch = fetch) {
  if (!validRecord(record)) throw new Error('The management key is missing or invalid.')
  const response = await request(`/api/share?id=${record.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ managementToken: record.managementToken }) })
  if (!response.ok) { let message = 'Could not unpublish this link. Keep your management-key backup and try again.'; try { message = (await response.json()).error || message } catch {} throw new Error(message) }
  const result = await response.json().catch(() => null)
  if (result?.ok !== true || result.id !== record.id || result.status !== 'unpublished') throw new Error('The sharing service did not confirm unpublishing. Keep your key backup and check the link before trying again.')
  const updated: ManagedShare = { ...record, status: 'unpublished' }
  try { rememberManagedShare(updated, storage) } catch { throw new Error('The link was unpublished, but this browser could not update its saved record. Keep your key backup and check the link again.') }
  return updated
}
