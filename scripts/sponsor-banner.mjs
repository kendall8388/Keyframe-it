import { readFileSync } from 'node:fs'
const ads = JSON.parse(readFileSync('content/getquicksigns-ads.json', 'utf8'))
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const assets = '/sponsors/getquicksigns'

export function sponsorBanner() {
  const slides = ads.map((ad, index) => {
    // Only the first creative requests images on page load; others hydrate before appearing.
    const deferred = index > 0 ? 'data-' : ''
    return `<div data-sponsor-slide data-title="${escape(ad.title)}" role="group" aria-roledescription="slide" aria-label="${index + 1} of ${ads.length}: ${escape(ad.title)}"${index ? ' hidden' : ''}><a href="${escape(ad.url)}" target="_blank" rel="noopener sponsored" data-event="sponsor_open" data-id="${ad.id}" data-placement="home-hero" aria-label="${escape(ad.title)} at GetQuickSigns (opens in a new tab)"><picture><source media="(max-width: 760px)" ${deferred}srcset="${assets}/${ad.id}-mobile.webp 1x, ${assets}/${ad.id}-mobile@2x.webp 2x" width="320" height="100"><img ${deferred}src="${assets}/${ad.id}-desktop.webp" ${deferred}srcset="${assets}/${ad.id}-desktop.webp 1x, ${assets}/${ad.id}-desktop@2x.webp 2x" width="970" height="250" alt="${escape(ad.alt)}" loading="lazy" decoding="async"></picture></a></div>`
  }).join('')
  return `<section class="sponsor-banner" data-sponsor-banner role="region" aria-roledescription="carousel" aria-label="GetQuickSigns advertisements"><div class="sponsor-shell"><div class="sponsor-caption"><span>Advertisement</span><span>Our other shop · GetQuickSigns</span></div><div class="sponsor-stage">${slides}</div><div class="sponsor-controls" data-sponsor-controls hidden><button type="button" data-sponsor-previous aria-label="Previous GetQuickSigns ad">←</button><span data-sponsor-counter aria-hidden="true">1 / ${ads.length}</span><button type="button" data-sponsor-next aria-label="Next GetQuickSigns ad">→</button><button type="button" data-sponsor-pause aria-label="Pause ad rotation" aria-pressed="false">Pause</button></div><span class="sponsor-announcement" data-sponsor-announcement aria-live="polite" aria-atomic="true"></span></div></section>`
}
