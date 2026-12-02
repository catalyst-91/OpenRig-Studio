import { describe, expect, it } from 'vitest'
import { emptyShow, evaluateShow, parseTime, sceneryPose, timecode, dronePositions } from '../src/renderer/src/engine/showTimeline'
import { newProject, makeFixture, makeBox } from '../src/renderer/src/lib/store'

describe('show timeline', () => {
  it('formats and reads SMPTE timecode', () => {
    expect(timecode(3723.5, 25)).toBe('01:02:03:12')
    expect(timecode(10, 25, 3600)).toBe('01:00:10:00')
    expect(parseTime('01:00:10:00', 25, 3600)).toBeCloseTo(10)
    expect(parseTime('1:30', 25)).toBeCloseTo(90)
  })
  it('fades between cues', () => {
    const p = newProject()
    const f = makeFixture(p, 'x', { x: 0, y: 0, z: 5 })
    p.objects.push(f)
    const show = emptyShow()
    show.cues.push({ id: 'a', name: 'A', t: 0, fade: 0, looks: { [f.id]: { intensity: 0, color: '#000000', pan: 0, tilt: 0 } } })
    show.cues.push({ id: 'b', name: 'B', t: 10, fade: 4, looks: { [f.id]: { intensity: 1, color: '#ff0000', pan: 90, tilt: 40 } } })
    expect(evaluateShow(p, show, 5).looks.get(f.id)!.intensity).toBe(0)
    const mid = evaluateShow(p, show, 12).looks.get(f.id)!
    expect(mid.intensity).toBeCloseTo(0.5); expect(mid.pan).toBeCloseTo(45); expect(mid.color).toBe('#800000')
    expect(evaluateShow(p, show, 20).looks.get(f.id)!.tilt).toBe(40)
  })
  it('moves scenery between keys', () => {
    const b = makeBox('Wagon', { x: 0, y: 0, z: 0.5 }, { x: 2, y: 1, z: 1 }, 'set')
    const tr = { id: 't', objectId: b.id, keys: [{ id: 'k1', t: 0, pos: { x: 0, y: 0, z: 0.5 }, rot: { x: 0, y: 0, z: 0 }, ease: 'linear' as const }, { id: 'k2', t: 10, pos: { x: 10, y: 0, z: 0.5 }, rot: { x: 0, y: 0, z: 90 }, ease: 'linear' as const }] }
    expect(sceneryPose(tr, 5)!.pos.x).toBeCloseTo(5)
    expect(sceneryPose(tr, 5)!.rot.z).toBeCloseTo(45)
    expect(sceneryPose(tr, 20)!.pos.x).toBe(10)
  })
  it('flies drones into formation', () => {
    const d = { count: 50, origin: { x: 0, y: 0, z: 0 }, transit: 5, formations: [{ id: 'f', t: 10, shape: 'circle' as const, colour: '#fff', size: 20, height: 50 }] }
    expect(dronePositions(d, 1)).toBeUndefined()
    const at = dronePositions(d, 10)!
    expect(at.pos).toHaveLength(50)
    expect(Math.hypot(at.pos[0].x, at.pos[0].y)).toBeCloseTo(10, 0)
    expect(at.pos[0].z).toBeCloseTo(50, 0)
  })
})
