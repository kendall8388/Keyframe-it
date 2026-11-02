import { useStore } from './store'
import { loadProject, saveProject } from './persistence'

export const EXAMPLE_NAMES = ['cat', 'monkey', 'noir', 'mesh-swap', 'gem', 'coin', 'seven', 'bell', 'cherry', 'blank'] as const
type ExampleName = typeof EXAMPLE_NAMES[number]
export type ExampleOptions = { asNew?: boolean }
type ExampleResult = { ok: true; projectId: string; projectName: string; example: ExampleName; reused: boolean; bones: number; parts: number; animations: string[] } | { ok: false; error: string }
type State = ReturnType<typeof useStore.getState>
const pending = new Map<ExampleName, Promise<ExampleResult>>()

function unchanged(initial: State) {
  const current = useStore.getState()
  if (current.projectId !== initial.projectId || current.doc !== initial.doc) throw new Error('Project changed while opening the example; read the current session before retrying.')
  if (current.editorSession) throw new Error('Apply or close the image editor before opening an example.')
  return current
}
function result(example: ExampleName, reused: boolean): ExampleResult {
  const s = useStore.getState()
  return { ok: true, projectId: s.projectId, projectName: s.projectName, example, reused, bones: s.doc.bones.length, parts: s.doc.slots.length, animations: s.doc.animations.map(a => a.name) }
}
async function open(example: ExampleName, asNew: boolean): Promise<ExampleResult> {
  try {
    const initial = useStore.getState()
    unchanged(initial)
    // Active work always wins over its older autosaved record, including unsaved edits.
    if (!asNew && initial.doc.exampleSource === example) return result(example, true)
    let existing: Awaited<ReturnType<typeof loadProject>>
    if (!asNew) {
      for (const tab of initial.openTabs) {
        if (tab.id === initial.projectId) continue
        const record = await loadProject(tab.id)
        unchanged(initial)
        if (record?.doc.exampleSource === example) { existing = record; break }
      }
    }
    // Do not switch away from unsaved work if browser storage cannot commit it.
    await saveProject({ id: initial.projectId, name: initial.projectName, doc: initial.doc, updatedAt: Date.now() })
    unchanged(initial)
    if (existing) {
      if (!useStore.getState().openTabs.some(tab => tab.id === existing!.id)) throw new Error('The example tab was closed while opening it; read the current session before retrying.')
      useStore.getState().restoreProject(existing.id, existing.name, existing.doc)
      return result(example, true)
    }
    const s = useStore.getState()
    const loaders: Record<ExampleName, () => void | Promise<boolean>> = {
      cat: () => s.loadExample(), monkey: () => s.loadMonkeyExample(), noir: () => s.loadNoirExample(),
      'mesh-swap': () => s.loadMeshSwapExample(), blank: () => s.loadBlankSymbol(),
      gem: () => s.loadSlotSymbol('gem'), coin: () => s.loadSlotSymbol('coin'), seven: () => s.loadSlotSymbol('seven'),
      bell: () => s.loadSlotSymbol('bell'), cherry: () => s.loadSlotSymbol('cherry'),
    }
    if (await loaders[example]() === false) throw new Error('The example could not be loaded, or the project changed while it was loading. Your current work was kept.')
    if (useStore.getState().doc.exampleSource !== example) throw new Error('Active project changed while opening the example; read the current session before retrying.')
    return result(example, false)
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) } }
}

/** Agent/deep-link opens resume a known starting point. Explicit UI loaders still make new projects. */
export function openAgentExample(name: string, options: ExampleOptions = {}): Promise<ExampleResult> {
  const example = typeof name === 'string' ? name.toLowerCase() : ''
  if (!(EXAMPLE_NAMES as readonly string[]).includes(example)) return Promise.resolve({ ok: false, error: `Unknown example "${String(name)}" (have: ${EXAMPLE_NAMES.join(', ')}).` })
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => key !== 'asNew') || (options.asNew !== undefined && typeof options.asNew !== 'boolean')) return Promise.resolve({ ok: false, error: 'Example options must be { asNew?: boolean }; use asNew: true only for an intentional new copy.' })
  const id = example as ExampleName
  if (options.asNew === true) return open(id, true)
  const underway = pending.get(id)
  if (underway) return underway
  const request = open(id, false)
  pending.set(id, request)
  void request.finally(() => { if (pending.get(id) === request) pending.delete(id) })
  return request
}
