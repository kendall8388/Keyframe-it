// Only public metadata from these two repositories. Never forward a visitor's
// credentials, issue text, profile data or arbitrary request parameters.
const studio = 'Keyframe-it'
const repos = [studio, 'meshforge']

async function github(path) {
  const res = await fetch(`https://api.github.com/repos/kendall8388/${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Keyframe-it-contributor-board' },
    signal: AbortSignal.timeout(4500),
  })
  if (!res.ok) throw new Error('GitHub unavailable')
  return res.json()
}

async function issues(repo) {
  const rows = await github(`${repo}/issues?state=all&per_page=100&sort=updated`)
  // Missing rows (including older tasks outside this page) are never offered
  // as unclaimed work. Keep the GitHub link available for manual verification.
  return Object.fromEntries(rows.filter(row => !row.pull_request).map(row => {
    const labels = row.labels.map(label => label.name.toLowerCase())
    const claimed = row.assignees.length > 0 || labels.includes('in progress') || labels.includes('in-progress')
    const state = row.state === 'closed' ? 'closed' : claimed ? 'claimed'
      : labels.includes('good first issue') && !row.locked ? 'open' : 'check'
    return [`${repo}/${row.number}`, state]
  }))
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }
  const [keyframe, meshforge, repo, people] = await Promise.allSettled([
    ...repos.map(issues), github(studio), github(`${studio}/contributors?per_page=100`),
  ])
  const states = {}
  for (const result of [keyframe, meshforge]) {
    if (result.status === 'fulfilled') Object.assign(states, result.value)
  }
  const stats = {}
  if (repo.status === 'fulfilled') {
    stats.stars = repo.value.stargazers_count
    stats.forks = repo.value.forks_count
  }
  if (people.status === 'fulfilled' && Array.isArray(people.value)) stats.contributors = people.value.length
  // Cache at the CDN, with a shorter retry window on partial failures.
  const complete = [keyframe, meshforge, repo, people].every(r => r.status === 'fulfilled')
  res.setHeader('Cache-Control', 'public, max-age=60')
  res.setHeader('Vercel-CDN-Cache-Control', complete ? 's-maxage=600, stale-while-revalidate=300' : 's-maxage=120')
  return res.status(200).json({ states, stats })
}
