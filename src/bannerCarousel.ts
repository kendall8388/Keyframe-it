type CarouselOptions = { prefix: string; pauseLabel: string; startLabel: string; itemLabel: string }

/** Rotate visible images without changing a hovered or focused link. */
export function initializeBannerCarousel(root: HTMLElement, { prefix, pauseLabel, startLabel, itemLabel }: CarouselOptions): () => void {
  const slides = Array.from(root.querySelectorAll<HTMLElement>(`[data-${prefix}-slide]`))
  const previous = root.querySelector<HTMLButtonElement>(`[data-${prefix}-previous]`)!
  const next = root.querySelector<HTMLButtonElement>(`[data-${prefix}-next]`)!
  const pause = root.querySelector<HTMLButtonElement>(`[data-${prefix}-pause]`)!
  const counter = root.querySelector<HTMLElement>(`[data-${prefix}-counter]`)!
  const announcement = root.querySelector<HTMLElement>(`[data-${prefix}-announcement]`)!
  const controls = root.querySelector<HTMLElement>(`[data-${prefix}-controls]`)!
  if (slides.length < 2) return () => {}

  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let active = 0, requested = 0, generation = 0, timer: number | undefined
  let rotating = !motion.matches, visible = false, hovered = false, focused = false, disposed = false
  const decoded = new Map<HTMLElement, Promise<void>>()
  controls.hidden = false

  function clearTimer() { if (timer !== undefined) { window.clearTimeout(timer); timer = undefined } }
  function sync() {
    clearTimer()
    pause.textContent = rotating ? 'Pause' : 'Play'
    pause.setAttribute('aria-label', rotating ? pauseLabel : startLabel)
    pause.setAttribute('aria-pressed', String(!rotating))
    if (!disposed && rotating && visible && !hovered && !focused && !document.hidden)
      timer = window.setTimeout(() => { void show(requested + 1, false) }, 8000)
  }
  function load(slide: HTMLElement) {
    if (!decoded.has(slide)) {
      const image = slide.querySelector<HTMLImageElement>('img')!
      for (const source of slide.querySelectorAll<HTMLSourceElement>('source[data-srcset]')) {
        source.srcset = source.dataset.srcset!
        delete source.dataset.srcset
      }
      if (image.dataset.srcset) { image.srcset = image.dataset.srcset; delete image.dataset.srcset }
      if (image.dataset.src) { image.src = image.dataset.src; delete image.dataset.src }
      // A requested slide needs to decode even while its picture is still hidden.
      image.loading = 'eager'
      decoded.set(slide, image.decode().catch(error => { decoded.delete(slide); throw error }))
    }
    return decoded.get(slide)!
  }
  async function show(index: number, manual: boolean) {
    clearTimer()
    requested = (index + slides.length) % slides.length
    const target = requested, current = ++generation
    try { await load(slides[target]) } catch { if (current === generation && !disposed) { requested = active; sync() }; return }
    if (disposed || current !== generation) return
    // Focus/hover may have arrived while an automatic next image was decoding.
    if (!manual && (!rotating || !visible || hovered || focused || document.hidden)) { requested = active; sync(); return }
    // A slow manual load must not hide a link the user has since moved focus back onto.
    if (target !== active && slides[active].contains(document.activeElement)) { requested = active; sync(); return }
    slides[active].hidden = true
    slides[target].hidden = false
    active = target
    counter.textContent = `${active + 1} / ${slides.length}`
    if (manual) announcement.textContent = `${slides[active].dataset.title}. ${itemLabel} ${active + 1} of ${slides.length}.`
    sync()
  }
  const onPrevious = () => { void show(requested - 1, true) }
  const onNext = () => { void show(requested + 1, true) }
  const onPause = () => { rotating = !rotating; sync() }
  const onEnter = () => { hovered = true; sync() }
  const onLeave = () => { hovered = false; sync() }
  const onFocus = () => { focused = true; sync() }
  const onBlur = (e: FocusEvent) => { focused = !!e.relatedTarget && root.contains(e.relatedTarget as Node); sync() }
  const onMotion = () => { if (motion.matches) rotating = false; sync() }
  const observer = new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting); sync() })
  observer.observe(root)
  previous.addEventListener('click', onPrevious)
  next.addEventListener('click', onNext)
  pause.addEventListener('click', onPause)
  root.addEventListener('mouseenter', onEnter)
  root.addEventListener('mouseleave', onLeave)
  root.addEventListener('focusin', onFocus)
  root.addEventListener('focusout', onBlur)
  document.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', onMotion)
  sync()
  return () => {
    disposed = true; generation++; clearTimer(); observer.disconnect()
    previous.removeEventListener('click', onPrevious); next.removeEventListener('click', onNext); pause.removeEventListener('click', onPause)
    root.removeEventListener('mouseenter', onEnter); root.removeEventListener('mouseleave', onLeave)
    root.removeEventListener('focusin', onFocus); root.removeEventListener('focusout', onBlur)
    document.removeEventListener('visibilitychange', sync); motion.removeEventListener('change', onMotion)
  }
}
