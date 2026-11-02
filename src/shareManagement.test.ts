import { describe, expect, it } from 'vitest'
import { managedShareUrl, prepareManagedShare, readManagedShares, rememberManagedShare, restoreShareKeys, shareKeyBackup, unpublishManagedShare, SHARE_MANAGEMENT_KEY } from './shareManagement'
function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => { values.set(key, value) } }
}
describe('private share management', () => {
  it('saves a creator capability before upload and keeps it out of the public link', async () => {
    const data=storage(),record=await prepareManagedShare('My loop',data)
    expect(readManagedShares(data)).toEqual([record]);expect(record.status).toBe('pending')
    expect(managedShareUrl(record)).toMatch(/^https:\/\/www\.keyframe\.it\.com\/s\/[a-f0-9]{32}$/)
    expect(managedShareUrl(record)).not.toContain(record.managementToken)
    expect(record.managementToken).toMatch(/^[a-f0-9]{64}$/)
  })
  it('restores a private backup, validates its key/id pairing, and keeps unpublish history', async () => {
    const source=storage(),destination=storage(),record=await prepareManagedShare('Loop',source),backup=shareKeyBackup(readManagedShares(source))
    expect(await restoreShareKeys(backup,destination)).toBe(1);expect(readManagedShares(destination)).toEqual([record])
    rememberManagedShare({...record,status:'unpublished'},destination)
    await restoreShareKeys(backup,destination);expect(readManagedShares(destination)[0].status).toBe('unpublished')
    const invalid=JSON.parse(backup);invalid.shares[0].id='ff'.repeat(16)
    await expect(restoreShareKeys(JSON.stringify(invalid),destination)).rejects.toThrow('does not match')
    expect(readManagedShares(destination)).toHaveLength(1)
  })
  it('authenticates unpublishing in the body and only marks success after a valid server confirmation', async () => {
    const data=storage(),record=await prepareManagedShare('Loop',data);let target='',body=''
    const request=(async(url:any,options:any)=>{target=String(url);body=options.body;return new Response(JSON.stringify({ok:true,id:record.id,status:'unpublished'}),{status:200})}) as typeof fetch
    await unpublishManagedShare(record,data,request)
    expect(target).not.toContain(record.managementToken);expect(JSON.parse(body).managementToken).toBe(record.managementToken)
    expect(readManagedShares(data)[0].status).toBe('unpublished')
    rememberManagedShare({...record,status:'published'},data)
    await expect(unpublishManagedShare(record,data,(async()=>new Response('<html>not an API</html>')) as typeof fetch)).rejects.toThrow('did not confirm')
    expect(readManagedShares(data)[0].status).toBe('published')
  })
  it('does not replace unreadable credentials or publish when keys cannot be stored', async () => {
    const data=storage();data.setItem(SHARE_MANAGEMENT_KEY,'broken')
    await expect(prepareManagedShare('Loop',data)).rejects.toThrow('could not be read')
    expect(data.getItem(SHARE_MANAGEMENT_KEY)).toBe('broken')
    await expect(prepareManagedShare('Loop',{getItem:()=>null,setItem:()=>{throw new Error('Quota')}})).rejects.toThrow('could not save the management key')
  })
})
