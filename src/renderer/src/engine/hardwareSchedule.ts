import type { Project } from '../lib/types'
import { findTruss } from '../library/builtin'
import { cataloguePart } from '../library/structuralDb'
import { ROOF_ATTACH, TRUSS_ATTACH } from '../library/hardware'
import { snapshotId } from '../library/specRegistry'
import type { Analysis } from './analysis'
import { checkShackles, inspectCoupler } from './rigHardwareSelection'
import { chordDescription } from './trussChords'

export interface ScheduledShackle {
  id: string
  location: string
  part: string
  hoistId?: string
  demandKg: number
  angle: number
  holeMm: number
  plateMm: number
}

export interface HardwareReview {
  part: string
  reference: string
  checkedAgainst?: string
}

export interface HardwareSchedule {
  shackles?: ScheduledShackle[]
  reviews?: Record<string, HardwareReview>
}

export interface HardwareRow {
  key: string
  kind: string
  location: string
  description: string
  part: string
  reference: string
  notes: string
  signature: string
  status: string
  canVerify: boolean
  manualShackle?: string
}

const partName = (id?: string) => { const part = cataloguePart(id); return part ? part.maker + ' ' + part.sku : '' }
const round = (value: number) => Math.round(value * 10) / 10

export function hardwareSchedule(project: Project, analysis: Analysis): HardwareRow[] {
  const rows: HardwareRow[] = []
  const add = (row: Omit<HardwareRow, 'signature' | 'status' | 'canVerify'>, configuration: unknown, problem = '') => {
    const review = project.riggingHardware?.reviews?.[row.key]
    const part = review?.part ?? row.part
    const reference = review?.reference ?? row.reference
    const signature = snapshotId(row.key, [part, reference, configuration])
    const canVerify = !!(part.trim() && reference.trim() && !problem)
    const status = problem || (!part.trim() ? 'Part number needed' : !reference.trim() ? 'Document reference needed' :
      review?.checkedAgainst === signature ? 'Review recorded' : review?.checkedAgainst ? 'Changed · review again' : 'Review required')
    rows.push({ ...row, part, reference, signature, status, canVerify })
  }

  for (const object of project.objects) {
    if (object.kind === 'truss' && object.basePlate) {
      const plate = object.basePlate
      add({ key: object.id + ':baseplate', kind: 'Base plate', location: object.name, description: 'Upright base plate',
        part: partName(plate.partId), reference: '', notes: [plate.width, plate.depth, plate.thickness].map((n) => Math.round(n * 1000)).join(' × ') +
          ' mm · ' + round(plate.weightKg) + ' kg' }, [object.typeId, plate])
    }
    if (object.kind === 'box' && object.shape === 'beam-clamp') {
      add({ key: object.id + ':beam-clamp', kind: 'Clamp', location: object.name, description: 'I-beam clamp',
        part: '', reference: '', notes: 'Layout hardware · confirm the beam, flange fit and load path.' }, [object.size, object.pos])
    }
    if (object.kind === 'truss' && object.piece === 'cube') {
      const type = findTruss(object.typeId)
      const description = object.triCorner ? 'Triangular corner' : 'Corner cube'
      add({ key: object.id + ':corner', kind: 'Corner', location: object.name,
        description: description + ' · ' + type.maker + ' ' + Math.round(type.depth * 1000) + ' mm',
        part: partName(object.partId), reference: '', notes: object.triCorner ? 'Layout-only geometry · confirm the load path separately.' : 'Confirm the matching truss series and connection.' },
      [object.typeId, object.length, object.triCorner, object.directMount])
    }
    if (object.kind === 'fixture' && (object.clampType || object.trussMount?.fixing === 'clamp' ||
      (object.clampKg > 0 && (object.trussMount || (analysis.attached[object.id] && !object.directMount))))) {
      const fixing = object.trussMount?.fixing
      if (fixing === 'zip-ties' || fixing === 'magnet') continue
      const mounting = chordDescription(project, object)
      add({ key: object.id + ':clamp', kind: 'Clamp', location: 'Fixture ' + object.fid + ' · ' + object.name,
        description: object.clampType === 'hook' ? 'Hook clamp' : object.clampType === 'trigger' ? 'Trigger clamp' :
          object.clampType === 'half-coupler' ? 'Half coupler' : 'Fixture clamp allowance',
        part: '', reference: '', notes: [mounting === '—' ? '' : mounting, round(object.clampKg) + ' kg allowance'].filter(Boolean).join(' · ') },
      [object.clampType, object.trussMount, object.typeId, object.clampKg, analysis.attached[object.id]])
    }
    if (object.kind === 'hoist' && object.suspension === 'bridle2') object.legs.forEach((leg, i) => {
      const kg = analysis.hoists[object.id]?.bridle?.legs[i]?.tensionKg
      add({ key: object.id + ':leg' + i, kind: 'Bridle leg', location: object.name + ' · ' + (leg.anchorName?.trim() || 'leg ' + (i + 1)), description: 'Bridle leg', part: partName(leg.partId), reference: '',
        notes: round(leg.wllKg) + ' kg WLL' + (kg != null ? ' · ' + round(kg) + ' kg modelled tension' : '') }, [leg, kg == null ? null : round(kg)], kg != null && kg > leg.wllKg ? 'Above the leg rating' : '')
    })
    if (object.kind === 'hoist' && object.rig && object.suspension !== 'ground') {
      const rig = object.rig
      const load = analysis.hoists[object.id]
      const ends = [
        { side: 'Roof', itemId: rig.roofItem, drop: rig.roofDrop, catalogue: ROOF_ATTACH, demand: load && load.designKg + load.buildingKg - load.loadKg },
        { side: 'Truss', itemId: rig.trussItem, drop: rig.trussDrop, catalogue: TRUSS_ATTACH, demand: load?.designKg },
      ]
      for (const { side, itemId, drop, catalogue, demand } of ends) {
        if (itemId === 'none') continue
        const item = catalogue.find((entry) => entry.id === itemId)
        const listedRating = item && item.id !== 'custom' ? item.wllKg : undefined
        const problem = listedRating && demand != null && demand > listedRating ? 'Above catalogue allowance' : ''
        add({ key: object.id + ':' + side, kind: 'Attachment', location: object.name + ' · ' + side,
          description: item?.name ?? 'Unlisted attachment', part: '', reference: '',
          notes: Math.round(drop * 1000) + ' mm drop' + (demand != null ? ' · ' + round(demand) + ' kg modelled demand' : '') },
        [itemId, drop, demand == null ? null : round(demand), rig.mode, object.housePointId, object.legs], problem)
      }
    }
  }

  for (const joint of project.trussCouplers ?? []) {
    const check = inspectCoupler(project, joint)
    const stations = [joint.a, joint.b].flatMap((mount) => mount ? [mount.chord + ' @ ' + Math.round(mount.station * 1000) + ' mm'] : [])
    add({ key: joint.id + ':coupler', kind: 'Coupler',
      location: [check.first?.name ?? 'Missing truss', check.second?.name].filter(Boolean).join(' / '),
      description: check.model.name, part: joint.kind === 'eye' ? '' : check.model.model,
      reference: joint.reference ?? '', notes: [stations.join(' / '), check.issues.join(' ')].filter(Boolean).join(' · ') },
    [joint.kind, joint.a, joint.b, joint.centresMm, check.angle == null ? null : round(check.angle), check.distance == null ? null : round(check.distance)],
    check.issues.length ? 'Geometry needs review' : '')
  }

  for (const shackle of project.riggingHardware?.shackles ?? []) {
    const hoist = shackle.hoistId && project.objects.find((object) => object.id === shackle.hoistId && object.kind === 'hoist')
    const load = hoist && analysis.hoists[hoist.id]
    const roof = hoist && hoist.kind === 'hoist' && hoist.suspension === 'direct' && !hoist.legs.length
    const demand = load && roof ? load.designKg + load.buildingKg - load.loadKg : shackle.demandKg
    const part = project.riggingHardware?.reviews?.[shackle.id + ':shackle']?.part ?? shackle.part
    const candidate = checkShackles(demand, shackle.angle, true, shackle.holeMm, shackle.plateMm)?.candidates.find((item) => item.id === part)
    const problem = shackle.hoistId && (!load || !roof) ? 'Check linked hoist load' : candidate ? '' : 'Recheck shackle selection'
    add({ key: shackle.id + ':shackle', kind: 'Shackle', location: hoist ? hoist.name + ' · roof side' : shackle.location,
      description: 'Crosby G-2130 bolt-type bow shackle', part: shackle.part, reference: '',
      notes: round(demand) + ' kg at ' + shackle.angle + '°' + (candidate ? ' · ' + round(candidate.adjustedKg) + ' kg adjusted WLL' : ''),
      manualShackle: shackle.id }, [shackle, round(demand)], problem)
  }

  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.location.localeCompare(b.location, undefined, { numeric: true }))
}
