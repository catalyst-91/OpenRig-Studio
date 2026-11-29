import { Euler, Vector3 } from 'three'
import type { BoxObj, HoistObj, Project } from '../lib/types'
import type { Analysis } from './analysis'
import { HOIST_TYPES, findHoist, findTruss } from '../library/builtin'
import { ROOF_ATTACH, TRUSS_ATTACH, rigStack } from '../library/hardware'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { isBeam, trussAxis } from './joints'
import { projectionPlan, projectionSurface } from './projection'

export function motorUpgrade(project: Project, result: Analysis, hoist: HoistObj) {
  const load = result.hoists[hoist.id]
  const old = findHoist(hoist.typeId)
  if (!load || load.util <= 1 || hoist.locked || !hoist.rig || hoist.suspension !== 'direct') return
  const { rig } = hoist
  const anchor = housePoints(project).find(({ point }) => point.id === hoist.housePointId)
  if (!anchor || !reviewedHousePoint(anchor.point) || project.objects.filter((o) => o.kind === 'hoist' && o.housePointId === hoist.housePointId).length !== 1) return
  if (Math.hypot(anchor.world.x - hoist.pos.x, anchor.world.y - hoist.pos.y) > .0051 || Math.abs(anchor.world.z - rig.steelZ) > .01) return
  const roof = ROOF_ATTACH.find((item) => item.id === rig.roofItem && item.id !== 'custom')
  const bottom = TRUSS_ATTACH.find((item) => item.id === rig.trussItem && item.id !== 'custom')
  if (!roof || !bottom || load.designKg > bottom.wllKg) return
  return HOIST_TYPES.filter((type) => type.capacityKg >= load.designKg && type.capacityKg > old.capacityKg &&
    type.standard === old.standard && !!type.manual === !!old.manual && !['deadhang', 'tower-gs'].includes(type.id))
    .sort((a, b) => a.capacityKg - b.capacityKg).find((type) => {
      const stack = rigStack({ ...hoist, typeId: type.id })
      if (!stack || stack.warnings.length) return false
      const roofDemand = load.designKg + type.bodyKg + rig.lift * type.chainKgPerM + stack.hardwareKg
      return roofDemand <= anchor.point.maxKg! && roofDemand <= roof.wllKg
    })
}

export function projectorPositions(screen: BoxObj) {
  const config = screen.projection
  if (!config) return []
  const surface = projectionSurface(screen.size, config)
  const plan = projectionPlan(surface.width, surface.height, config)
  const rotation = new Euler(screen.rot.x * Math.PI / 180, screen.rot.y * Math.PI / 180, screen.rot.z * Math.PI / 180)
  return plan?.tiles.map(({ x, z }, index) => {
    const world = new Vector3(x + surface.offsetX, surface.lens + Math.sign(surface.lens - surface.face) * .2, z + surface.offsetV)
    if (surface.overhead) world.applyAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
    world.applyEuler(rotation)
    return { index, pos: { x: screen.pos.x + world.x, y: screen.pos.y + world.y, z: screen.pos.z + world.z } }
  }) ?? []
}

export function floatingProjectors(project: Project, screen: BoxObj, attached?: Analysis['attached']) {
  return projectorPositions(screen).filter(({ index, pos }) => {
    if (pos.z <= .35) return false
    if (project.objects.some((o) => o.kind === 'box' && o.role === 'deck' &&
      Math.abs(o.pos.x - pos.x) <= o.size.x / 2 && Math.abs(o.pos.y - pos.y) <= o.size.y / 2 &&
      Math.abs(pos.z - o.pos.z - o.size.z / 2 - .11) < .15)) return false
    const material = project.objects.find((o) => o.kind === 'box' && o.projectorSource?.id === screen.id && o.projectorSource.index === index)
    if (material) {
      if (Math.hypot(material.pos.x - pos.x, material.pos.y - pos.y, material.pos.z - pos.z) > .05) return true
      return attached ? !attached[material.id] : false
    }
    return !project.objects.some((o) => {
      if (o.kind !== 'truss' || !isBeam(o)) return false
      const axis = trussAxis(o)
      const x = pos.x - o.pos.x, y = pos.y - o.pos.y
      const station = (x * axis.x + y * axis.y) / (axis.x ** 2 + axis.y ** 2)
      const off = Math.hypot(x - station * axis.x, y - station * axis.y)
      const drop = o.pos.z + station * axis.z - pos.z - findTruss(o.typeId).depth / 2
      return station >= 0 && station <= o.length && off < .35 && drop >= 0 && drop <= .8
    })
  })
}
