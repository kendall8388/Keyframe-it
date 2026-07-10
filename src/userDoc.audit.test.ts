import { existsSync, readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import type { SkeletonDoc } from './types'

// Parity audit of the USER'S actual project (blackIce_char_test_character.json at repo
// root, if present) — reuses the export-parity harness machinery via a dynamic import so
// this file stays a thin runner.
const FILE = 'blackIce_char_test_character.json'

describe.skipIf(!existsSync(FILE))('user project parity', () => {
  it('blackIce project doc exports 1:1', async () => {
    const { checkDoc, dedupe } = await import('./exportParityKit')
    const d = JSON.parse(readFileSync(FILE, 'utf8')) as SkeletonDoc
    const problems = checkDoc(d, 'blackIce-project')
    if (problems.length) console.log(dedupe(problems, 40).join('\n'))
    expect(dedupe(problems)).toEqual([])
  })
})
