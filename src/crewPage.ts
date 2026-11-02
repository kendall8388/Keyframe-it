export {}

const cheer = document.querySelector<HTMLButtonElement>('[data-crew-cheer]')
const credits = document.getElementById('credits')
const status = document.querySelector<HTMLElement>('[data-crew-cheer-status]')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

if (cheer && credits && status) {
  cheer.hidden = false
  cheer.addEventListener('click', () => {
    status.textContent = 'A big pixel-powered thank-you to the crew!'
    // This is a local celebration, with no messages, counters or stored visitor data.
    credits.querySelectorAll('.crew-confetti').forEach(particle => particle.remove())
    if (reducedMotion.matches) return
    for (let i = 0; i < 24; i++) {
      const particle = document.createElement('span')
      particle.className = 'crew-confetti'
      particle.setAttribute('aria-hidden', 'true')
      particle.style.setProperty('--particle-color', ['#88f2d0', '#c4a1ff', '#ffe18f', '#8ecbff'][i % 4])
      particle.style.setProperty('--dx', `${Math.cos(i / 24 * Math.PI * 2) * (70 + Math.random() * 100)}px`)
      particle.style.setProperty('--dy', `${Math.sin(i / 24 * Math.PI * 2) * 70 - 30}px`)
      particle.style.setProperty('--spin', `${Math.random() * 360}deg`)
      particle.addEventListener('animationend', () => particle.remove(), { once: true })
      credits.append(particle)
    }
  })
}
