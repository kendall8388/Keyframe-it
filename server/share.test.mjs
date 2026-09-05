import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { parseUpload } from '../api/share.js'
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
