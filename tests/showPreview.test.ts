import { describe, expect, it } from 'vitest'
import { motionClashes, readMeasurements, shotObstructions, signalChecks, traceSignal } from '../src/renderer/src/engine/showPreview'
import { clientPreview } from '../src/renderer/src/export/clientPreview'
import { signalReport } from '../src/renderer/src/export/signalReport'
import { makeBox, newProject } from '../src/renderer/src/lib/store'

describe('show previews', () => {
  it('traces active and redundant links independently and warns on reused inputs', () => {
    const project = newProject()
    const [src, dst, aux] = ['Source', 'Display', 'Router'].map((name) => makeBox(name, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }))
    project.objects.push(src, dst, aux)
    project.preview = { signals: [
      { id: 'a', kind: 'Video', from: src.id, output: 'SDI 1', to: aux.id, input: 'IN 1', backup: false },
      { id: 'b', kind: 'Video', from: aux.id, output: 'SDI 1', to: dst.id, input: 'IN 1', backup: false },
      { id: 'c', kind: 'Video', from: src.id, output: 'SDI 2', to: dst.id, input: 'IN 1', backup: true }
    ] }
    expect(traceSignal(project, src.id, false).map((link) => link.id)).toEqual(['a', 'b'])
    expect(traceSignal(project, src.id, true).map((link) => link.id)).toEqual(['c'])
    expect(signalChecks(project)).toHaveLength(1)
    expect(signalReport(project)).toContain('Backup')
  })

  it('finds potential obstructions between a camera and target and along a scenic move', () => {
    const project = newProject()
    const screen = makeBox('Scene', { x: 0, y: 0, z: 1 }, { x: 2, y: .2, z: 2 }, 'set')
    const moving = makeBox('Panel', { x: -3, y: 0, z: 1 }, { x: 1, y: .2, z: 2 }, 'set')
    project.objects.push(screen, moving)
    const shot = { id: 's', name: 'Shot', eye: { x: 0, y: -5, z: 1 }, target: { x: 0, y: 5, z: 1 }, focalMm: 35, sensorMm: 36, seconds: 2 }
    expect(shotObstructions(project, shot).map((o) => o.name)).toContain('Scene')
    expect(motionClashes(project, { id: 'm', name: 'Move', objectId: moving.id, start: moving.pos, end: { x: 3, y: 0, z: 1 }, seconds: 2 })).toEqual(['Scene'])
    expect(moving.pos.x).toBe(-3)
  })

  it('reads measurements and keeps the offline viewer script independent of show names', () => {
    expect(readMeasurements('Name,X,Y,Z,Hz,SPL,Delay\nFOH,0,-12,1.6,1000,94,3.2')[0]).toMatchObject({
      pos: { x: 0, y: -12, z: 1.6 }, hz: 1000, spl: 94, delayMs: 3.2
    })
    const project = newProject()
    project.name = '</script><script>bad()</script>'
    const html = clientPreview(project)
    expect(html).not.toContain('<script>bad()')
    const script = html.match(/<script>\n([\s\S]*?)<\/script>/)![1]
    expect(() => new Function(script)).not.toThrow()
  })
})
