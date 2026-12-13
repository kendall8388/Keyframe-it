import { readFileSync } from 'node:fs'

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const studio = 'https://github.com/kendall8388/Keyframe-it'
const meshforge = 'https://github.com/kendall8388/meshforge'
const firstIssues = repo => `${repo}/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22`
const outside = (href, label, classes = '', name = '') => `<a${classes ? ` class="${classes}"` : ''}${name ? ` aria-label="${esc(name)}"` : ''} href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`

const contributions = [
  {
    author: 'dnstroupe', pr: 6, tool: 'Keyframe.it', icon: 'keyboard',
    summary: 'Wrote a keyboard checklist for testing focus, search and Escape in the 2D editor.',
  },
  {
    author: 'KushalRaut', pr: 5, tool: 'PixelForge', icon: 'pencil',
    summary: 'Gave six touch-up tools accessible names so screen readers announce each tool instead of its symbol.',
  },
]

const icons = {
  keyboard: '<path d="M1 5h18v11H1zM4 3h5v2H4z"/><path fill="var(--panel)" d="M3 7h2v2H3zm4 0h2v2H7zm4 0h2v2h-2zm4 0h2v2h-2zM3 11h2v2H3zm4 0h6v2H7zm8 0h2v2h-2z"/>',
  pencil: '<path d="M13 2h3v2h2v3h-2v2h-2v2h-2v2h-2v2H8v2H3v-5h2v-2h2V8h2V6h2V4h2z"/><path fill="var(--panel)" d="M11 5h2v2h-2zm2 2h2v2h-2zM5 12h2v3H5z"/>',
}

function communityCard({ author, pr, tool, icon, summary }) {
  return `<article class="community-card">
    <svg class="community-icon ${icon}" viewBox="0 0 20 20" width="56" height="56" fill="currentColor" aria-hidden="true">${icons[icon]}</svg>
    <div>
      <h3>${outside(`https://github.com/${author}`, `@${author}`)} <span>· ${esc(tool)}</span></h3>
      <p>${esc(summary)}</p>
      ${outside(`${studio}/pull/${pr}`, `View merged PR #${pr} ↗`, 'community-pr')}
    </div>
  </article>`
}

const tasks = JSON.parse(readFileSync('content/contributor-tasks.json', 'utf8'))
const issueKey = task => task.issueUrl.replace('https://github.com/kendall8388/', '').replace('/issues/', '/')

export function starterSpotlight() {
  return `<div class="starter-spotlight" data-starter-spotlight>
    <a data-starter-fallback href="/contribute#first-tasks">Find a good first issue →</a>
    <span aria-live="polite">${tasks.map(task =>
      `<a hidden data-starter="${esc(issueKey(task))}" href="${esc(task.issueUrl)}" target="_blank" rel="noopener noreferrer">First issue · ${esc(task.spotlight)} ↗</a>`
    ).join('')}</span>
    <button type="button" hidden aria-label="Show next starter issue">Next →</button>
  </div>`
}

function taskCard(task) {
  const repo = `https://github.com/${task.repo}`
  const issue = task.issueUrl?.split('/').pop()
  if (![studio, meshforge].includes(repo) || !/^[1-9]\d*$/.test(issue) || task.issueUrl !== `${repo}/issues/${issue}`) {
    throw new Error(`Invalid contributor issue URL for ${task.id}`)
  }
  if (!task.difficulty || !task.estimate) throw new Error(`Missing task estimate or difficulty for ${task.id}`)
  return `<article class="contribution-task" data-issue="${esc(issueKey(task))}" data-tool="${esc(task.tool)}">
    <div class="contribution-availability" data-issue-status${task.inProgress ? '' : ' hidden'}>${task.inProgress ? 'In progress' : ''}</div>
    <div class="contribution-task-top">
      <span class="contribution-tag">${esc(task.area)}</span>
      <span>${repo === meshforge ? 'MeshForge · Python edition' : 'Keyframe.it Studio'}</span>
    </div>
    <h3>${esc(task.title)}</h3>
    <p>${esc(task.summary)}</p>
    <p class="contribution-task-files">${task.createFile ? 'Create' : 'Start in'} <code>${esc(task.files[0])}</code></p>
    <div class="contribution-task-bottom">
      <span class="contribution-effort"><b>${esc(task.difficulty)}</b> · ${esc(task.estimate)}</span>
      ${outside(task.issueUrl, `Open issue #${issue} ↗`, 'contribution-task-link', `Open issue #${issue} — ${task.title}`)}
    </div>
  </article>`
}

export function contributePage() {
  const cards = tasks.map(taskCard).join('')
  return {
    path: '/contribute', title: 'Help build the Studio',
    description: 'Contribute code, documentation, examples and testing to Keyframe.it Studio and MeshForge. Pick a small first issue, explore the roadmap and help keep the pixels moving.',
    head: '<link rel="stylesheet" href="/contribute.css">',
    body: `<main id="main" class="contribute-page">
      <section class="contribute-hero"><div><p class="eyebrow">Open source. Open invitation.</p><h1>Help build<br>the next <em>frame.</em></h1><p class="lead">Help shape four free tools for game artists. Write a guide, test an animation or make the editor easier to use.</p><div class="actions"><a class="button primary" href="#first-tasks">Find your first task ↓</a>${outside(studio, 'Explore the Studio source ↗', 'button')}</div><p class="fine">MIT for our code and original artwork. No account or key needed to try the tools. Contributions are reviewed before they reach the official project.</p></div><figure class="contribute-demo"><video controls playsinline preload="none" poster="/launch/puppeteer-workflow-poster.webp" width="1280" height="800" aria-label="Sprite Puppeteer workflow: a sample sprite, a walk cycle, arena play-testing and a Godot export"><source src="/launch/puppeteer-workflow.mp4" type="video/mp4"><a href="/launch/puppeteer-workflow.mp4">Watch the Sprite Puppeteer workflow</a></video><figcaption><span class="contribution-tag">Made with the real tools</span> A sample sprite → a walk cycle → the arena → a Godot export. <a href="/launch/orc-walk-godot.zip" download>Download the example export</a>.</figcaption></figure></section>
      <section class="contribute-section" id="credits" aria-labelledby="credits-title">
        <div class="section-heading">
          <div><p class="eyebrow">Now in the Studio</p><h2 id="credits-title">Community contributions</h2></div>
          <div class="contribution-browse">
            ${outside(`${studio}/graphs/contributors`, 'All Studio contributors ↗')}
            ${outside(`${meshforge}/graphs/contributors`, 'All MeshForge contributors ↗')}
          </div>
        </div>
        <div class="community-cards">${contributions.map(communityCard).join('')}</div>
        <div class="community-progress">
          <div class="community-goal">
            <strong>Our first 10 Studio contributors</strong>
            <progress value="3" max="10" aria-label="Progress towards 10 Studio contributors"></progress>
            <span>Our ${outside(`${studio}/pull/5`, 'first community PR')} shipped in PixelForge. Help us reach ten contributors.</span>
          </div>
          <dl class="community-stats" aria-label="Keyframe.it Studio on GitHub">
            <div><dt>Contributors</dt><dd data-stat="contributors">3</dd></div>
            <div><dt>Stars</dt><dd data-stat="stars">5</dd></div>
            <div><dt>Forks</dt><dd data-stat="forks">4</dd></div>
          </dl>
        </div>
        <p class="fine" data-stats-source>Studio stats from GitHub · Dec 13, 2026</p>
        <p class="fine">Thanks to everyone who writes a guide, tests an export or improves a tool. Tell us in your pull request how you’d like to be credited.</p>
      </section>
      <section class="contribute-section" id="first-tasks" aria-labelledby="tasks-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Good first issues</p>
            <h2 id="tasks-title">Pick one little thing.</h2>
            <p>Times are estimates after setup. Check recent comments and leave a note on GitHub before you start. Assigned tasks are marked in progress.</p>
          </div>
          <div class="contribution-browse">
            ${outside(firstIssues(studio), 'All open Studio starter tasks ↗')}
            ${outside(firstIssues(meshforge), 'All open MeshForge starter tasks ↗')}
          </div>
        </div>
        <p class="tool-task-note" hidden><span></span> <a href="/contribute#first-tasks">All tasks</a></p>
        <p class="fine" data-task-source>Check GitHub for current availability.</p>
        <div class="contribution-tasks">${cards}</div>
        <p class="fine" data-no-tasks hidden>All of these issues have closed. Browse the open issues above for more ways to help.</p>
        <p class="fine">Want to help with something else? ${outside(`${studio}/issues/new/choose`, 'Describe the idea first')} so we can agree on a manageable scope.</p>
      </section>
      <section class="contribute-section contribution-process" aria-labelledby="process-title"><div><p class="eyebrow">Your first pull request</p><h2 id="process-title">A proposal. A conversation. A better tool.</h2><p>New to open source? ${outside(`${studio}/discussions/11`, 'Introduce yourself or ask for help ↗')} in our welcome discussion.</p><p>${outside(`${studio}/blob/main/CONTRIBUTING.md`, 'Studio setup and contribution guide ↗')}<br>${outside(`${meshforge}/blob/main/CONTRIBUTING.md`, 'Standalone MeshForge contribution guide ↗')}</p></div><ol><li><b>Choose a task</b><span>Read its scope and leave a comment if you’d like to take it on. Check whether someone is already working on it.</span></li><li><b>Make a small change</b><span>Fork the repository, work on a branch and follow the checks in its contribution guide. Mock providers keep tests free.</span></li><li><b>Open a pull request</b><span>Show what changed and how you checked it. A draft is welcome when you want early feedback.</span></li><li><b>Review it together</b><span>The maintainer can request edits, approve and merge. Contributor merges require owner review and passing checks.</span></li></ol></section>
      <section class="contribute-section" aria-labelledby="roadmap-title"><p class="eyebrow">Where help matters next</p><h2 id="roadmap-title">A few frames on the horizon.</h2><div class="contribution-roadmap"><article><small>01 · Friendlier first steps</small><h3>More people making things.</h3><p>Clearer controls, useful keyboard behavior and examples that make the first five minutes easier.</p></article><article><small>02 · Dependable hand-offs</small><h3>Art that reaches the game.</h3><p>Regression checks and tested engine workflows that help exports arrive with the right timing and pixels.</p></article><article><small>03 · Share what you learn</small><h3>Better paths through the tools.</h3><p>Short guides, reproducible bug reports and original sample projects other makers can build on.</p></article></div><p class="fine">These are contribution themes, not release-date promises. Issues and maintainer review determine what ships.</p></section>
      <section class="contribute-section contribution-repos" aria-labelledby="repos-title"><p class="eyebrow">Two repositories. One creative family.</p><h2 id="repos-title">Find your corner of the Studio.</h2><div><article><h3>Keyframe.it Studio</h3><p>The four browser tools, shared Studio, web pages and MCP connector. Start here for the live website.</p>${outside(studio, 'View Studio on GitHub ↗')}<p class="fine">Node.js 24 · TypeScript / JavaScript</p></article><article><h3>Original MeshForge</h3><p>The local Python-server edition, its browser tools and complete remesher build sources. Runs in mock mode without a provider key.</p>${outside(meshforge, 'View MeshForge on GitHub ↗')}<p class="fine">Python 3.14 · JavaScript · C++ / WebAssembly</p></article></div><p class="fine">Our code and original artwork use MIT. Third-party components keep their licenses. Please leave out private artwork, generated libraries and credentials.</p><p class="fine">Maintained by ${outside('https://github.com/kendall8388', '@kendall8388')}. Meet the people supporting hosting and improvements in the <a href="/crew">Keyframe Crew</a>.</p><div class="actions"><a class="button" href="/sprite-puppeteer">Try Sprite Puppeteer ↗</a><a class="button" href="/feedback?type=bug">Report a snag without GitHub →</a></div></section>
    </main>`,
  }
}
