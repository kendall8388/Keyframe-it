import { initializeBannerCarousel } from './bannerCarousel'

export function initializeSponsorBanner(root: HTMLElement): () => void {
  return initializeBannerCarousel(root, { prefix: 'sponsor', pauseLabel: 'Pause ad rotation', startLabel: 'Start ad rotation', itemLabel: 'Ad' })
}
