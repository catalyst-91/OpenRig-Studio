import { describe, expect, it } from 'vitest'
import { applyChanges, checkChanges, describeChange, PRELUDE } from '../src/renderer/src/engine/scripting'
import { makeBox, newProject } from '../src/renderer/src/lib/store'

describe('script changes', () => {
  it('keeps allowed fields, refuses the rest, and applies in one go', () => {
    const p = newProject()
    const a = makeBox('Riser', { x: 0, y: 0, z: 0.5 }, { x: 2, y: 2, z: 1 }, 'deck'), b = makeBox('Flat', { x: 3, y: 0, z: 1 }, { x: 1, y: 0.1, z: 2 }, 'set')
    p.objects.push(a, b)
    const { ok, rejected } = checkChanges(p, [
      { op: 'set', id: a.id, patch: { name: 'Riser 1', pos: { x: 1, y: 0, z: 0.5 }, kind: 'truss', id: 'x' } },
      { op: 'set', id: 'nope', patch: { name: 'x' } },
      { op: 'set', id: b.id, patch: { pos: { x: 'a' } } },
      { op: 'remove', id: b.id },
      { op: 'add', obj: { kind: 'box', name: 'Barrier', pos: { x: 0, y: -3, z: 0.6 }, size: { x: 4, y: 0.5, z: 1.2 } } },
      { op: 'add', obj: { kind: 'fixture', name: 'x' } },
      { op: 'format-disk' }
    ])
    expect(ok.map((c) => c.op)).toEqual(['set', 'remove', 'add'])
    expect((ok[0] as { patch: object }).patch).toEqual({ name: 'Riser 1', pos: { x: 1, y: 0, z: 0.5 } })
    expect(rejected.map((r) => r.why)).toEqual(["can't change kind, id", 'no object with that id', "can't change pos", 'scripts can add boxes with a name, position and size', 'unknown change'])
    expect(describeChange(p, ok[0])).toMatch(/^Riser: name "Riser" → "Riser 1"; pos 0.00, 0.00, 0.50 → 1.00, 0.00, 0.50$/)
    applyChanges(p, ok, (name, pos, size, role, color, layer) => makeBox(name, pos, size, role, color, layer))
    expect(p.objects.map((o) => o.name)).toEqual(['Riser 1', 'Barrier'])
    expect(p.layers.some((l) => l.name === 'Scripts')).toBe(true)
  })
  it('the sandbox prelude takes away the network and storage', () => {
    for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB', 'caches']) expect(PRELUDE).toContain(`'${k}'`)
    expect(PRELUDE.startsWith("'use strict';\n(() => {")).toBe(true)
  })
})
