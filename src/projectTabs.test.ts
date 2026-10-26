import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from './store'
import { saveProject } from './persistence'
import { doc } from './testkit'

vi.mock('./persistence', () => ({ saveProject: vi.fn(), loadProject: vi.fn() }))
const initialTabs = () => Array.from({ length: 50 }, (_, i) => ({ id: `project-${i}`, name: `Character ${i}` }))
const lastMessage = () => { const items = useStore.getState().toasts; return items[items.length - 1]?.message }
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(saveProject).mockResolvedValue(undefined)
  useStore.setState({ projectId: 'project-25', projectName: 'My edited character', doc: doc({ name: 'My edited character' }), openTabs: initialTabs(), editorSession: null, toasts: [] })
})

describe('closing other project tabs keeps saved work safe', () => {
  it('waits for the active project to commit, then keeps its identity and document', async () => {
    let commit!: () => void
    vi.mocked(saveProject).mockReturnValue(new Promise(resolve => { commit = resolve }))
    const before = useStore.getState(), closing = before.closeOtherTabs()
    expect(useStore.getState().openTabs).toBe(before.openTabs)
    expect(saveProject).toHaveBeenCalledWith({ id: before.projectId, name: before.projectName, doc: before.doc, updatedAt: expect.any(Number) })
    commit(); expect(await closing).toBe(true)
    expect(useStore.getState().openTabs).toEqual([{ id: before.projectId, name: before.projectName }])
    expect(useStore.getState().projectId).toBe(before.projectId)
    expect(useStore.getState().doc).toBe(before.doc)
    expect(saveProject).toHaveBeenCalledOnce()
    expect(lastMessage()).toContain('saved projects are still')
  })

  it('leaves every tab open when storage rejects the save', async () => {
    const before = useStore.getState()
    vi.mocked(saveProject).mockRejectedValue(new Error('Storage full'))
    expect(await before.closeOtherTabs()).toBe(false)
    expect(useStore.getState().openTabs).toBe(before.openTabs)
    expect(useStore.getState().projectId).toBe(before.projectId)
    expect(useStore.getState().doc).toBe(before.doc)
    expect(lastMessage()).toContain('No tabs were closed')
  })

  it.each(['document edit', 'rename', 'project switch', 'tab change', 'image editor opens'] as const)('aborts if a %s happens while saving', async change => {
    let commit!: () => void
    vi.mocked(saveProject).mockReturnValue(new Promise(resolve => { commit = resolve }))
    const before = useStore.getState(), closing = before.closeOtherTabs()
    if (change === 'document edit') useStore.setState({ doc: { ...before.doc, fps: 24 } })
    if (change === 'rename') useStore.setState({ projectName: 'A new name' })
    if (change === 'project switch') useStore.setState({ projectId: 'project-26' })
    if (change === 'tab change') useStore.setState({ openTabs: [...before.openTabs, { id: 'new-project', name: 'New project' }] })
    if (change === 'image editor opens') useStore.setState({ editorSession: { src: 'data:image/png;base64,AA==', name: 'Unsaved image edit' } })
    const changed = useStore.getState()
    commit(); expect(await closing).toBe(false)
    expect(useStore.getState().openTabs).toBe(changed.openTabs)
    expect(useStore.getState().doc).toBe(changed.doc)
    expect(useStore.getState().projectId).toBe(changed.projectId)
    expect(useStore.getState().editorSession).toBe(changed.editorSession)
    expect(lastMessage()).toContain('No tabs were closed')
  })

  it('keeps image edits open and does not save an incomplete image-editor session', async () => {
    useStore.setState({ editorSession: { src: 'data:image/png;base64,AA==', name: 'Unapplied image' } })
    const before = useStore.getState()
    expect(await before.closeOtherTabs()).toBe(false)
    expect(saveProject).not.toHaveBeenCalled()
    expect(useStore.getState().openTabs).toBe(before.openTabs)
    expect(useStore.getState().editorSession).toBe(before.editorSession)
  })
})
