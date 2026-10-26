import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentWorkflow } from './agentWorkflow'
import { useStore } from './store'
import { doc } from './testkit'
import { loadProject, saveProject } from './persistence'
vi.mock('./persistence', () => ({ saveProject: vi.fn().mockResolvedValue(undefined), loadProject: vi.fn(), listProjects: vi.fn().mockResolvedValue([]) }))
let dispose: (() => void) | undefined
beforeEach(() => { useStore.setState({ doc: doc(), projectId: 'agent-test', projectName: 'Agent test', editorSession: null }); vi.clearAllMocks() })
afterEach(() => dispose?.())
const clip = { name: 'idle', duration: 2, poses: [{ time: 0, bones: { root: { rotation: 10 } } }] }
describe('agent workflow', () => {
  it('reopening the active project saves live edits without restoring an older database record', async () => {
    const workflow = createAgentWorkflow(Promise.resolve()); dispose = workflow.dispose
    await workflow.api.ready()
    workflow.api.buildAnimation(clip)
    const current = useStore.getState().doc, session = workflow.api.sessionInfo()
    vi.mocked(loadProject).mockResolvedValue({ id: 'agent-test', name: 'Old saved version', doc: doc(), updatedAt: 1 })
    expect(await workflow.api.openProject('agent-test')).toMatchObject({ ok: true, reused: true, projectId: session.projectId, revision: session.revision })
    expect(useStore.getState().doc).toBe(current)
    expect(loadProject).not.toHaveBeenCalled()
    expect(saveProject).toHaveBeenCalledWith(expect.objectContaining({ id: 'agent-test', doc: current }))
  })
  it('gates writes until project restoration finishes', async () => {
    let release!: () => void
    const workflow = createAgentWorkflow(new Promise<void>(resolve => { release = resolve })); dispose = workflow.dispose
    expect(workflow.api.buildAnimation(clip)).toMatchObject({ ok: false, error: expect.stringContaining('restoring') })
    expect(useStore.getState().doc.animations).toHaveLength(0)
    release(); await workflow.api.ready()
    expect(workflow.api.buildAnimation(clip)).toMatchObject({ ok: true })
  })
  it('commits a clip in one document update and rejects stale edits', async () => {
    const workflow = createAgentWorkflow(Promise.resolve()); dispose = workflow.dispose
    await workflow.api.ready()
    const expected = workflow.api.sessionInfo()
    let writes = 0
    const off = useStore.subscribe((s, prev) => { if (s.doc !== prev.doc) writes++ })
    expect(workflow.api.buildAnimation(clip, expected)).toMatchObject({ ok: true })
    expect(writes).toBe(1)
    expect(workflow.api.buildAnimation({ ...clip, name: 'another' }, expected)).toMatchObject({ ok: false })
    expect(writes).toBe(1); off()
  })
  it('rejects truncating animation keys and reports save failures', async () => {
    const workflow = createAgentWorkflow(Promise.resolve()); dispose = workflow.dispose
    await workflow.api.ready()
    workflow.api.buildAnimation({ ...clip, loop: true })
    const before = useStore.getState().doc
    expect(workflow.api.configureAnimation('idle', { duration: 1 })).toMatchObject({ ok: false })
    expect(useStore.getState().doc).toBe(before)
    vi.mocked(saveProject).mockRejectedValueOnce(new Error('quota'))
    expect(await workflow.api.saveProject()).toMatchObject({ ok: false, error: 'quota' })
  })
})
