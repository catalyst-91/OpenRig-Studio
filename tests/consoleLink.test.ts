import dgram from 'node:dgram'
import { describe, expect, it } from 'vitest'
import { citpDecode, citpPLoc, eosPatchEntry, fromPsn, oscDecode, oscEncode, psnData, psnDecode, psnInfo, toPsn } from '../src/main/protocols'
import { ConsoleLink } from '../src/main/consoleLink'
import { comparePatch } from '../src/renderer/src/panels/ConsoleLink'

describe('console link protocols', () => {
  it('OSC round trip', () => {
    const b = oscEncode('/eos/cmd', ['Chan 1 At Full#', 42, { f: 1.5 }])
    expect(b.length % 4).toBe(0)
    const [m] = oscDecode(b)
    expect(m.address).toBe('/eos/cmd')
    expect(m.args[0]).toBe('Chan 1 At Full#'); expect(m.args[1]).toBe(42); expect(m.args[2]).toBeCloseTo(1.5)
  })
  it('reads an Eos patch reply', () => {
    const [m] = oscDecode(oscEncode('/eos/out/get/patch/101/1/list/0/12', [0, 'uid', 'SL spot', 'Robe', 'MegaPointe', 513]))
    expect(eosPatchEntry(m)).toEqual({ channel: 101, part: 1, label: 'SL spot', manufacturer: 'Robe', model: 'MegaPointe', address: 513 })
  })
  it('PSN data and info round trip, with the stage-to-PSN axes', () => {
    const t = [{ id: 7, name: 'Singer', pos: toPsn(1, 2, 1.5), speed: [0, 0, 0] as [number, number, number] }]
    const d = psnDecode(psnData(t, 123n, 4))!
    expect(d.kind).toBe('data')
    expect(d.trackers[0].id).toBe(7)
    const back = fromPsn(d.trackers[0].pos)
    expect(back.x).toBeCloseTo(1); expect(back.y).toBeCloseTo(2); expect(back.z).toBeCloseTo(1.5)
    const i = psnDecode(psnInfo('OpenRig', t, 1n, 1))!
    expect(i.system).toBe('OpenRig'); expect(i.trackers[0].name).toBe('Singer')
  })
  it('CITP PLoc round trip', () => {
    expect(citpDecode(citpPLoc('OpenRig Studio'))).toEqual({ name: 'OpenRig Studio', type: 'Visualizer', state: 'Running', tcpPort: 0 })
  })
})

describe('Eos link over loopback', () => {
  it('pulls the patch from a console answering OSC', async () => {
    const consoleRx = 18000, consoleTx = 18001
    const fake = dgram.createSocket('udp4')
    const patch = [[101, 1, 'Spot 1', 513], [102, 1, 'Spot 2', 530], [201, 1, 'Wash', 1]] as const
    fake.on('message', (msg, r) => {
      for (const m of oscDecode(msg)) {
        if (m.address === '/eos/get/patch/count') fake.send(oscEncode('/eos/out/get/patch/count', [patch.length]), consoleTx, r.address)
        const i = /^\/eos\/get\/patch\/index\/(\d+)$/.exec(m.address)
        if (i) { const [ch, part, label, a] = patch[Number(i[1])]; fake.send(oscEncode(`/eos/out/get/patch/${ch}/${part}/list/0/1`, [Number(i[1]), 'u', label, 'Generic', 'Spot', a]), consoleTx, r.address) }
      }
    })
    await new Promise<void>((res) => fake.bind(consoleRx, '127.0.0.1', () => res()))
    const link = new ConsoleLink(() => null)
    await link.eosConnect('127.0.0.1', consoleRx, consoleTx)
    const got = await link.eosPullPatch(3000)
    link.stopAll(); fake.close()
    expect(got.map((g) => g.channel)).toEqual([101, 102, 201])
    const fx = [{ fid: 101, universe: 2, address: 1 }, { fid: 102, universe: 2, address: 20 }, { fid: 301, universe: 1, address: 100 }] as unknown as Parameters<typeof comparePatch>[0]
    const d = comparePatch(fx, got)
    expect(d.map((x) => x.state)).toEqual(['match', 'address', 'console-only', 'rig-only'])
  })
})
