import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { beamAxis, fixtureCandela, illuminance, parseIes, iesCandela, type LightSource } from '../src/renderer/src/engine/photometrics'
import { mirrorsOf, traceBeam } from '../src/renderer/src/engine/reflect'
import { newProject, makeBox, makeFixture } from '../src/renderer/src/lib/store'

// 1000 cd straight down falling to 500 cd at 10° and 0 by 40°, one horizontal plane, absolute (-1 lumens)
const v = Array.from({ length: 19 }, (_, i) => i * 5)
const cd = v.map((a) => Math.round(1000 * Math.exp(-Math.LN2 * (a / 10) ** 2)))
const IES = `IESNA:LM-63-2002\n[TEST] test\nTILT=NONE\n1 -1 1 ${v.length} 1 1 2 0.1 0.1 0.1\n1 1 50\n${v.join(' ')}\n0\n${cd.join(' ')}\n`

describe('photometrics', () => {
  it('parses an IES file and reads its beam', () => {
    const d = parseIes(IES)
    expect(d.v.length).toBe(19)
    expect(d.peak).toBe(1000)
    expect(d.beam).toBeGreaterThan(19); expect(d.beam).toBeLessThan(21)
    expect(d.lumens).toBeGreaterThan(130); expect(d.lumens).toBeLessThan(150) // analytic ≈ 138 lm
    expect(iesCandela(d, 10, 123)).toBeCloseTo(500, -1)
    expect(d.watts).toBe(50)
  })
  it('gives inverse-square lux under a fixture pointing down', () => {
    const ft = { id: 't', source: 'generic', manufacturer: '', name: 'T', cls: 'profile', weightKg: 1, dims: { w: 1, d: 1, h: 1 }, modes: [], ies: IES, beamAngle: 20 } as never
    const s: LightSource = { pos: new THREE.Vector3(0, 0, 5), axis: new THREE.Vector3(0, 0, -1), zoom: 20, dimmer: 1, ft, colour: '#fff' }
    expect(illuminance([s], { x: 0, y: 0, z: 0 })).toBeCloseTo(1000 / 25, 0)
    expect(illuminance([{ ...s, dimmer: 0.5 }], { x: 0, y: 0, z: 0 })).toBeCloseTo(20, 0)
    // zooming to half the angle quadruples the peak
    expect(fixtureCandela(ft, 10, 0)).toBeCloseTo(4000, -1)
  })
  it('points the beam axis down at tilt 0 and forward at tilt 90', () => {
    const p = newProject()
    const f = makeFixture(p, 'x', { x: 0, y: 0, z: 5 })
    expect(beamAxis(f, 0, 0).z).toBeCloseTo(-1)
    expect(beamAxis(f, 0, 90).y).toBeCloseTo(1)
  })
  it('bounces a beam between two mirrors', () => {
    const p = newProject()
    const a = makeBox('M1', { x: 0, y: 10, z: 2 }, { x: 2, y: 0.02, z: 2 }, 'set'); a.mirror = true
    const b = makeBox('M2', { x: 0, y: -10, z: 2 }, { x: 2, y: 0.02, z: 2 }, 'set'); b.mirror = true
    p.objects.push(a, b)
    const path = traceBeam(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 1, 0), mirrorsOf(p), 100, 8)
    // 100 m of travel: 10 m out, then 20 m legs → 5 bounces before the reach runs out
    expect(path.length).toBe(7)
    expect(path[1].y).toBeCloseTo(9.99, 2)
    expect(path[2].y).toBeCloseTo(-9.99, 2)
    const one = traceBeam(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 1, 0), mirrorsOf(p), 100, 1)
    expect(one.length).toBe(3)
  })
})
