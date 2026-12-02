import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { motorFailure, solveFrame } from '../src/renderer/src/engine/frame3d'
import { solveChains } from '../src/renderer/src/engine/structural'
import { makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

function run(spans: number, motors: number[]) {
  const p = newProject()
  p.objects.push(...Array.from({ length: spans }, (_, i) => makeTruss('global-f34', { x: i * 3, y: 0, z: 6 }, 3, 'T' + (i + 1))))
  p.objects.push(...motors.map((x, i) => makeHoist('h500', { x, y: 0, z: 6.2 }, 'M' + (i + 1))))
  return p
}

describe('3D frame solver', () => {
  it('matches the continuous-beam solution for a straight run', () => {
    const p = run(3, [0, 3, 6, 9])
    const a = analyse(p)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    const chain = solveChains(p, a)[0].share.map((s) => s.continuousKg)
    const hoists = f.reactions.filter((r) => r.kind === 'hoist').sort((x, y) => x.name.localeCompare(y.name)).map((r) => r.byCase.GQ.fz)
    // springy chains let the reactions even out a little; within 10 % of the rigid-support answer
    hoists.forEach((kg, i) => expect(Math.abs(kg - chain[i]) / chain[i]).toBeLessThan(0.1))
    expect(hoists[1] / hoists[0]).toBeGreaterThan(2)
    const total = hoists.reduce((s, x) => s + x, 0)
    expect(Math.abs(total - a.trusses[p.objects[0].id].selfKg * 3)).toBeLessThan(2)
  })

  it('reports a deflected shape and member utilisation', () => {
    const p = run(1, [0, 3])
    const f = solveFrame(p, analyse(p))
    expect(f.members).toHaveLength(1)
    const mid = f.shape.members[0].points.reduce((m, q) => Math.min(m, q.d.z), 0)
    expect(mid).toBeLessThan(0)
    expect(f.members[0].util).toBeGreaterThan(0)
    expect(f.members[0].util).toBeLessThan(0.2)
  })

  it('one motor failure: the load finds the neighbours, or the span drops', () => {
    const p = run(3, [0, 3, 6, 9])
    const r = motorFailure(p, analyse(p))
    expect(r).toHaveLength(4)
    const inner = r.find((x) => x.name === 'M2')!
    expect(inner.collapses).toBe(false) // joined truss cantilevers or spans 6 m over the gap
    expect(inner.worstHoist!.kg).toBeGreaterThan(0)
    const single = motorFailure(run(1, [0, 3]), analyse(run(1, [0, 3])))
    expect(single.every((x) => x.collapses)).toBe(true)
  })

  it('a free-standing upright under wind gets head sway, a base moment and a buckling check', () => {
    const p = newProject()
    const up = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 0 }, 6, 'Mast')
    up.rot = { x: 0, y: -90, z: 0 }
    p.objects.push(up)
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 15, gustMs: 20, windFrom: 0 } as typeof p.weather
    const f = solveFrame(p, analyse(p))
    expect(f.error).toBeUndefined()
    const m = f.members.find((x) => x.id === up.id)!
    expect(m.role).toBe('upright')
    expect(m.allowAxialKN).toBeGreaterThan(0)
    const base = f.reactions.find((r) => r.kind === 'base')!
    expect(base.byCase.GW0.m).toBeGreaterThan(0)
    expect(m.caseId).not.toBe('GQ')
  })

  it('a ground-support roof carries its loads down the towers and sways under wind', () => {
    const p = newProject()
    const d = 0.29, trim = 7
    const xs = [-5, 5], ys = [0, 6]
    for (const y of ys) for (const x of xs) {
      const t = makeTruss('prolyte-h30v', { x, y, z: 0 }, trim - d / 2, `Tower ${x},${y}`)
      t.rot = { x: 0, y: -90, z: 0 }
      p.objects.push(t, makeTruss('prolyte-h30v', { x: x - d / 2, y, z: trim }, d, 'Block'))
      p.objects[p.objects.length - 1].piece = 'cube'
    }
    for (const y of ys) p.objects.push(makeTruss('prolyte-h30v', { x: xs[0] + d / 2, y, z: trim }, 10 - d, `Beam ${y}`))
    for (const x of xs) { const t = makeTruss('prolyte-h30v', { x, y: d / 2, z: trim }, 6 - d, `Side ${x}`); t.rot = { x: 0, y: 0, z: 90 }; p.objects.push(t) }
    p.weather = { ...(p.weather ?? {}), on: true, windMs: 12, gustMs: 15, windFrom: 0 } as typeof p.weather
    const a = analyse(p)
    const f = solveFrame(p, a)
    expect(f.error).toBeUndefined()
    const bases = f.reactions.filter((r) => r.kind === 'base')
    expect(bases).toHaveLength(4)
    const down = bases.reduce((s, b) => s + b.byCase.GQ.fz, 0)
    const self = p.objects.filter((o) => o.kind === 'truss').reduce((s, o) => s + ((a.trusses[o.id]?.selfKg ?? a.towers[o.id]?.selfKg) ?? 0), 0)
    expect(down).toBeGreaterThan(self * 0.9)
    // wind from upstage pushes the roof downstage: the bases resist with a horizontal force towards +Y
    expect(bases.reduce((s, b) => s + b.byCase.GW0.fy, 0)).toBeGreaterThan(0)
    expect(f.members.filter((m) => m.role === 'upright')).toHaveLength(4)
  })
})
