import { describe, expect, it } from 'vitest'
import { analyse } from '../src/renderer/src/engine/analysis'
import { connectionSnapshot, loadPaths, reviewChanges } from '../src/renderer/src/engine/loadPaths'
import { buildPdfHtml } from '../src/renderer/src/export/pdf'
import { makeFixture, makeHoist, makeTruss, newProject } from '../src/renderer/src/lib/store'

function venueRig() {
  const project = newProject()
  const truss = makeTruss('prolyte-h30v', { x: 0, y: 0, z: 7 }, 6, 'LX 1')
  const one = makeHoist('h500-d8p', { x: .5, y: 0, z: 7.15 }, 'Motor A', 10)
  const two = makeHoist('h500-d8p', { x: 5.5, y: 0, z: 7.15 }, 'Motor B', 10)
  one.housePointId = 'roof-a'
  project.underlays.push({
    id: 'roof', name: 'Roof plan', kind: 'dxf', visible: true, color: '#fff',
    offset: { x: 0, y: 0 }, rotation: 0, z: 0, opacity: 1,
    rigPoints: [{ id: 'roof-a', label: 'Venue A', x: .5, y: 0, heightM: 10, maxKg: 500, source: 'symbol', selected: true }]
  })
  const lamp = makeFixture(project, 'generic:spot', { x: 2, y: 0, z: 6.85 })
  lamp.trussMount = { trussId: truss.id, chord: 'bottom-near', station: 2 }
  project.objects.push(truss, one, two, lamp)
  return { project, lamp, truss, one }
}

describe('load path review', () => {
  it('follows both reactions from a fixture to the venue point and unresolved roof attachment', () => {
    const { project, lamp } = venueRig()
    const routes = loadPaths(project, analyse(project), lamp.id)
    expect(routes.map((route) => route.slice(1).map((node) => node.title))).toEqual([
      ['LX 1', 'Motor A', 'Venue A'], ['LX 1', 'Motor B', 'Unassigned roof point']
    ])
    expect(routes[1].at(-1)?.issue).toMatch(/building attachment/)
  })
  it('flags movement and anchor changes on the reviewed connection and retains its PDF page', () => {
    const { project, lamp, truss } = venueRig()
    const analysis = analyse(project)
    const review = { name: lamp.name, reviewer: 'Crew <A>', date: '2026-12-05', notes: 'Check clamp',
      snapshot: connectionSnapshot(project, analysis, lamp.id) }
    project.connectionReviews = { [lamp.id]: review }
    expect(reviewChanges(project, analyse(project), lamp.id, review)).toEqual([])
    truss.pos.z += .03
    project.underlays[0].rigPoints![0].maxKg = 400
    const next = analyse(project)
    expect(next.warnings.find((w) => w.id === lamp.id && w.code === 'connection-review')?.text).toMatch(/Position, angle or span, Hardware or anchor/)
    const pdf = buildPdfHtml(project, next, ['connection-details'], {}, [])
    expect(pdf).toContain('Connection detail · ' + lamp.name)
    expect(pdf).toContain('Crew &lt;A&gt;')
    expect(pdf).toContain('Site check by')
    expect(pdf.match(/<section class="page/g)).toHaveLength(3)
  })
})
