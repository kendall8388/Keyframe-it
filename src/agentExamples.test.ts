import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openAgentExample } from './agentExamples'
import { useStore } from './store'
import { loadProject, saveProject, type ProjectRecord } from './persistence'
import { loadCatDoc, loadMonkeyDoc, loadNoirDoc, buildMeshSwapDemo } from './example'
import { buildBlankSymbol, buildSlotSymbolDoc } from './symbol'
import { doc } from './testkit'

vi.mock('./persistence', () => ({ saveProject: vi.fn(), loadProject: vi.fn() }))
vi.mock('./example', () => ({ loadCatDoc: vi.fn(), loadMonkeyDoc: vi.fn(), loadNoirDoc: vi.fn(), buildMeshSwapDemo: vi.fn() }))
vi.mock('./symbol', () => ({ buildBlankSymbol: vi.fn(), buildSlotSymbolDoc: vi.fn() }))
let unsubscribe: () => void
const saved = new Map<string, ProjectRecord>()
const record = (id: string, source?: 'cat' | 'monkey') => ({ id, name: 'Same display name', doc: doc({ name: 'Same display name', ...(source ? { exampleSource: source } : {}) }), updatedAt: 1 })
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }

beforeEach(() => {
  vi.clearAllMocks(); saved.clear()
  useStore.setState({ doc: doc({ name: 'My character' }), projectId: 'mine', projectName: 'My character', editorSession: null, openTabs: [{ id: 'mine', name: 'My character' }], toasts: [] })
  vi.mocked(saveProject).mockImplementation(async rec => { saved.set(rec.id, structuredClone(rec)) })
  vi.mocked(loadProject).mockImplementation(async id => saved.get(id))
  vi.mocked(loadCatDoc).mockImplementation(async () => doc({ name: 'Cat demo' }))
  vi.mocked(loadMonkeyDoc).mockImplementation(async () => doc({ name: 'Monkey demo' }))
  vi.mocked(loadNoirDoc).mockImplementation(async () => doc({ name: 'Noir demo' }))
  vi.mocked(buildMeshSwapDemo).mockImplementation(() => doc({ name: 'Mesh demo' }))
  vi.mocked(buildBlankSymbol).mockImplementation(() => doc({ name: 'Blank demo' }))
  vi.mocked(buildSlotSymbolDoc).mockImplementation(() => doc({ name: 'Symbol demo' }))
  // The real tab subscription registers new identities; this isolated observer avoids browser IDB.
  unsubscribe = useStore.subscribe((state, previous) => {
    if (state.projectId !== previous.projectId && !state.openTabs.some(tab => tab.id === state.projectId)) useStore.setState({ openTabs: [...state.openTabs, { id: state.projectId, name: state.projectName }] })
  })
})
afterEach(() => unsubscribe())

describe('agent example opens', () => {
  it('fifty awaited retries make one example tab and keep the active edited document', async () => {
    const original = useStore.getState().doc
    const first = await openAgentExample('cat'); expect(first).toMatchObject({ ok: true, reused: false })
    const id = useStore.getState().projectId
    useStore.getState().setProjectName('My edited cat')
    const edited = useStore.getState().doc
    for (let i = 0; i < 49; i++) expect(await openAgentExample('cat')).toMatchObject({ ok: true, projectId: id, reused: true })
    expect(useStore.getState().doc).toBe(edited); expect(useStore.getState().openTabs).toHaveLength(2)
    expect(saved.get('mine')?.doc).toEqual(original); expect(loadCatDoc).toHaveBeenCalledOnce(); expect(saveProject).toHaveBeenCalledOnce()
  })
  it('coalesces simultaneous example requests before loading or saving twice', async () => {
    const fetch = deferred<ReturnType<typeof doc>>(); vi.mocked(loadCatDoc).mockReturnValue(fetch.promise)
    const requests = Array.from({ length: 50 }, () => openAgentExample('cat'))
    expect(new Set(requests).size).toBe(1)
    await Promise.resolve(); fetch.resolve(doc({ name: 'Cat' }))
    const results = await Promise.all(requests)
    expect(results.every(result => result.ok)).toBe(true); expect(loadCatDoc).toHaveBeenCalledOnce(); expect(saveProject).toHaveBeenCalledOnce(); expect(useStore.getState().openTabs).toHaveLength(2)
  })
  it('reopens an edited exact-source open tab without loading a fresh example', async () => {
    const existing = record('edited-cat', 'cat'); existing.doc.fps = 17; saved.set(existing.id, existing)
    useStore.setState({ openTabs: [...useStore.getState().openTabs, { id: existing.id, name: existing.name }] })
    expect(await openAgentExample('cat')).toMatchObject({ ok: true, reused: true, projectId: existing.id })
    expect(useStore.getState().doc.fps).toBe(17); expect(loadCatDoc).not.toHaveBeenCalled(); expect(saved.has('mine')).toBe(true)
  })
  it('never uses names or a stale record of the active project to claim a match', async () => {
    saved.set('mine', record('mine', 'cat')); saved.set('other', record('other'))
    useStore.setState({ projectName: 'Cat demo', openTabs: [...useStore.getState().openTabs, { id: 'other', name: 'Cat demo' }] })
    expect(await openAgentExample('cat')).toMatchObject({ ok: true, reused: false })
    expect(useStore.getState().projectId).not.toBe('mine'); expect(loadCatDoc).toHaveBeenCalledOnce()
  })
  it('makes another copy only for explicit asNew: true and validates options', async () => {
    await openAgentExample('cat'); const id = useStore.getState().projectId
    expect(await openAgentExample('cat', { asNew: true })).toMatchObject({ ok: true, reused: false })
    expect(useStore.getState().projectId).not.toBe(id); expect(useStore.getState().openTabs).toHaveLength(3)
    expect(await openAgentExample('cat', { asNew: 'true' } as never)).toMatchObject({ ok: false })
    expect(await openAgentExample('cat', { newCopy: true } as never)).toMatchObject({ ok: false })
    expect(await openAgentExample('unknown')).toMatchObject({ ok: false }); expect(useStore.getState().openTabs).toHaveLength(3)
  })
  it('does not leave current work when the outgoing save fails', async () => {
    const before = useStore.getState().doc; vi.mocked(saveProject).mockRejectedValueOnce(new Error('Storage full'))
    expect(await openAgentExample('cat')).toEqual({ ok: false, error: 'Storage full' })
    expect(useStore.getState().doc).toBe(before); expect(useStore.getState().projectId).toBe('mine'); expect(loadCatDoc).not.toHaveBeenCalled()
  })
  it('rejects a project switch or same-project edit during the outgoing save', async () => {
    for (const switchProject of [false, true]) {
      const wait = deferred<void>(); vi.mocked(saveProject).mockReturnValueOnce(wait.promise)
      const opening = openAgentExample('cat')
      if (switchProject) useStore.getState().restoreProject('other', 'Other project', doc())
      else useStore.getState().setProjectName('Edited during save')
      const current = useStore.getState().doc; wait.resolve()
      expect(await opening).toMatchObject({ ok: false, error: expect.stringContaining('Project changed') }); expect(useStore.getState().doc).toBe(current)
    }
    expect(loadCatDoc).not.toHaveBeenCalled()
  })
  it('protects work edited during an example download', async () => {
    const download = deferred<ReturnType<typeof doc>>(); vi.mocked(loadCatDoc).mockReturnValue(download.promise)
    const opening = openAgentExample('cat'); await Promise.resolve()
    useStore.getState().setProjectName('Human edit'); const edited = useStore.getState().doc
    download.resolve(doc({ name: 'Late Cat' }))
    expect(await opening).toMatchObject({ ok: false }); expect(useStore.getState().doc).toBe(edited); expect(useStore.getState().projectId).toBe('mine')
  })
  it('refuses an open human image editor before saving, reusing, or loading', async () => {
    useStore.setState({ editorSession: { imageId: 'art' } as never })
    expect(await openAgentExample('cat')).toMatchObject({ ok: false, error: expect.stringContaining('image editor') })
    expect(loadCatDoc).not.toHaveBeenCalled(); expect(saveProject).not.toHaveBeenCalled()
  })
  it.each(['monkey', 'noir', 'mesh-swap', 'gem', 'coin', 'seven', 'bell', 'cherry', 'blank'])(
    'reuses %s without duplicating tabs on retry', async name => {
      expect(await openAgentExample(name)).toMatchObject({ ok: true, reused: false })
      const id = useStore.getState().projectId
      expect(await openAgentExample(name)).toMatchObject({ ok: true, projectId: id, reused: true }); expect(useStore.getState().openTabs).toHaveLength(2)
    },
  )
})
