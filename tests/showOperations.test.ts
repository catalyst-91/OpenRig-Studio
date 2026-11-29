import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { compareProjects, mergedProject } from '../src/renderer/src/engine/projectMerge'
import { schematicLinks } from '../src/renderer/src/engine/schematic'
import { captureAssembly, changeImpact, insertAssembly, moveDraft, simulateFailure } from '../src/renderer/src/engine/showOperations'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { makeBox, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

const at = (x: number, y = 0, z = 0) => ({ x, y, z })
const box = (name: string, x: number) => makeBox(name, at(x), { x: 1, y: 1, z: 1 }, 'set')

describe('show operations', () => {
  it('previews cable length changes without applying the move', () => {
    const p = newProject()
    const src = box('Source', 0), dst = box('End', 1)
    p.objects.push(src, dst)
    p.production = { routes: [{ id: 'R', type: 'dmx', name: 'Path', from: src.name, to: dst.name, spec: '', slackM: 0, quantity: 1,
      points: [{ objectId: src.id, pos: src.pos }, { objectId: dst.id, pos: dst.pos }] }] }
    const next = moveDraft(p, [dst.id], at(2))
    expect(changeImpact(p, next, [])).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Path', section: 'Cable routes', detail: '1000 mm → 3000 mm' })]))
    expect(dst.pos.x).toBe(1)
  })

  it('traces a backup path around an unavailable router', () => {
    const p = newProject()
    const source = box('Media', 0), router = box('Router', 1), output = box('Screen', 2)
    p.objects.push(source, router, output)
    p.preview = { signals: [
      { id: '1', from: source.id, to: router.id, kind: 'Video', output: '1', input: '1', backup: false },
      { id: '2', from: router.id, to: output.id, kind: 'Video', output: '1', input: '1', backup: false },
      { id: '3', from: source.id, to: output.id, kind: 'Video', output: '2', input: '2', backup: true }
    ] }
    expect(simulateFailure(p, { devices: [router.id], power: [], led: [] })).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Router', section: 'Video offline' }),
      expect.objectContaining({ name: 'Screen', section: 'Video backup' })
    ]))
  })

  it('remaps internal supports and signal references in reusable assemblies', () => {
    const p = newProject(), truss = makeTruss('global-f34', at(1, 2, 5), 3, 'LX')
    const motor = makeHoist('h250-d8p', at(2, 2, 5.16))
    motor.supportTrussId = truss.id; motor.housePointId = 'old-roof'
    p.objects.push(truss, motor)
    p.preview = { signals: [{ id: 'one', kind: 'Control', from: truss.id, to: motor.id, output: '1', input: '2', backup: false }] }
    const a = captureAssembly(p, [motor.id, truss.id], 'LX rig', 'rig')
    const into = newProject()
    let n = 0
    const ids = insertAssembly(into, a, at(10, 0, 6), () => 'new-' + ++n)
    expect(into.objects[0].pos).toEqual(at(10, 0, 6))
    expect(into.objects[1]).toMatchObject({ supportTrussId: ids[0], housePointId: undefined })
    expect(into.preview?.signals?.[0]).toMatchObject({ from: ids[0], to: ids[1] })
  })

  it('detects both-sided edits and applies only the chosen merge records', () => {
    const base = newProject(), a = box('Table', 0), b = box('Chair', 1)
    base.objects.push(a, b)
    const local = structuredClone(base), incoming = structuredClone(base)
    local.objects[0].pos.x = 1
    incoming.objects[0].pos.x = 3; incoming.objects[1].name = 'Armchair'
    const changes = compareProjects(local, incoming, base)
    expect(changes.map((row) => row.conflict)).toEqual([true, false])
    const merged = mergedProject(local, incoming, changes.filter((row) => !row.conflict))
    expect(merged.objects.map((o) => o.name)).toEqual(['Table', 'Armchair'])
    expect(merged.objects[0].pos.x).toBe(1)
    expect(local.objects[1].name).toBe('Chair')
  })

  it('references off-page equipment and prints each arranged signal page with its own title', () => {
    const p = newProject()
    const a = box('Desk', 0), b = box('Rack', 1)
    p.objects.push(a, b)
    p.preview = { signals: [{ id: 'link', from: a.id, to: b.id, kind: 'Audio', input: 'A', output: 'B', backup: false }], schematics: [
      { id: 's1', title: 'FOH sheet', kind: '', nodes: [{ id: 'a', objectId: a.id, x: 250, y: 80 }] },
      { id: 's2', title: 'Stage rack sheet', kind: '', nodes: [{ id: 'b', objectId: b.id, x: 350, y: 80 }] }
    ] }
    expect(schematicLinks(p, p.preview.schematics![0])[0].other).toBe('Stage rack sheet')
    const pdf = buildPdfHtml(p, analyse(p), ['signal-schematic'], {}, [])
    expect(pdf).toContain('1 of 2')
    expect(pdf).toContain('2 of 2')
    expect(pdf).toContain('Stage rack sheet')
  })
})
