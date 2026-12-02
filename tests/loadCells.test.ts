import dgram from 'node:dgram'
import { describe, expect, it } from 'vitest'
import { CsvFollower, LoadCellInput, parseCellPacket, parseCellText, toKg } from '../src/main/loadCells'
import { oscEncode } from '../src/main/protocols'
import { analyse } from '../src/renderer/src/engine/analysis'
import { autoMap, checkCells } from '../src/renderer/src/engine/loadCells'
import { makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('load-cell parsing', () => {
  it('reads units, text lines, JSON and OSC', () => {
    expect(toKg('812')).toBe(812); expect(toKg('0.81 t')).toBeCloseTo(810); expect(toKg('8 kN')).toBeCloseTo(815.8, 0); expect(toKg('H1')).toBeUndefined()
    expect(parseCellText('H1 812\nH2,0.5 t\nH3;7,9 kN', 1)).toEqual([{ id: 'H1', kg: 812, t: 1 }, { id: 'H2', kg: 500, t: 1 }, expect.objectContaining({ id: 'H3' })])
    expect(parseCellText('{"cells":[{"id":"A","kg":300},{"tag":"B","value":"1.2 kN"}]}', 1).map((r) => [r.id, Math.round(r.kg)])).toEqual([['A', 300], ['B', 122]])
    expect(parseCellPacket(oscEncode('/loadcell/H4', [{ f: 640.5 }]), 1)).toEqual([{ id: 'H4', kg: 640.5, t: 1 }])
    expect(parseCellPacket(oscEncode('/loadcell', ['H5', { f: 100 }]), 1)).toEqual([{ id: 'H5', kg: 100, t: 1 }])
  })
  it('follows long and wide CSV logs', () => {
    const long = new CsvFollower()
    expect(long.feed('time,id,load (kN)\n10:00,H1,8\n10:00,H2,4\n', 1).map((r) => [r.id, Math.round(r.kg)])).toEqual([['H1', 816], ['H2', 408]])
    const wide = new CsvFollower()
    expect(wide.feed('Timestamp;H1;H2\n2026-12-03 10:00:00;812;790\n', 1).map((r) => [r.id, r.kg])).toEqual([['H1', 812], ['H2', 790]])
    const bare = new CsvFollower()
    expect(bare.feed('H1,812\n', 1)).toEqual([{ id: 'H1', kg: 812, t: 1 }])
  })
  it('receives readings over UDP', async () => {
    const got: unknown[] = []
    const input = new LoadCellInput(() => ({ webContents: { send: (_c: string, r: unknown) => got.push(r) } }) as never)
    await input.startUdp(19300)
    const s = dgram.createSocket('udp4')
    await new Promise<void>((r) => s.send('H1 812', 19300, '127.0.0.1', () => r()))
    await new Promise((r) => setTimeout(r, 100))
    s.close(); input.stopAll()
    expect(got).toEqual([[expect.objectContaining({ id: 'H1', kg: 812 })]])
  })
})

describe('load-cell checks', () => {
  it('compares readings with planned hook loads and ratings', () => {
    const p = newProject()
    const h1 = makeHoist('h500', { x: -4, y: 0, z: 8 }, 'H1'), h2 = makeHoist('h500', { x: 4, y: 0, z: 8 }, 'H2')
    p.objects.push(h1, h2, makeTruss('global-f34', { x: -4, y: 0, z: 7 }, 8, 'Truss'))
    const a = analyse(p)
    const plan = a.hoists[h1.id].loadKg
    p.loadCells = { cells: autoMap(p, ['H1', 'Motor 2'], []) }
    expect(p.loadCells.cells!.map((c) => c.hoistId)).toEqual([h1.id, h2.id])
    const now = 10000
    let r = checkCells(p, a, { H1: { kg: plan + 5, t: now }, 'Motor 2': { kg: plan + 200, t: now } }, now)
    expect(r.map((x) => x.status)).toEqual(['ok', 'alarm'])
    r = checkCells(p, a, { H1: { kg: 900, t: now }, 'Motor 2': { kg: plan, t: now - 20000 } }, now)
    expect(r.map((x) => x.status)).toEqual(['over', 'stale'])
  })
})
