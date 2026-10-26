import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { createShareHandler, parseUpload } from '../api/share.js'
import { BlobNotFoundError } from '@vercel/blob'
const thumbnail = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const transform = {x:0,y:0,rotation:0,scaleX:1,scaleY:1}
const snapshot = {version:1,name:'Demo <test>',bones:[{id:'root',name:'root',parentId:null,length:0,setup:transform}],slots:[],images:[],animations:[]}
const token = value => gzipSync(JSON.stringify(value)).toString('base64url')
test('validated share IDs are stable for retries and change with the snapshot',()=>{
  const a = parseUpload({token:token(snapshot),thumbnail})
  assert.equal(a.id,parseUpload({token:token(snapshot),thumbnail}).id)
  assert.notEqual(a.id,parseUpload({token:token({...snapshot,name:'Other'}),thumbnail}).id)
  assert.match(a.id,/^[a-f0-9]{32}$/)
})
test('reject compressed expansion, external images and non-PNG thumbnails',()=>{
  assert.throws(()=>parseUpload({token:gzipSync(' '.repeat(2_000_001)).toString('base64url'),thumbnail}))
  assert.throws(()=>parseUpload({token:token({...snapshot,images:[{id:'i',width:1,height:1,src:'https://example.com/private.png'}]}),thumbnail}))
  assert.throws(()=>parseUpload({token:token(snapshot),thumbnail:'data:image/png;base64,PGh0bWw+'}))
})

function fakeStorage() {
  const blobs = new Map(), deletions = []
  const storage = {
    async head(path) { if (!blobs.has(path)) throw new BlobNotFoundError(); return { url: 'https://blob.test/' + path } },
    async put(path, body, options) { if (options?.allowOverwrite === false && blobs.has(path)) throw new Error('Blob already exists'); blobs.set(path, body); return { url: 'https://blob.test/' + path } },
    async del(paths) { for (const path of [].concat(paths)) { blobs.delete(path); deletions.push(path) } }
  }
  const read = async url => new Response(blobs.get(new URL(url).pathname.slice(1)) ?? '', {status:blobs.has(new URL(url).pathname.slice(1)) ? 200 : 404})
  return { storage, read, blobs, deletions }
}
function response() {
  return { code: 0, body: null, headers: {}, setHeader(key, value) { this.headers[key.toLowerCase()] = value }, status(code) { this.code = code; return this }, json(body) { this.body = body; return this }, send(body) { this.body = body; return this } }
}
const request = (method, body, id) => ({method,body,query:id?{id,data:'1'}:{},headers:{origin:'https://www.keyframe.it.com','x-real-ip':'share-test'}})

test('creator keys authorize unpublish, hide all Studio views and cannot revive a revoked publication',async()=>{
  const old = process.env.BLOB_STORE_ID; process.env.BLOB_STORE_ID = 'share-test-store'
  try {
    const fake = fakeStorage(), handler = createShareHandler(fake.storage, fake.read), managementToken = 'ab'.repeat(32)
    const body = { token:token(snapshot), thumbnail, managementToken }, created = response()
    await handler(request('POST',body),created); assert.equal(created.code,201); assert.equal(created.body.managed,true)
    const id = created.body.id
    assert.match(id,idPatternForTest()); assert.equal(created.body.url,`https://www.keyframe.it.com/s/${id}`)
    assert.ok(!String(fake.blobs.get(`shares/${id}/snapshot.json`)).includes(managementToken))
    const wrong = response(); await handler(request('DELETE',{managementToken:'cd'.repeat(32)},id),wrong)
    assert.equal(wrong.code,403); assert.equal(fake.deletions.length,0)
    const visible = response(); await handler(request('GET',undefined,id),visible); assert.equal(visible.code,200); assert.ok(visible.body.token)
    const removed = response(); await handler(request('DELETE',{managementToken},id),removed)
    assert.equal(removed.code,200); assert.equal(removed.body.status,'unpublished')
    assert.ok(!fake.blobs.has(`shares/${id}/snapshot.json`)); assert.ok(!fake.blobs.has(`shares/${id}/preview.png`))
    const gone = response(); await handler(request('GET',undefined,id),gone); assert.equal(gone.code,410)
    assert.match(gone.headers['cache-control'],/no-store/)
    const humanGone = response(); await handler({...request('GET',undefined,id),query:{id}},humanGone); assert.equal(humanGone.code,410); assert.match(humanGone.body,/This preview was unpublished/)
    const again = response(); await handler(request('DELETE',{managementToken},id),again); assert.equal(again.code,200)
    const revive = response(); await handler(request('POST',body),revive); assert.equal(revive.code,410)
  } finally { old == null ? delete process.env.BLOB_STORE_ID : process.env.BLOB_STORE_ID = old }
})
function idPatternForTest() { return /^[a-f0-9]{32}$/ }

test('same artwork has separate creator links, legacy ownership cannot be claimed, and pending uploads can be cancelled',async()=>{
  const old = process.env.BLOB_STORE_ID; process.env.BLOB_STORE_ID = 'share-test-store'
  try {
    const fake=fakeStorage(),handler=createShareHandler(fake.storage,fake.read), base={token:token(snapshot),thumbnail}
    const first=response(),second=response(),legacy=response()
    await handler(request('POST',{...base,managementToken:'11'.repeat(32)}),first)
    await handler(request('POST',{...base,managementToken:'22'.repeat(32)}),second)
    await handler(request('POST',base),legacy)
    assert.equal(first.code,201);assert.equal(second.code,201);assert.notEqual(first.body.id,second.body.id)
    const claim=response();await handler(request('DELETE',{managementToken:'11'.repeat(32)},legacy.body.id),claim);assert.equal(claim.code,403)
    const changed=response();await handler(request('POST',{token:token({...snapshot,name:'Changed'}),thumbnail,managementToken:'11'.repeat(32)}),changed);assert.equal(changed.code,409)
    const pendingBody={...base,managementToken:'33'.repeat(32)},pendingId=parseUpload(pendingBody).id,cancelled=response()
    await handler(request('DELETE',{managementToken:pendingBody.managementToken},pendingId),cancelled);assert.equal(cancelled.code,200)
    const late=response();await handler(request('POST',pendingBody),late);assert.equal(late.code,410)
  } finally { old == null ? delete process.env.BLOB_STORE_ID : process.env.BLOB_STORE_ID = old }
})

test('share mutations require the Studio origin and retain revocation if artwork cleanup fails',async()=>{
  const old=process.env.BLOB_STORE_ID;process.env.BLOB_STORE_ID='share-test-store'
  try {
    const fake=fakeStorage(),handler=createShareHandler(fake.storage,fake.read),body={token:token(snapshot),thumbnail,managementToken:'44'.repeat(32)},created=response()
    await handler(request('POST',body),created)
    const remote=response();await handler({...request('DELETE',{managementToken:body.managementToken},created.body.id),headers:{origin:'https://example.com'}},remote);assert.equal(remote.code,403)
    fake.storage.del=async()=>{throw new Error('Temporary storage failure')}
    const removed=response();await handler(request('DELETE',{managementToken:body.managementToken},created.body.id),removed);assert.equal(removed.code,503)
    const gone=response();await handler(request('GET',undefined,created.body.id),gone);assert.equal(gone.code,410)
  } finally { old==null?delete process.env.BLOB_STORE_ID:process.env.BLOB_STORE_ID=old }
})

test('concurrent different uploads cannot rewrite the same creator publication',async()=>{
  const old=process.env.BLOB_STORE_ID;process.env.BLOB_STORE_ID='share-test-store'
  try {
    const fake=fakeStorage(),handler=createShareHandler(fake.storage,fake.read),managementToken='55'.repeat(32),first=response(),second=response()
    await Promise.all([
      handler(request('POST',{token:token(snapshot),thumbnail,managementToken}),first),
      handler(request('POST',{token:token({...snapshot,name:'A different upload'}),thumbnail,managementToken}),second)
    ])
    assert.deepEqual([first.code,second.code].sort(),[201,409])
    const success=first.code===201?first:second,stored=JSON.parse(fake.blobs.get(`shares/${success.body.id}/snapshot.json`))
    assert.equal(stored.title,first.code===201?snapshot.name:'A different upload')
  } finally {old==null?delete process.env.BLOB_STORE_ID:process.env.BLOB_STORE_ID=old}
})
