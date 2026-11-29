import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { chordLength, chordPosition, defaultChord, mountStation, syncChordMounts, trussChords } from '../src/renderer/src/engine/trussChords'
import { instrumentSchedule } from '../src/renderer/src/export/reports'
import { makeFixture, makeTruss, newProject } from '../src/renderer/src/lib/store'

describe('individual chord mounting', () => {
  it('offers the fifth centre chord as a separate selectable mount', () => {
    const t = makeTruss('global-f45-five', { x: 0, y: 0, z: 5 }, 3)
    const chords = trussChords(t)
    expect(chords).toHaveLength(5)
    expect(defaultChord(t)?.id).toBe('bottom-centre')
    const positions = chords.map((chord) => chordPosition(t, { trussId: t.id, chord: chord.id, station: 1 }))
    expect(new Set(positions.map((pos) => JSON.stringify(pos))).size).toBe(5)
    expect(positions.at(-1)).toEqual({ x: 1, y: 0, z: 4.8 })
  })

  it('follows a translated and rotated truss in the drawing and schedule', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { x: 10, y: 2, z: 6 }, 4, 'LX1')
    const f = makeFixture(p, Object.keys(p.fixtureTypes)[0], t.pos)
    f.trussMount = { trussId: t.id, chord: 'top-far', station: 2 }
    p.objects.push(t, f)
    t.rot.z = 90
    syncChordMounts(p)
    expect(f.pos).toEqual({ x: 9.88, y: 4, z: 6.095 })
    const result = analyse(p, [])
    expect(result.attached[f.id]).toBe(t.id)
    expect(result.trusses[t.id].loads.find((load) => load.id === f.id)?.s).toBe(2)
    expect(instrumentSchedule(p)).toContain('LX1 · Top +Y · 2000 mm')
  })

  it('models ring stations without silently counting layout-only loads', () => {
    const p = newProject()
    const t = makeTruss('global-f34', { x: 0, y: 0, z: 6 }, 4, 'Ring')
    t.piece = 'ring'; t.ringDiameter = 4
    const f = makeFixture(p, Object.keys(p.fixtureTypes)[0], t.pos)
    f.trussMount = { trussId: t.id, chord: 'bottom-far', station: chordLength(t) / 4 }
    p.objects.push(t, f)
    syncChordMounts(p)
    expect(f.pos).toEqual({ x: 0, y: 2.12, z: 5.855 })
    expect(mountStation(t, f.pos)).toBeCloseTo(chordLength(t) / 4)
    const result = analyse(p, [])
    expect(result.attached[f.id]).toBe(t.id)
    expect(result.warnings.some((w) => w.id === f.id && w.text.includes('excluded'))).toBe(true)
  })
})
