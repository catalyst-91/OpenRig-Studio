import { describe, expect, it } from 'vitest'
import { applyConsoleChanges, comparePatch } from '../src/renderer/src/engine/consoleCompare'
import { chordPosition } from '../src/renderer/src/engine/trussChords'
import { dependencies, dependencyImpact, departmentSignature, showModeDraft, sourceRows } from '../src/renderer/src/engine/showDay'
import { makeBox, makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'

const zero = { x: 0, y: 0, z: 0 }
const box = (name: string) => makeBox(name, zero, { x: 1, y: 1, z: 1 }, 'set')

describe('show-day operations', () => {
  it('marks common power on a primary and backup signal route', () => {
    const p = newProject()
    const a = box('Primary switch'), b = box('Backup switch'), c = box('Receiver')
    a.powerW = 200; b.powerW = 180
    p.objects.push(a, b, c)
    p.preview = { signals: [
      { id: '1', kind: 'Network', from: a.id, output: '1', to: c.id, input: 'A', backup: false },
      { id: '2', kind: 'Network', from: b.id, output: '1', to: c.id, input: 'B', backup: true }
    ] }
    const graph = dependencies(p)
    const distro = [...graph.nodes.keys()].find((id) => id.startsWith('distro:'))!
    const affected = dependencyImpact(graph, distro).find((item) => item.id === c.id)
    expect(affected?.shared).toContain(graph.nodes.get(distro))
    expect(affected).toMatchObject({ primary: true, backup: true })
  })

  it('keeps sign-off fingerprints scoped to the changed equipment', () => {
    const p = newProject()
    const f = makeFixture(p, 'generic:spot', zero)
    p.objects.push(f)
    const lx = departmentSignature(p, 'Lighting'), audio = departmentSignature(p, 'Audio')
    f.address = 51
    expect(departmentSignature(p, 'Lighting')).not.toBe(lx)
    expect(departmentSignature(p, 'Audio')).toBe(audio)
  })

  it('preserves chord mounts and protects against off-chord console positions', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { ...zero, z: 4 }, 6)
    const mount = { trussId: t.id, chord: 'bottom-far', station: 1 }
    const f = makeFixture(p, 'generic:spot', chordPosition(t, mount)!, { fid: 2, trussMount: mount, consoleUuid: '123456781234123412341234567890ab' })
    p.objects.push(t, f)
    expect(comparePatch(p, [{ fid: 22, uuid: f.consoleUuid }])[0].target?.id).toBe(f.id)
    const pos = chordPosition(t, { ...mount, station: 2 })!
    const draft = applyConsoleChanges(p, [{ id: f.id, change: { pos } }])
    expect(draft.objects[1].trussMount?.station).toBe(2)
    expect(f.trussMount?.station).toBe(1)
    expect(() => applyConsoleChanges(p, [{ id: f.id, change: { pos: { ...pos, y: pos.y + 1 } } }])).toThrow('off the mounted chord')
  })

  it('previews scenery moves while treating mounted displays as media-only', () => {
    const p = newProject()
    const set = box('Scenic flat')
    const screen = makeBox('Screen', zero, { x: 4, y: .1, z: 2 }, 'screen')
    screen.trussMount = { trussId: 't', chord: 'bottom-far', station: 1 }
    p.objects.push(set, screen)
    const pos = { x: 3, y: 1, z: 2 }
    const draft = showModeDraft(p, { id: 'show', name: 'Show', note: 'Check content', objects: {
      [set.id]: { pos, rot: zero },
      [screen.id]: { pos, rot: zero, media: { kind: 'image', brightness: 1, label: 'Doors' } }
    } })
    expect(draft.objects[0].pos).toEqual(pos)
    expect(draft.objects[1]).toMatchObject({ pos: zero, media: { label: 'Doors' } })
    expect(p.objects[0].pos).toEqual(zero)
  })

  it('keeps missing specs visible and reopens source review when values change', () => {
    const p = newProject()
    const light = makeFixture(p, 'generic:spot', zero)
    p.objects.push(light)
    const before = sourceRows(p)[0]
    p.showDay = { sources: { [light.id]: { source: 'Maker', document: 'Data sheet p. 2', revision: '2', values: '', checked: true, fingerprint: before.fingerprint } } }
    expect(sourceRows(p)[0].verified).toBe(true)
    light.powerW = 450
    expect(sourceRows(p)[0].flags).toContain('Installed values changed since review')
  })
})
