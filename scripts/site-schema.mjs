import { readFileSync } from 'node:fs'

export const ORIGIN = 'https://www.keyframe.it.com'
export const ORGANIZATION_ID = `${ORIGIN}/#organization`
export const WEBSITE_ID = `${ORIGIN}/#website`
const ref = id => ({ '@id': id })
const examples = JSON.parse(readFileSync(new URL('../content/examples.json', import.meta.url), 'utf8'))
const guides = JSON.parse(readFileSync(new URL('../content/guides.json', import.meta.url), 'utf8'))

export const APPLICATIONS = [
  { slug: 'keyframe-it', name: 'Keyframe.it', path: '/', id: `${ORIGIN}/#app-keyframe-it`, open: '/?editor=1', category: '2D skeletal animation',
    description: 'Free browser-based 2D skeletal animation editor. Rig layered art with bones and weighted meshes, animate with keyframes, IK and springs, and export Spine bundles, sprite sheets, GIFs or video. Optional AI features use your own provider key.',
    features: ['Bones, weighted meshes, inverse kinematics and springs', 'Keyframe timeline and motion presets', 'Layered PSD import', 'Spine 3.8 and 4.2, sprite sheet, GIF and video exports', 'Browser scripting API and MCP connector for AI agents'] },
  { slug: 'sprite-puppeteer', name: 'Sprite Puppeteer', path: '/sprite-puppeteer', id: `${ORIGIN}/sprite-puppeteer#app`, category: 'Pixel-art sprite animation',
    description: 'Free browser tool for rigging, animating and play-testing pixel-art sprites. Rig a single image or load directional sprite sheets, try the character in an arena, and export for game engines.',
    features: ['Auto-rig a single sprite', 'Side, isometric and top-down sprite sheets', 'Optional text-to-keyframe drafting with your own fal.ai key', 'PNG grid detection and animated clip previews', 'Frame reordering, onion skins and loop alignment', 'Stride and foot placement calibration', 'Combat timing, saved opponents and instant replay', 'Game export checks', 'Godot, Unity, GameMaker and Spine exports', 'Browser scripting API for AI agents'] },
  { slug: 'meshforge', name: 'MeshForge', path: '/meshforge', id: `${ORIGIN}/meshforge#app`, category: '3D modeling and animation',
    description: 'Browser tool for rigging and animating 3D characters and rendering sprite sheets. The viewer, rigging, animation and exports are free. Generating a 3D model from a photo or prompt uses your own paid fal.ai key; optional AI services use your provider key.',
    features: ['Image or prompt to textured 3D models using your fal.ai key', 'Free browser rigging, animation and model viewing', '3D model exports', 'Directional sprite-sheet rendering', 'Send sprite sheets to Sprite Puppeteer or PixelForge'] },
  { slug: 'pixelforge', name: 'PixelForge', path: '/pixelforge', id: `${ORIGIN}/pixelforge#app`, category: 'Pixel art creation',
    description: 'Free browser tool for turning pictures, renders, GIFs and sprite sheets into pixel art. Choose palettes, dithering and outlines, edit pixels, and export animations with consistent colors and per-frame timing.',
    features: ['Convert images, GIFs and sprite sheets to pixel art', 'Classic and custom palettes, dithering and outlines', 'Consistent palettes across animation frames', 'Pixel editing and PNG, GIF or sprite-sheet exports', 'Send artwork to Sprite Puppeteer', 'Compare looks and export palette variants', 'Create seamless tiles and terrain sheets', 'Edit frame timing, order and alignment with onion skins'] },
]

function application(app) {
  return {
    '@type': 'WebApplication', '@id': app.id, name: app.name, url: ORIGIN + (app.open || app.path),
    description: app.description, applicationCategory: 'DesignApplication', applicationSubCategory: app.category,
    applicationSuite: 'Keyframe.it Studio', operatingSystem: 'Windows, macOS, Linux',
    browserRequirements: 'Requires JavaScript and a current Chrome, Edge, Firefox or Safari browser. Editing is designed for a mouse and keyboard.',
    isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', url: ORIGIN + (app.open || app.path) },
    featureList: app.features, inLanguage: 'en', publisher: ref(ORGANIZATION_ID), isPartOf: ref(WEBSITE_ID),
    softwareHelp: ref(`${ORIGIN}/docs/${app.slug}#webpage`),
  }
}

function identity() {
  return [
    { '@type': 'Organization', '@id': ORGANIZATION_ID, name: 'Keyframe.it Studio', url: `${ORIGIN}/`,
      description: 'A studio of free browser tools for game art, animation, sprites and 3D characters.',
      logo: { '@type': 'ImageObject', '@id': `${ORIGIN}/#logo`, url: `${ORIGIN}/icon-512.png`, contentUrl: `${ORIGIN}/icon-512.png`, width: 512, height: 512 } },
    { '@type': 'WebSite', '@id': WEBSITE_ID, name: 'Keyframe.it Studio', alternateName: ['Keyframe.it'],
      url: `${ORIGIN}/`, inLanguage: 'en', publisher: ref(ORGANIZATION_ID) },
  ]
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const plainText = html => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()

export function breadcrumbTrail(path, title) {
  const trail = [{ path: '/', name: 'Keyframe.it Studio' }]
  if (path === '/') return trail
  const parts = path.split('/').filter(Boolean)
  if (parts.length > 1) trail.push({ path: `/${parts[0]}`, name: { docs: 'Docs', learn: 'Learn', examples: 'Examples', gallery: 'Sprite gallery' }[parts[0]] || parts[0] })
  const app = APPLICATIONS.find(app => app.path === path)
  trail.push({ path, name: app?.name || title })
  return trail
}

export function breadcrumbHtml(path, title) {
  if (path === '/') return ''
  return `<nav class="site-breadcrumbs" aria-label="Breadcrumb"><ol>${breadcrumbTrail(path, title).map((crumb, index, trail) => `<li>${index === trail.length - 1 ? `<span aria-current="page">${escapeHtml(crumb.name)}</span>` : `<a href="${crumb.path}">${escapeHtml(crumb.name)}</a>`}</li>`).join('')}</ol></nav>`
}

/** One linked graph per canonical page; the same entities retain the same IDs and details. */
export function schemaForPage({ path, title, description, faq = [], gallery }) {
  if (!path.startsWith('/') || path.includes('?') || path.includes('#') || (path !== '/' && path.endsWith('/'))) throw new Error(`Expected a clean canonical path: ${path}`)
  const url = ORIGIN + path, pageId = `${url}#webpage`
  const app = APPLICATIONS.find(app => app.path === path)
  const docApp = APPLICATIONS.find(app => path === `/docs/${app.slug}`)
  const guide = guides.find(guide => path === `/learn/${guide.id}`)
  const guideApp = APPLICATIONS.find(app => app.slug === guide?.tool) || APPLICATIONS[0]
  const example = examples.find(example => path === `/examples/${example.id}`)
  const marketing = ['/spine-alternative', '/pixi-spine', '/slot-symbol-animation'].includes(path)
  const collections = ['/', '/docs', '/learn', '/examples', '/showcase', '/updates', '/gallery']
  const page = {
    '@type': collections.includes(path) ? 'CollectionPage' : path === '/crew' ? 'AboutPage' : path === '/docs/faq' ? 'FAQPage' : 'WebPage',
    '@id': pageId, name: title, description, url, inLanguage: 'en', isPartOf: ref(WEBSITE_ID), publisher: ref(ORGANIZATION_ID),
  }
  const nodes = [...identity(), page]
  if (path !== '/') {
    page.breadcrumb = ref(`${url}#breadcrumb`)
    nodes.push({ '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: breadcrumbTrail(path, title).map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, name: crumb.name, item: ORIGIN + crumb.path })) })
  }
  const tool = path === '/photo-to-3d-model' ? APPLICATIONS[2] : path === '/sprite-animator' ? APPLICATIONS[1] :
    ['/image-to-pixel-art','/gif-to-pixel-art','/sprite-sheet-maker','/pixel-art-benchmarks','/aseprite-alternative','/gallery'].includes(path) || path.startsWith('/gallery/') ? APPLICATIONS[3] : null
  if (tool) page.about = ref(tool.id)
  const relevant = tool ? [tool] : path === '/' || path === '/docs' ? APPLICATIONS : app ? [app] : docApp ? [docApp] : guide ? [guideApp] : example || marketing ? [APPLICATIONS[0]] : []
  nodes.push(...relevant.map(application))
  if (app && path !== '/') { page.mainEntity = ref(app.id); page.about = ref(app.id) }
  if (path === '/crew') page.about = ref(ORGANIZATION_ID)
  if (guide || docApp || marketing) {
    const about = docApp || guideApp
    page.mainEntity = ref(`${url}#article`)
    page.about = ref(about.id)
    nodes.push({ '@type': 'TechArticle', '@id': `${url}#article`, headline: title, description, url, inLanguage: 'en',
      mainEntityOfPage: ref(pageId), isPartOf: ref(WEBSITE_ID), author: ref(ORGANIZATION_ID), publisher: ref(ORGANIZATION_ID), about: ref(about.id), image: `${ORIGIN}/og-image.png` })
  }
  if (example) {
    page.mainEntity = ref(`${url}#example`)
    page.about = ref(APPLICATIONS[0].id)
    nodes.push({ '@type': 'CreativeWork', '@id': `${url}#example`, name: example.name, description: example.summary, url,
      genre: example.category, inLanguage: 'en', mainEntityOfPage: ref(pageId), publisher: ref(ORGANIZATION_ID), about: ref(APPLICATIONS[0].id) })
  }
  let entries = gallery?.map(item => ({ name: item.title, id: `${ORIGIN}${item.path}#webpage` }))
  if (path === '/') entries = APPLICATIONS.map(app => ({ name: app.name, id: app.id }))
  if (path === '/docs') entries = [...APPLICATIONS.map(app => ({ name: `${app.name} docs`, id: `${ORIGIN}/docs/${app.slug}#webpage` })), { name: 'FAQ', id: `${ORIGIN}/docs/faq#webpage` }]
  if (path === '/learn') entries = guides.map(guide => ({ name: guide.title, id: `${ORIGIN}/learn/${guide.id}#webpage` }))
  if (path === '/examples') entries = examples.map(example => ({ name: example.name, id: `${ORIGIN}/examples/${example.id}#webpage` }))
  if (entries) {
    page.mainEntity = ref(`${url}#collection`)
    nodes.push({ '@type': 'ItemList', '@id': `${url}#collection`, name: title, numberOfItems: entries.length,
      itemListElement: entries.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, name: entry.name, item: ref(entry.id) })) })
  }
  if (faq.length) {
    const questions = faq.map(([question, answer]) => ({ '@type': 'Question', name: plainText(question), acceptedAnswer: { '@type': 'Answer', text: plainText(answer) } }))
    if (path === '/docs/faq') page.mainEntity = questions
    else {
      page.hasPart = ref(`${url}#faq`)
      nodes.push({ '@type': 'FAQPage', '@id': `${url}#faq`, url: `${url}#faq`, name: `${title}: frequently asked questions`, inLanguage: 'en', isPartOf: ref(pageId), mainEntity: questions })
    }
  }
  return { '@context': 'https://schema.org', '@graph': nodes }
}

export function schemaScript(options) {
  return `<script type="application/ld+json" id="site-schema">${JSON.stringify(schemaForPage(options)).replace(/</g, '\\u003c')}</script>`
}

/** Regenerate legacy/head markup without accumulating duplicate or stale schema blocks. */
export function withSchema(html, options) {
  const clean = html.replace(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '')
  if (!clean.includes('</head>')) throw new Error(`Missing head in ${options.path}`)
  return clean.replace('</head>', `${schemaScript(options)}\n</head>`)
}
