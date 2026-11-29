import type { BoxObj, HoistObj, Project, TrussObj } from '../lib/types'
import { makeHoist, makeTruss } from '../lib/store'
import { findHoist, findTruss } from '../library/builtin'
import { defaultRig, rigStack } from '../library/hardware'
import { analyse } from './analysis'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { elecOf, ledBend, ledBuild } from './led'

export interface LedSupportOptions {
  trussId: string
  motorId: string
  maxSpan: number
  roofHeight: number
  useHouse: boolean
}

export function planLedSupport(project: Project, wall: BoxObj, options: LedSupportOptions) {
  if (ledBend(wall)) return { error: 'A curved wall needs a matching support layout. Place and verify the individual picks in Rigging.' }
  const led = ledBuild(wall, elecOf(project.power))
  if (!led || led.mount !== 'flown' || !led.hang.length) return { error: 'Select a flown wall with hanging hardware first.' }
  if (project.objects.some((o) => o.kind === 'truss' && o.ledWallId === wall.id)) return { error: 'This wall already has a dedicated truss.' }
  if (Math.abs(wall.rot.x) > 0.01 || Math.abs(wall.rot.y) > 0.01) return { error: 'The wall must be upright for a straight support truss.' }
  const trussType = findTruss(options.trussId)
  if (trussType.layoutOnly) return { error: 'Choose a truss profile with span calculations.' }

  const angle = wall.rot.z * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  const left = -led.widthM / 2 - 0.5
  const right = led.widthM / 2 + 0.5
  const z = wall.pos.z + wall.size.z / 2 + 0.15 + trussType.depth / 2
  const truss: TrussObj = {
    ...makeTruss(trussType.id, { x: wall.pos.x + left * c, y: wall.pos.y + left * s, z }, right - left, `${wall.name} truss`),
    rot: { x: 0, y: 0, z: wall.rot.z },
    ledWallId: wall.id
  }
  const motorZ = z + trussType.depth / 2
  const makeMotor = (offset: number, index: number, roof: number, anchor?: string, pointName?: string): HoistObj => {
    const motor = makeHoist(options.motorId, { x: wall.pos.x + offset * c, y: wall.pos.y + offset * s, z: motorZ }, `${wall.name} M${index + 1}`, roof)
    motor.dynamicFactor = project.settings.defaultDynamicFactor
    motor.rig = { ...defaultRig(motor), steelZ: roof }
    motor.hookHeight = rigStack(motor)?.hookZ ?? roof
    motor.supportTrussId = truss.id
    motor.housePointId = anchor
    motor.pointName = pointName ?? 'Unassigned roof point'
    return motor
  }

  let motors: HoistObj[]
  if (options.useHouse) {
    const used = new Set(project.objects.flatMap((o) => o.kind === 'hoist' && o.housePointId ? [o.housePointId] : []))
    const ordered = housePoints(project).filter(({ point }) => reviewedHousePoint(point) && !used.has(point.id))
      .map(({ point, world }) => {
        const x = world.x - wall.pos.x, y = world.y - wall.pos.y
        return { point, world, along: x * c + y * s, off: Math.abs(-x * s + y * c) }
      }).filter((p) => p.off <= 0.005 && p.along >= left && p.along <= right)
      .sort((a, b) => a.along - b.along)
    const distinct = ordered.filter((p, i) => i === 0 || p.along - ordered[i - 1].along >= 0.05)
    if (distinct.length < 2) return { error: 'Select and rate at least two unused house points directly above the proposed truss. Check drawing alignment.' }
    if (distinct.some((p, i) => i > 0 && p.along - distinct[i - 1].along > options.maxSpan)) {
      return { error: 'The selected house points leave a gap longer than the maximum motor spacing.' }
    }
    motors = distinct.map(({ point, along, world }, i) => makeMotor(along, i, world.z, point.id, point.label))
  } else {
    const motor = findHoist(options.motorId)
    const estimatedKg = led.totalKg + truss.length * (trussType.weightPerM + (truss.extraKg ?? 0))
    const count = Math.max(2, Math.ceil(led.widthM / Math.max(0.5, options.maxSpan)) + 1,
      Math.ceil(estimatedKg * project.settings.defaultDynamicFactor / Math.max(1, motor.capacityKg * 0.75)))
    if (count > 40) return { error: 'The proposed wall requires more than 40 motors. Review the wall or select different equipment.' }
    motors = Array.from({ length: count }, (_, i) => makeMotor(-led.widthM / 2 + led.widthM * i / (count - 1), i, options.roofHeight))
  }

  if (motors.some((motor) => (rigStack(motor)?.chainOut ?? 0) < 0.3)) {
    return { error: 'There is insufficient chain clearance above the truss at this trim. Review the roof height and wall trim.' }
  }
  const ids = new Set([wall.id, truss.id, ...motors.map((motor) => motor.id)])
  const preview = analyse({ ...project, objects: [...project.objects, truss, ...motors] })
  const warnings = preview.warnings.filter((warning) => warning.id && ids.has(warning.id))
  return { truss, motors, warnings }
}
