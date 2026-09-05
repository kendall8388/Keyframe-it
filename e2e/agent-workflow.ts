// Browser-driven integration fixture. This is not included in the production build.
import { installAgentApi } from '../src/agentApi'
import { initTabs } from '../src/tabs'
import { initHistory, undo, redo } from '../src/history'
import { useStore } from '../src/store'
import { IDENTITY_TRANSFORM } from '../src/types'
import { loadProject } from '../src/persistence'
import { parseDoc } from '../src/io'
initHistory()
installAgentApi(initTabs())
const api = () => (globalThis as any).keyframe
const output = document.querySelector('#results')!
const log = (text: string) => { output.textContent += `\n${text}` }
const assert = (value: unknown, label: string) => { if (!value) throw new Error(label); log(`PASS ${label}`) }
const ok = async (result: any) => { const r = await result; if (r.ok === false) throw new Error(r.error); return r }
const show = (src: string, alt: string) => { const img = document.createElement('img'); img.src = src; img.alt = alt; document.querySelector('#media')!.append(img) }
document.querySelector('#run')!.addEventListener('click', async () => {
  output.textContent = 'Running…'
  try {
    await ok(api().ready())
    const previous = useStore.getState().projectId
    useStore.getState().newTab()
    const c = document.createElement('canvas'); c.width = c.height = 96
    const g = c.getContext('2d')!; g.fillStyle = '#ffc346'; g.beginPath(); g.arc(48, 48, 36, 0, Math.PI * 2); g.fill()
    useStore.setState({ projectName: 'Agent workflow verification', doc: { version: 1, name: 'Agent workflow verification', fps: 24,
      bones: [{ id: 'root', name: 'root', parentId: null, length: 0, setup: { ...IDENTITY_TRANSFORM } }],
      images: [{ id: crypto.randomUUID(), name: 'coin', src: c.toDataURL(), width: 96, height: 96 }], slots: [], animations: [] } })
    const s = useStore.getState()
    useStore.setState({ doc: { ...s.doc, slots: [{ id: 'coin-slot', name: 'coin', boneId: 'root', imageId: s.doc.images[0].id, order: 0, offset: { ...IDENTITY_TRANSFORM } }] } })
    const initial = useStore.getState().doc
    const bad = api().buildAnimation({ name: 'bad', duration: 2, poses: [{ time: 0, bones: { root: { x: 5 }, typo: { rotation: 10 } } }] })
    assert(bad.ok === false && useStore.getState().doc === initial, 'invalid clip leaves document unchanged')
    await ok(api().buildAnimation({ name: 'bounce', duration: 2, fps: 24, loop: true, poses: [{ time: 0, bones: { root: { y: 0, scaleX: 1, scaleY: 1 } } }, { time: .5, bones: { root: { y: -30, scaleX: .9, scaleY: 1.1 } } }, { time: 1, bones: { root: { y: 0, scaleX: 1.15, scaleY: .85 } } }, { time: 1.5, bones: { root: { y: -12, scaleX: .97, scaleY: 1.03 } } }] }))
    undo(); assert(useStore.getState().doc === initial, 'whole clip undoes in one step'); redo()
    const check = await ok(api().inspectAnimation('bounce'))
    assert(check.loopDiscontinuities.length === 0, 'loop endpoints match')
    const layers = await ok(api().editImageLayers('coin', [{ action: 'add', name: 'Editable label', text: { str: 'K', font: 'Arial', size: 40, bold: true, italic: false, outline: 2, fill: '#ffffff', stroke: '#87520f', x: 48, y: 48 } }]))
    assert(layers.layers.length === 2 && layers.layers[1].text.str === 'K', 'text remains editable')
    const id = layers.layers[1].id, before = useStore.getState().doc
    const failedLayer = await api().editImageLayers('coin', [{ action: 'update', id, patch: { opacity: .5 } }, { action: 'delete', id: 'missing' }])
    assert(failedLayer.ok === false && useStore.getState().doc === before, 'invalid layer batch leaves composite and layers unchanged')
    await ok(api().editImageLayers('coin', [{ action: 'update', id, patch: { text: { str: 'KF', size: 32 } } }]))
    const sheet = await ok(api().renderContactSheet('bounce', { samples: 8, size: 180 }))
    assert(sheet.emptyFrames.length === 0 && sheet.edgeFrames.length === 0, 'all contact-sheet frames contain unclipped artwork')
    show(sheet.dataUrl, 'Eight sampled poses of the bouncing coin')
    for (const format of ['project', 'gif', 'spine']) {
      const result = await ok(api().exportArtifact({ format, animation: 'bounce', size: 128, fps: 8, version: '4.2' }))
      assert(result.artifact.bytes > 100, `${format} export contains bytes`)
      if (format === 'gif') show(result.artifact.dataUrl, 'Animated coin preview')
      if (format === 'project') {
        const roundtrip = parseDoc(await (await fetch(result.artifact.dataUrl)).text())
        assert(roundtrip.images[0].editorDocument?.layers[1].text?.str === 'KF', 'project export preserves editable text')
      }
      const a = document.createElement('a'); a.href = result.artifact.dataUrl; a.download = result.artifact.name; a.textContent = `Download ${format}`; document.querySelector('#media')!.append(a)
    }
    await ok(api().saveProject())
    const projectId = useStore.getState().projectId
    localStorage.setItem('kf:agent-test-project', projectId)
    const saved = await loadProject(projectId)
    assert(saved?.doc.images[0].editorDocument?.layers.length === 2, 'saved project contains editable layers')
    await ok(api().openProject(previous))
    assert(useStore.getState().projectId === previous, 'handoff can return to the previous project')
    log('ALL WORKFLOW CHECKS PASSED')
  } catch (e) { log(`FAIL ${e instanceof Error ? e.stack : e}`) }
})
document.querySelector('#restore')!.addEventListener('click', async () => {
  output.textContent = 'Checking persisted data…'
  try {
    await ok(api().ready())
    const previous = useStore.getState().projectId
    await ok(api().openProject(localStorage.getItem('kf:agent-test-project')))
    assert(useStore.getState().doc.animations[0].name === 'bounce', 'clip restored across page reload')
    assert(api().getImageLayers('coin').layers[1].text.str === 'KF', 'editable text restored across page reload')
    await ok(api().openProject(previous))
    log('PERSISTENCE CHECKS PASSED')
  } catch (e) { log(`FAIL ${String(e)}`) }
})
