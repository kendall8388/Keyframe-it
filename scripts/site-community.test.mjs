import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedShowcase, communityPages, latestUpdate, showcasePage } from './site-community.mjs'

test('new public pages use real updates and an honest opt-in showcase', () => {
  const pages = communityPages()
  assert.deepEqual(pages.map(page => page.path), ['/updates', '/showcase', '/feedback'])
  assert.ok(latestUpdate().id && latestUpdate().title)
  assert.match(pages[0].body, /Your sprite sheets, with room to edit/)
  assert.ok(pages.every(page => page.body.includes('id="main"') && page.head.includes('/community.css')))
  assert.match(showcasePage(), /ready for its first creations/)
  assert.match(showcasePage(), /name="publication_consent" required/)
  assert.match(showcasePage(), /name="remix_url"[^>]+disabled/)
  assert.doesNotMatch(showcasePage(), /Remix with permission/)
})

test('submitting or approving a credit alone cannot publish showcase artwork', () => {
  assert.deepEqual(approvedShowcase([{ approved: false, permissionConfirmed: true }, { approved: true, permissionConfirmed: false }]), [])
  assert.throws(() => approvedShowcase([{ approved: true, permissionConfirmed: true, title: 'Test', creator: 'Test creator', description: 'Test fixture', tools: ['sprite-puppeteer'], url: 'javascript:alert(1)' }]), /HTTPS/)
  assert.throws(() => approvedShowcase([{ approved: true, permissionConfirmed: true, title: 'Test', creator: 'Test creator', description: 'Test fixture', tools: ['sprite-puppeteer'], url: 'https://example.com/', preview: '/showcase/not-created.png' }]), /saved preview/)
})

test('feedback explains attachments and keeps artwork opt-in', () => {
  const page = communityPages().find(page => page.path === '/feedback')
  assert.match(page.body, /artwork is never attached automatically/)
  assert.match(page.body, /type="file" multiple/)
  assert.match(page.body, /name="include_context" checked/)
  assert.match(page.head, /name="studio-feedback-key"/)
  assert.doesNotMatch(page.body, /email[^>]+required/)
})

test('an explicitly blank fork feedback key disables delivery instead of using the official fallback', () => {
  const previous = process.env.VITE_WEB3FORMS_KEY
  process.env.VITE_WEB3FORMS_KEY = ''
  try {
    const page = communityPages().find(page => page.path === '/feedback')
    assert.match(page.head, /name="studio-feedback-key" content=""/)
  } finally {
    if (previous === undefined) delete process.env.VITE_WEB3FORMS_KEY
    else process.env.VITE_WEB3FORMS_KEY = previous
  }
})
