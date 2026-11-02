import { managedShareUrl, readManagedShares, rememberManagedShare, restoreShareKeys, shareKeyBackup, unpublishManagedShare, type ManagedShare } from './shareManagement'

const list = document.getElementById('managed-shares')!
const status = document.getElementById('managed-shares-status')!
const backupButton = document.getElementById('share-keys-export') as HTMLButtonElement
const picker = document.getElementById('share-keys-file') as HTMLInputElement
let busy = false
function action(label: string, run: () => void, secondary = false) {
  const button = document.createElement('button'); button.type = 'button'; button.className = secondary ? 'button' : 'button primary'; button.textContent = label; button.onclick = run; return button
}
function render() {
  list.replaceChildren()
  let records: ManagedShare[]
  try { records = readManagedShares() } catch (error) { status.textContent = error instanceof Error ? error.message : 'Browser storage is unavailable.'; backupButton.disabled = true; return }
  backupButton.disabled = busy || !records.length
  if (!records.length) {
    const empty = document.createElement('div'); empty.className = 'share-empty';
    const title = document.createElement('h2'); title.textContent = 'Your next creation could go here.'
    const p = document.createElement('p'); p.textContent = 'Create a short hosted link from Export in the 2D editor. Its management key will be saved in this browser.'
    const link = document.createElement('a'); link.className = 'button primary'; link.href = '/?editor=1'; link.textContent = 'Open the 2D editor →'; empty.append(title, p, link); list.append(empty); return
  }
  for (const record of records) {
    const article = document.createElement('article'); article.className = 'card managed-share-card'
    const copy = document.createElement('div'); copy.className = 'card-copy'
    const state = document.createElement('p'); state.className = 'eyebrow'; state.textContent = record.status === 'published' ? 'Published preview' : record.status === 'unpublished' ? 'Unpublished' : 'Publication not confirmed'
    const title = document.createElement('h2'); title.textContent = record.title
    const date = document.createElement('p'); date.className = 'fine'; date.textContent = `Created ${new Date(record.createdAt).toLocaleDateString()}`
    const detail = document.createElement('p'); detail.textContent = record.status === 'unpublished' ? 'This Studio link is no longer available. Copies saved elsewhere are outside your control.' : record.status === 'pending' ? 'A network response may have been lost. Check the link, or unpublish it to cancel a still-pending publication.' : 'Anyone with this link can view, copy and remix this fixed snapshot.'
    const controls = document.createElement('div'); controls.className = 'actions'
    if (record.status !== 'unpublished') {
      const link = document.createElement('a'); link.className = 'button'; link.href = managedShareUrl(record); link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Open preview ↗'; controls.append(link)
      controls.append(action('Copy link', async () => { try { await navigator.clipboard.writeText(managedShareUrl(record)); status.textContent = 'Public preview link copied.' } catch { status.textContent = `Copy the preview address: ${managedShareUrl(record)}` } }, true))
      controls.append(action('Check link', () => void check(record), true))
      controls.append(action('Unpublish…', () => confirmUnpublish(record)))
    }
    copy.append(state, title, date, detail, controls); article.append(copy); list.append(article)
  }
  for (const button of list.querySelectorAll('button')) button.disabled = busy
}
async function check(record: ManagedShare) {
  if (busy) return
  busy = true; render(); status.textContent = 'Checking this Studio link…'
  try {
    const response = await fetch(`/api/share?id=${record.id}&data=1`, { cache: 'no-store' })
    if (response.ok) {
      const data = await response.json().catch(() => null)
      if (typeof data?.token !== 'string' || !/^[\w-]+$/.test(data.token)) throw new Error('Unexpected sharing response')
      rememberManagedShare({ ...record, status: 'published' }); status.textContent = 'The preview is published.'
    }
    else if (response.status === 410) { rememberManagedShare({ ...record, status: 'unpublished' }); status.textContent = 'This preview has been unpublished.' }
    else status.textContent = 'The preview is unavailable or has not finished publishing. You can keep its key and check again.'
  } catch { status.textContent = 'Could not reach the sharing service. Your management key is still saved.' }
  finally { busy = false; render() }
}
function confirmUnpublish(record: ManagedShare) {
  const dialog = document.getElementById('share-unpublish-dialog') as HTMLDialogElement
  document.getElementById('share-unpublish-name')!.textContent = record.title
  const confirm = document.getElementById('share-unpublish-confirm') as HTMLButtonElement
  confirm.onclick = async () => {
    if (busy) return
    busy = true; dialog.close(); render(); status.textContent = 'Unpublishing the Studio link…'
    try { await unpublishManagedShare(record); status.textContent = 'Unpublished. The Studio preview link is no longer available.' }
    catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not unpublish. Your key is still saved.' }
    finally { busy = false; render() }
  }
  dialog.showModal()
}
document.getElementById('share-unpublish-cancel')!.onclick = () => (document.getElementById('share-unpublish-dialog') as HTMLDialogElement).close()
backupButton.onclick = () => {
  try { const url = URL.createObjectURL(new Blob([shareKeyBackup()], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = 'keyframe-private-share-keys.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000); status.textContent = 'Private key backup download started. Keep this file somewhere safe; do not publish it.' }
  catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not prepare the backup.' }
}
document.getElementById('share-keys-import')!.onclick = () => picker.click()
picker.onchange = async () => {
  const file = picker.files?.[0]; picker.value = ''; if (!file || busy) return
  busy = true; render()
  try { if (file.size > 2_000_000) throw new Error('This key backup is too large.'); const n = await restoreShareKeys(await file.text()); status.textContent = `${n} share key${n === 1 ? '' : 's'} restored in this browser.` }
  catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not restore the keys.' }
  finally { busy = false; render() }
}
window.addEventListener('storage', render)
render()
