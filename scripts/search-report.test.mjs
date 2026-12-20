import test from 'node:test'
import assert from 'node:assert/strict'
import {pageMetrics} from './search-report.mjs'

test('Search reports group canonical paths without leaking queries or other properties',()=>{
  const data=pageMetrics('\uFEFFTop pages,Clicks,Impressions\r\n"https://www.keyframe.it.com/pixelforge/?q=a,b",2,"1,000"\r\n/pixelforge,1,10\nhttps://example.org/,12,14')
  assert.deepEqual([...data],[['/pixelforge',{clicks:3,impressions:1010}]])
})
test('Citation exports keep absent search data distinct from zero',()=>{
  assert.deepEqual(pageMetrics('URL,Total Citations\n/gallery,0').get('/gallery'),{citations:0})
  assert.throws(()=>pageMetrics('Query,Clicks\ncat,5'))
})
