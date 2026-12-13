import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/community.js'

function response() {
  return {
    headers: {},
    setHeader(key, value) { this.headers[key] = value },
    status(value) { this.statusCode = value; return this },
    json(value) { this.data = value },
    end() {},
  }
}

test('public board returns only issue states and counts for the two Studio repositories', async t => {
  const issue = { state: 'open', assignees: [], labels: [{name: 'good first issue'}], body: 'Omitted' }
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.startsWith('https://api.github.com/repos/kendall8388/'))
    if (url.includes('/contributors?')) return Response.json([{login: 'one'}, {login: 'two'}])
    if (url.includes('meshforge/issues?')) return Response.json([{...issue, number: 7}])
    if (url.includes('Keyframe-it/issues?')) return Response.json([
      {...issue, number: 7, assignees: [{login: 'a'}]},
      {...issue, number: 8, labels: [{name: 'In Progress'}]},
      {...issue, number: 9, state: 'closed'},
      {...issue, number: 10, locked: true},
      {...issue, number: 11, pull_request: {}},
      {...issue, number: 12, labels: []},
    ])
    return Response.json({stargazers_count: 5, forks_count: 4})
  })
  const res = response()
  await handler({method: 'GET'}, res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.data, {
    states: { 'Keyframe-it/7': 'claimed', 'Keyframe-it/8': 'claimed', 'Keyframe-it/9': 'closed',
      'Keyframe-it/10': 'check', 'Keyframe-it/12': 'check', 'meshforge/7': 'open' },
    stats: { contributors: 2, stars: 5, forks: 4 },
  })
  assert.match(res.headers['Vercel-CDN-Cache-Control'], /s-maxage=600/)
})

test('a GitHub outage does not advertise unknown issues as open or return invented numbers', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }))
  const res = response()
  await handler({method: 'GET'}, res)
  assert.deepEqual(res.data, {states:{}, stats:{}})
  assert.equal(res.headers['Vercel-CDN-Cache-Control'], 's-maxage=120')
  await handler({method: 'POST'}, res)
  assert.equal(res.statusCode, 405)
})
