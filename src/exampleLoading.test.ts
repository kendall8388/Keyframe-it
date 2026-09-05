import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from './store'
import { loadCatDoc, loadMonkeyDoc, loadNoirDoc, buildMeshSwapDemo } from './example'
import { buildBlankSymbol, buildSlotSymbolDoc } from './symbol'
import { clearSaveTarget } from './io'
import { doc } from './testkit'

vi.mock('./example', () => ({
  loadCatDoc: vi.fn(), loadMonkeyDoc: vi.fn(), loadNoirDoc: vi.fn(), buildMeshSwapDemo: vi.fn(),
}))
vi.mock('./symbol', async (importOriginal) => ({
  ...await importOriginal<typeof import('./symbol')>(),
  buildBlankSymbol: vi.fn(), buildSlotSymbolDoc: vi.fn(),
}))
vi.mock('./io', async (importOriginal) => ({
  ...await importOriginal<typeof import('./io')>(), clearSaveTarget: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  useStore.setState({
    doc: doc({ name: 'My artwork' }), projectId: 'existing-project', projectName: 'My artwork',
    activeSkinId: 'old-outfit', welcomeOpen: true, toasts: [],
  })
  const example = doc({ name: 'Example' })
  vi.mocked(loadCatDoc).mockResolvedValue(example)
  vi.mocked(loadMonkeyDoc).mockResolvedValue(example)
  vi.mocked(loadNoirDoc).mockResolvedValue(example)
  vi.mocked(buildMeshSwapDemo).mockReturnValue(example)
  vi.mocked(buildBlankSymbol).mockReturnValue(example)
  vi.mocked(buildSlotSymbolDoc).mockReturnValue(example)
})

describe('opening examples preserves project boundaries', () => {
  it.each(['loadExample', 'loadMonkeyExample', 'loadNoirExample', 'loadMeshSwapExample', 'loadSlotSymbol', 'loadBlankSymbol'] as const)(
    '%s creates a fresh identity and clears the old save target and skin', async (action) => {
      const previous = useStore.getState().doc
      const changes: string[] = []
      const unsubscribe = useStore.subscribe((s, prev) => {
        if (s.doc !== prev.doc) changes.push(s.projectId)
      })
      try { await useStore.getState()[action]() } finally { unsubscribe() }
      const current = useStore.getState()
      expect(current.projectId).not.toBe('existing-project')
      expect(changes).not.toContain('existing-project') // autosave never sees the example under the old ID
      expect(current.projectName).toBe('Example')
      expect(current.activeSkinId).toBeNull()
      expect(clearSaveTarget).toHaveBeenCalledOnce()
      expect(previous.name).toBe('My artwork')
    },
  )

  it('keeps the project and start screen intact when an example is unavailable', async () => {
    vi.mocked(loadNoirDoc).mockResolvedValue(null)
    const previous = useStore.getState().doc
    expect(await useStore.getState().loadNoirExample()).toBe(false)
    expect(useStore.getState().doc).toBe(previous)
    expect(useStore.getState().projectId).toBe('existing-project')
    expect(useStore.getState().welcomeOpen).toBe(true)
    expect(clearSaveTarget).not.toHaveBeenCalled()
    expect(useStore.getState().toasts[0].message).toContain('try again')
  })

  it('does not replace a project opened while a download was in flight', async () => {
    let finish!: (value: ReturnType<typeof doc>) => void
    vi.mocked(loadMonkeyDoc).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const loading = useStore.getState().loadMonkeyExample()
    const next = doc({ name: 'Another project' })
    useStore.getState().loadDoc(next)
    const nextId = useStore.getState().projectId
    finish(doc({ name: 'Late example' }))
    expect(await loading).toBe(false)
    expect(useStore.getState().doc).toBe(next)
    expect(useStore.getState().projectId).toBe(nextId)
  })
})
