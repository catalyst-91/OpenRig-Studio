import { describe, expect, it } from 'vitest'
import { cableDraft, setAudioOut, type AutoCableOptions } from '../src/renderer/src/engine/autoCable'
import { analyse } from '../src/renderer/src/engine/analysis'
import { dependencies } from '../src/renderer/src/engine/showDay'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { stageBoxCsv, stagePatchRows } from '../src/renderer/src/export/stageBoxPatch'
import { makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'

const v = (x: number, y = 0, z = 0) => ({ x, y, z })
const equipment = (name: string, x: number) => makeBox(name, v(x), v(.5, .5, .5), 'load')
const options: AutoCableOptions = { mode: 'truss', sourceId: '', trussId: '', universe: 1, distro: '', side: 'all', firstOut: 1, slackM: .5, limitM: 0 }

describe('auto cable', () => {
  it('enters the selected truss at the near end and routes separately per universe', () => {
    const p = newProject()
    const node = equipment('DMX node', 10)
    const truss = makeTruss('global-f34', v(-5, 2, 4), 12)
    const add = (station: number, universe: number, address: number) => makeFixture(p, 'generic:spot', v(-5 + station, 2, 4),
      { universe, address, trussMount: { trussId: truss.id, chord: 'bottom-far', station } })
    const fixtures = [add(2, 1, 1), add(10, 1, 51), add(6, 2, 1)]
    p.objects.push(node, truss, ...fixtures)
    let id = 0
    const choose = { ...options, sourceId: node.id, trussId: truss.id }
    const plan = cableDraft(p, choose, () => String(++id))
    expect(plan.routes.map((r) => r.points.at(-1)?.objectId)).toEqual([fixtures[1].id, fixtures[0].id, fixtures[2].id])
    expect(plan.routes[0].points[1]).toMatchObject({ objectId: truss.id, trussEnd: 1 })
    expect(plan.routes[2].from).toBe('DMX node · U2 out')
    p.production = { routes: plan.routes }
    const rerun = cableDraft(p, choose, () => String(++id))
    expect(rerun.routes.map((r) => r.id)).toEqual(plan.routes.map((r) => r.id))
    expect(rerun.replacing).toHaveLength(3)
  })

  it('keeps manual inputs and excludes overlapping patch when filling a universe', () => {
    const p = newProject()
    const node = equipment('Node', 0), manualSource = equipment('Other node', -5)
    const make = (x: number, address: number) => makeFixture(p, 'generic:spot', v(x), { fid: address, address, universe: 1 })
    const [one, two, spare, manual] = [make(3, 1), make(4, 2), make(7, 101), make(-4, 200)]
    p.objects.push(node, manualSource, one, two, spare, manual)
    p.production = { routes: [{ id: 'existing', name: 'Existing', type: 'dmx', spec: '', from: 'Other node', to: manual.name,
      points: [{ objectId: manualSource.id, pos: manualSource.pos }, { objectId: manual.id, pos: manual.pos }], slackM: 0, quantity: 1 }] }
    const plan = cableDraft(p, { ...options, mode: 'universe', sourceId: node.id }, () => 'new')
    expect(plan.routes.map((route) => route.points.at(-1)?.objectId)).toEqual([spare.id])
    expect(plan.replacing).toEqual([])
    expect(plan.warnings.filter((message) => message.includes('overlaps'))).toHaveLength(2)
  })

  it('fills only amp inputs on the chosen side using available physical outputs', () => {
    const p = newProject()
    const source = equipment('Desk', 2), left = equipment('Stage −X rack', -4), right = equipment('Stage +X rack', 4)
    source.stageIo = { modelId: 'console', outputs: 3 }; left.ampRack = { channels: 3 }; right.ampRack = { channels: 2 }
    p.objects.push(source, left, right)
    setAudioOut(p, { sourceId: source.id, out: 1, rackId: right.id, channel: 1, label: 'Fill L' })
    let id = 0
    const plan = cableDraft(p, { ...options, mode: 'amp-side', sourceId: source.id, side: 'negative' }, () => String(++id))
    expect(plan.audioOuts?.map((row) => [row.out, row.rackId])).toEqual([[1, right.id], [2, left.id], [3, left.id]])
    expect(plan.routes).toHaveLength(2)
    expect(plan.warnings.join()).toContain('no free output')
    p.production = { routes: plan.routes, audioOuts: plan.audioOuts }
    expect(stagePatchRows(p)[0].rows.map((row) => row.status)).toEqual(['Route pending', 'Routed', 'Routed'])
    expect(stageBoxCsv(p)).toContain('Fill L')
    expect(buildPdfHtml(p, analyse(p), ['stagebox-outs'], {}, [])).toContain('Stagebox Patch Outs · Desk')
    expect(dependencies(p).edges.some((edge) => edge.from === source.id && edge.to === left.id)).toBe(true)
    expect(() => setAudioOut(p, { sourceId: source.id, out: 2, rackId: right.id, channel: 1 })).toThrow('already patched')
  })

  it('cables entered signal links and anchors power routes from the selected outlet schedule', () => {
    const p = newProject()
    const a = equipment('Distro location', 0), b = equipment('Video rack', 5), c = equipment('Projector', 7)
    b.powerW = 1800
    p.objects.push(a, b, c)
    p.preview = { signals: [{ id: 'network', kind: 'Dante', from: b.id, output: 'Primary', to: c.id, input: 'Network', backup: false }] }
    expect(cableDraft(p, { ...options, mode: 'signals', sourceId: '' }, () => 'net').routes[0]).toMatchObject({ type: 'network', spec: 'Dante', from: 'Video rack · Primary' })
    expect(cableDraft(p, { ...options, mode: 'power', sourceId: a.id, distro: 'Distro' }, () => 'pow').routes[0]).toMatchObject({
      type: 'power', spec: 'Power · Distro/1 L1', from: 'Distro location · outlet 1', to: 'Video rack'
    })
  })
})
