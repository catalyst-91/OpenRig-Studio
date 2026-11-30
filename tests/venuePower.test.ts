import { describe, expect, it, vi } from 'vitest'
import { makeBox, newProject } from '../src/renderer/src/lib/store'
import { planLedSupport } from '../src/renderer/src/engine/ledSupport'
import { housePointWorld, reviewedHousePoint } from '../src/renderer/src/engine/houseRigging'
import { analyse } from '../src/renderer/src/engine/analysis'
import { circuitNames, planPower } from '../src/renderer/src/engine/power'
import { ledBuild } from '../src/renderer/src/engine/led'
import { hoistReport, powerPlanReport } from '../src/renderer/src/export/reports'
import type { Underlay } from '../src/renderer/src/lib/types'

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }))

const newWall = () => {
  const wall = makeBox('Screen', { x: 0, y: 3, z: 4 }, { x: 4, y: 0.15, z: 2 }, 'screen')
  wall.led = { panelId: 'generic-500', mount: 'flown' }
  return wall
}
const options = { trussId: 'prolyte-h30v', motorId: 'h500-d8p', maxSpan: 3, roofHeight: 9, useHouse: false }

describe('venue points and flown LED support', () => {
  it('detects labelled DXF layers and preserves drawing coordinates when importing', async () => {
    const { parseDxf, dxfUnderlay } = await import('../src/renderer/src/library/underlay')
    const dxf = ['0','SECTION','2','ENTITIES','0','POINT','8','ROOF_RIG_POINTS','10','1000','20','2000','30','0',
      '0','TEXT','8','ROOF_RIG_POINTS','10','1100','20','2100','30','0','40','100','1','RP-12','0','ENDSEC','0','EOF'].join('\n')
    const parsed = parseDxf(dxf)
    const layer = 'ROOF_RIG_POINTS'
    const drawing = dxfUnderlay(parsed, 'Venue', [layer], 0.001, false)
    expect(drawing.rigPoints).toHaveLength(1)
    expect(drawing.rigPoints?.[0]).toMatchObject({ label: 'RP-12', x: 1, y: 2, source: 'symbol' })
    expect(reviewedHousePoint(drawing.rigPoints![0])).toBe(false)
  })

  it('creates a rotated dedicated truss and motors linked to the wall load path', () => {
    const project = newProject()
    const wall = newWall()
    wall.rot.z = 90
    project.objects = [wall]
    const plan = planLedSupport(project, wall, options)
    expect(plan.truss?.ledWallId).toBe(wall.id)
    expect(plan.truss?.rot.z).toBe(90)
    expect(plan.motors).toHaveLength(3)
    expect(plan.motors?.every((motor) => motor.supportTrussId === plan.truss!.id)).toBe(true)
    project.objects.push(plan.truss!, ...plan.motors!)
    const result = analyse(project)
    expect(result.attached[wall.id]).toBe(plan.truss!.id)
    expect(result.trusses[plan.truss!.id].loads.length).toBeGreaterThan(0)
    expect(planLedSupport(project, wall, options).error).toContain('already')
  })

  it('requires a selected load rating and flags overloads at a linked roof point', () => {
    const project = newProject()
    const wall = newWall()
    project.objects = [wall]
    const drawing: Underlay = { id: 'roof', name: 'House', kind: 'dxf', offset: { x: 0, y: 3 }, rotation: 0, z: 0, opacity: 1,
      visible: true, color: '#fff', rigPoints: [-2, 0, 2].map((x, i) => ({ id: `roof-${i}`, label: `RP-${i}`, x, y: 0, source: 'symbol', selected: true, heightM: 9 })) }
    project.underlays = [drawing]
    expect(housePointWorld(drawing, drawing.rigPoints![0])).toEqual({ x: -2, y: 3, z: 9 })
    expect(planLedSupport(project, wall, { ...options, useHouse: true }).error).toContain('at least two')
    for (const point of drawing.rigPoints!) point.maxKg = 20
    const result = planLedSupport(project, wall, { ...options, useHouse: true })
    expect(result.motors?.map((motor) => motor.housePointId)).toEqual(['roof-0', 'roof-1', 'roof-2'])
    expect(result.warnings?.some((warning) => warning.text.includes('20 kg limit'))).toBe(true)
    project.objects.push(result.truss!, ...result.motors!)
    expect(hoistReport(project, analyse(project))).toContain('House max kg')
  })
})

describe('additional power equipment and LED controllers', () => {
  it('packs each amplifier independently and applies manufacturer mains current', () => {
    const project = newProject()
    project.power = { circuitA: 20, extraLoads: [{ id: 'db', name: 'Amp rack', group: 'Audio', amplifierId: 'db-d40', quantity: 2 },
      { id: 'console', name: 'FOH desk', group: 'FOH', watts: 500, quantity: 1 }] }
    const power = planPower(project)
    expect(project.objects).toHaveLength(0)
    expect(power.loads.filter((load) => load.id === 'db').map((load) => load.amps)).toEqual([13, 13])
    expect(power.distros.flatMap((d) => d.circuits).filter((c) => c.loads.some((l) => l.id === 'db'))).toHaveLength(2)
    expect(powerPlanReport(project)).toContain('FOH desk')
  })

  it('uses all twelve phase-grouped outlets before opening another distro when the loads fit', () => {
    const project = newProject()
    project.power = { distroA: 32, distroWays: 12, circuitA: 10,
      extraLoads: [{ id: 'rack', name: 'Rack', group: 'Audio', amps: 6, quantity: 13 }] }
    const { distros, unassigned } = planPower(project)
    expect(distros.map((d) => d.circuits.length)).toEqual([12, 1])
    expect(distros[0].outlets.map(({ outlet, phase }) => [outlet, phase])).toEqual(
      Array.from({ length: 12 }, (_, i) => [i + 1, 'L' + (Math.floor(i / 4) + 1)]))
    expect(distros[0].phaseA).toEqual({ L1: 24, L2: 24, L3: 24 })
    expect(distros[1].outlets.filter((row) => !row.loads.length)).toHaveLength(11)
    expect(unassigned).toEqual([])
  })

  it('keeps spare outlet numbers in the plan and preserves them in circuit labels', () => {
    const project = newProject()
    project.power = { distroA: 32, distroWays: 12, circuitA: 10,
      extraLoads: ['A', 'B', 'C'].map((id) => ({ id, name: id, group: id, amps: 6, quantity: 1 })) }
    const plan = planPower(project)
    expect(plan.distros[0].circuits.map((c) => c.outlet)).toEqual([1, 5, 9])
    expect(circuitNames(plan)).toEqual({ A: 'Distro/1', B: 'Distro/5', C: 'Distro/9' })
    expect(powerPlanReport(project)).toContain('<td>12</td><td>L3</td>')
    expect(powerPlanReport(project)).toContain('Spare')
  })

  it('opens another distro if the phase current limit is reached with outlets still free', () => {
    const project = newProject()
    project.power = { distroA: 32, distroWays: 12,
      extraLoads: [{ id: 'rack', name: 'Rack', group: 'Audio', amps: 9, quantity: 7 }] }
    const plan = planPower(project)
    expect(plan.distros.map((d) => d.circuits.length)).toEqual([6, 1])
    expect(plan.distros[0].phaseA).toEqual({ L1: 18, L2: 18, L3: 18 })
  })

  it('switches from the 32 A supply to a Powerlock overflow without exceeding outlet limits', () => {
    const project = newProject()
    project.power = { distroA: 32, distroWays: 2, circuitA: 16, overflowDistro: { profileId: 'lock400', after: 1 },
      extraLoads: [{ id: 'load', name: 'Video rack', group: 'Video', amps: 12, quantity: 4 },
        { id: 'heavy', name: 'Over limit', group: 'Video', amps: 18, quantity: 1 }] }
    const plan = planPower(project)
    expect(plan.distros.map((d) => d.supplyA)).toEqual([32, 400])
    expect(plan.unassigned.map((load) => load.id)).toEqual(['heavy'])
  })

  it('checks controller bit depth and total MCTRL600 load across outputs', () => {
    const wall = makeBox('Controller check', { x: 0, y: 0, z: 2 }, { x: 6.5, y: 0.1, z: 2 }, 'screen')
    wall.led = { panelId: 'roe-rb12', processorId: 'novastar-ku20', bitDepth: 10 }
    expect(ledBuild(wall)?.warnings.some((message) => message.includes('does not support 10-bit'))).toBe(true)
    expect(ledBuild(wall)?.proc.ports).toBe(6)
    wall.size = { x: 2, y: 0.1, z: 2 }
    wall.led = { panelId: 'roe-rb12', processorId: 'novastar-mctrl600' }
    const result = ledBuild(wall)!
    expect(result.proc.ports).toBe(4)
    expect(result.warnings.some((message) => message.includes('total capacity'))).toBe(true)
  })
})
