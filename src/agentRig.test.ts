import { describe, expect, it } from 'vitest'
import { prepareBoneBetween, inspectRig, type BoneBetweenOptions } from './agentRig'
import { computeWorldMatrices } from './engine/pose'
import { applyToPoint } from './math'
import { bone, doc, image, slot } from './testkit'

const endpoints = (): BoneBetweenOptions => ({ name: 'foreArmL', start: { x: 28, y: -37 }, end: { x: 91, y: 43 } })
describe('joint-to-joint bone preparation', () => {
  it.each([
    { rotation: 90 }, { rotation: 37, scaleX: 2, scaleY: 2 }, { rotation: 41, scaleX: 2.5, scaleY: .4 },
    { rotation: -37, scaleX: -2, scaleY: 1.5 }, { rotation: 19, scaleX: 1.1, scaleY: -2, shearX: 16, shearY: -9 },
  ])('matches both WORLD endpoints under transformed parents: %j', transform => {
    const parent = bone('upperArmL', 'root', { x: 15, y: -14, ...transform }), source = doc({ bones: [bone('root', null, { x: -8, rotation: 12, scaleX: 1.2, scaleY: .8 }), parent] })
    const input = endpoints(), result = prepareBoneBetween(source, parent.name, input)
    const world = computeWorldMatrices(result.doc.bones, new Map(result.doc.bones.map(bone => [bone.id, bone.setup]))), matrix = world.get(result.bone.id)!, end = applyToPoint(matrix, result.bone.length, 0)
    expect(matrix[4]).toBeCloseTo(input.start.x, 8); expect(matrix[5]).toBeCloseTo(input.start.y, 8)
    expect(end[0]).toBeCloseTo(input.end.x, 8); expect(end[1]).toBeCloseTo(input.end.y, 8)
    expect(result.bone.setup.scaleX).toBe(1); expect(result.bone.setup.scaleY).toBe(1); expect(result.doc.bones[0]).toBe(source.bones[0]); expect(source.bones).toHaveLength(2)
  })
  it('preserves existing artwork, animation and document metadata as one additive result', () => {
    const source = doc({ name: 'My rig', images: [image('art')], slots: [slot('body', 'root', 'art', 0)], animations: [{ id: 'idle', name: 'Idle', duration: 1, tracks: {} }] }), before = JSON.stringify(source)
    const result = prepareBoneBetween(source, 'root', endpoints())
    expect(JSON.stringify(source)).toBe(before); expect(result.doc).not.toBe(source); expect(result.doc.slots).toBe(source.slots); expect(result.doc.images).toBe(source.images); expect(result.doc.animations).toBe(source.animations); expect(result.doc.name).toBe('My rig')
    expect(result.bone.parentId).toBe('root'); expect(result.geometry.start).toEqual(endpoints().start)
  })
  it.each([
    { ...endpoints(), start: { x: NaN, y: 1 } }, { ...endpoints(), end: { x: 1, y: Infinity } },
    { ...endpoints(), end: { x: 1e6 + 1, y: 0 } }, { ...endpoints(), start: { x: 2, y: 3 }, end: { x: 2, y: 3 } },
    { ...endpoints(), name: 'root' }, { ...endpoints(), name: '  ' }, { name: 'new' }, { ...endpoints(), length: 80 },
  ])('rejects invalid inputs without leaving a fragment: %j', options => {
    const source = doc(), before = JSON.stringify(source)
    expect(() => prepareBoneBetween(source, 'root', options as BoneBetweenOptions)).toThrow(); expect(JSON.stringify(source)).toBe(before); expect(source.bones).toHaveLength(1)
  })
  it('rejects missing or ambiguous parents, invalid graphs and collapsed transforms', () => {
    expect(() => prepareBoneBetween(doc(), 'missing', endpoints())).toThrow('missing')
    expect(() => prepareBoneBetween(doc({ bones: [bone('root', null), { ...bone('other', 'root'), name: 'root' }] }), 'root', endpoints())).toThrow('ambiguous')
    expect(() => prepareBoneBetween(doc({ bones: [bone('root', null, { scaleX: 0 })] }), 'root', endpoints())).toThrow('scale')
    expect(() => prepareBoneBetween(doc({ bones: [bone('root', 'missing')] }), 'root', endpoints())).toThrow('missing parent')
    expect(() => prepareBoneBetween(doc({ bones: [bone('root', 'child'), bone('child', 'root')] }), 'root', endpoints())).toThrow('cycle')
  })
})

describe('advisory setup-rig inspection', () => {
  it('measures endpoints and parent-tip gaps without changing any source geometry', () => {
    const upper = { ...bone('upperArmL', 'root', { x: 10, y: 20, rotation: 90 }), length: 50 }, fore = { ...bone('foreArmL', upper.id, { x: 70 }), length: 40 }
    const source = doc({ bones: [bone('root', null), upper, fore] }), before = JSON.stringify(source), report = inspectRig(source, { anatomy: 'humanoid' }), measured = report.bones[1]
    expect(measured.start).toEqual({ x: 10, y: 20 }); expect(measured.end.x).toBeCloseTo(10); expect(measured.end.y).toBeCloseTo(70)
    expect(report.bones[2].parentTipGap).toBeCloseTo(20); expect(report.issues).toMatchObject([{ code: 'limb-joint-gap', severity: 'warning', bones: ['upperArmL', 'foreArmL'] }]); expect(JSON.stringify(source)).toBe(before)
    expect(inspectRig(source).issues).toEqual([])
  })
  it('flags mostly horizontal named long limbs only for humanoid inspection', () => {
    const limbs = ['upperArmL', 'foreArmL', 'thighL', 'shinL'].map(name => ({ ...bone(name, 'root'), length: 80 })), source = doc({ bones: [bone('root', null), ...limbs] })
    expect(inspectRig(source).issues).toEqual([])
    expect(inspectRig(source, { anatomy: 'humanoid' }).issues).toMatchObject([{ code: 'mostly-horizontal-limbs', severity: 'warning', bones: limbs.map(bone => bone.name) }])
  })
  it('does not blanket-warn for control rigs, zero-length joint rigs or horizontal arms in a T-pose', () => {
    const controls = ['control1', 'control2', 'control3', 'control4'].map(name => ({ ...bone(name, 'root'), length: 80 }))
    expect(inspectRig(doc({ bones: [bone('root', null), ...controls] }), { anatomy: 'humanoid' }).issues).toEqual([])
    const joints = ['upperArmL', 'foreArmL', 'thighL', 'shinL'].map(name => ({ ...bone(name, 'root'), length: 0 }))
    expect(inspectRig(doc({ bones: [bone('root', null), ...joints] }), { anatomy: 'humanoid' }).issues).toEqual([])
    const tpose = ['upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'shinL', 'thighR', 'shinR'].map(name => ({ ...bone(name, 'root', { rotation: /thigh|shin/.test(name) ? 90 : 0 }), length: 80 }))
    expect(inspectRig(doc({ bones: [bone('root', null), ...tpose] }), { anatomy: 'humanoid' }).issues).toEqual([])
  })
  it('keeps clean limb connections and intentional torso branches free of gap warnings', () => {
    let source = doc()
    source = prepareBoneBetween(source, 'root', { name: 'upperArmL', start: { x: 10, y: 10 }, end: { x: 20, y: 50 } }).doc
    source = prepareBoneBetween(source, 'upperArmL', { name: 'foreArmL', start: { x: 20, y: 50 }, end: { x: 30, y: 90 } }).doc
    expect(inspectRig(source, { anatomy: 'humanoid' }).issues).toEqual([])
  })
})
