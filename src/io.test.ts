import { describe, expect, it } from 'vitest'
import { repairDocGraph } from './io'
import { bone, doc } from './testkit'

describe('repairDocGraph', () => {
  it('returns the same object for a healthy graph', () => {
    const d = doc({ bones: [bone('root', null), bone('a', 'root'), bone('b', 'a')] })
    expect(repairDocGraph(d)).toBe(d)
  })

  it('reattaches a dangling parent to the root', () => {
    const d = doc({ bones: [bone('root', null), bone('a', 'GONE')] })
    const r = repairDocGraph(d)
    expect(r.bones.find((b) => b.id === 'a')?.parentId).toBe('root')
  })

  it('cuts a parent cycle so every bone reaches a root', () => {
    const d = doc({ bones: [bone('root', null), bone('a', 'b'), bone('b', 'a')] })
    const r = repairDocGraph(d)
    // walk up from every bone — must terminate
    for (const b of r.bones) {
      const seen = new Set<string>()
      let cur: string | null = b.id
      while (cur) {
        expect(seen.has(cur)).toBe(false)
        seen.add(cur)
        cur = r.bones.find((x) => x.id === cur)?.parentId ?? null
      }
    }
  })

  it('repairs an all-cycle doc with no root at all', () => {
    const d = doc({ bones: [bone('a', 'b'), bone('b', 'a')] })
    const r = repairDocGraph(d)
    expect(r.bones.some((b) => b.parentId === null)).toBe(true)
    for (const b of r.bones) {
      const seen = new Set<string>()
      let cur: string | null = b.id
      while (cur) {
        expect(seen.has(cur)).toBe(false)
        seen.add(cur)
        cur = r.bones.find((x) => x.id === cur)?.parentId ?? null
      }
    }
  })
})
