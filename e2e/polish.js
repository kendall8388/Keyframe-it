// Manual browser harness against the actual production build; no test dependencies in the app.
const phone = document.querySelector('#phone'), result = document.querySelector('#result')
const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
document.querySelector('#check').onclick = async () => {
  try {
    const d = phone.contentDocument, w = phone.contentWindow
    const assert = (condition,message) => {if(!condition) throw new Error(message)}
    assert(d.querySelector('.compact-panels'),'Editor has not loaded yet')
    const panels = [...d.querySelectorAll('.compact-panels button')]
    for(const name of ['Hierarchy','Inspector','Timeline','Canvas']) {
      panels.find(b => b.textContent === name).click();await tick()
      const zone = {Hierarchy:'.main>.dock-zone.left',Inspector:'.main>.dock-zone.right',Timeline:'.app>.dock-zone.bottom',Canvas:'.viewport-wrap'}[name]
      assert(d.querySelector(zone).getBoundingClientRect().width > 300,`${name} is too narrow`)
      assert(d.documentElement.scrollWidth <= 391,`${name} overflows the phone viewport`)
    }
    const menu = d.querySelector('[aria-label="Menu — file, import & export"]')
    const before = d.querySelector('input[aria-label="y"]')?.value ?? d.querySelector('.first-bounce output')?.textContent
    menu.focus();menu.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',code:'ArrowDown',bubbles:true}));await tick()
    assert(d.activeElement?.textContent.includes('New'),'Menu did not focus its first item')
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await tick()
    assert(d.activeElement === menu,'Menu did not restore focus')
    const after = d.querySelector('input[aria-label="y"]')?.value ?? d.querySelector('.first-bounce output')?.textContent
    assert(before === after,'Menu keyboard navigation changed the pose')
    result.textContent = 'PASS: 390px canvas, hierarchy, inspector and timeline; no horizontal page overflow; keyboard menu focus and pose preservation.'
  } catch(e) {result.textContent = 'FAIL: '+e.message}
}
document.querySelector('#homepage').onclick = () => {phone.src='/?tour=1';result.textContent='Mobile homepage'}
document.querySelector('#proof').onclick = () => {phone.contentDocument.querySelector('.proof-section').scrollIntoView();result.textContent='Mobile artwork comparison'}
