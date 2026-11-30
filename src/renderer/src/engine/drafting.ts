import type { Project, SceneObj, Vec3 } from '../lib/types'
import { checkPatch } from './patchcheck'
import { fixtureConflicts } from './fixtureClearance'
import { chordLength, chordPosition, syncChordMounts } from './trussChords'

export type LayoutOperation = 'align' | 'distribute' | 'chord' | 'mirror' | 'grid'
export interface LayoutOptions { operation: LayoutOperation; axis: keyof Vec3; columns: number; rows: number; spacing: Vec3 }
export interface SeatingLayout {
  id: string; name: string; kind: 'theatre' | 'banquet' | 'cabaret'; width: number; depth: number
  aisle: number; rowPitch: number; columnPitch: number; seatsPerTable: number; pos: Vec3
}
export const MAX_SEATS = 2000

export function validateDraft(original: Project, draft: Project) {
  syncChordMounts(draft)
  const key = (pair: [SceneObj, SceneObj]) => pair.map((o) => o.id).sort().join('/')
  const oldClashes = new Set(fixtureConflicts(original).map(key))
  const clash = fixtureConflicts(draft).find((pair) => !oldClashes.has(key(pair)))
  if (clash) throw new Error(clash.map((o) => o.name).join(' and ') + ' would interfere during pan/tilt.')
  const oldErrors = new Set(checkPatch(original).issues.filter((item) => item.level === 'error').map((item) => item.text))
  const error = checkPatch(draft).issues.find((item) => item.level === 'error' && !oldErrors.has(item.text))
  if (error) throw new Error(error.text)
  return draft
}

export function draftLayout(project: Project, ids: string[], options: LayoutOptions, id: () => string) {
  const draft = structuredClone(project)
  const selected = draft.objects.filter((o) => ids.includes(o.id) && !o.locked)
  const { operation, axis } = options
  if (!selected.length) throw new Error('Select unlocked objects in the drawing first.')
  if (operation === 'chord') {
    const first = selected[0].trussMount
    const truss = draft.objects.find((o) => o.kind === 'truss' && o.id === first?.trussId)
    if (!first || truss?.kind !== 'truss' || selected.length < 2 || selected.some((o) =>
      o.trussMount?.trussId !== first.trussId || o.trussMount.chord !== first.chord)) throw new Error('Select at least two loads on the same truss chord.')
    const sorted = [...selected].sort((a, b) => a.trussMount!.station - b.trussMount!.station)
    const start = sorted[0].trussMount!.station, end = sorted.at(-1)!.trussMount!.station
    sorted.forEach((o, i) => { o.trussMount!.station = start + (end - start) * i / (sorted.length - 1) })
  } else if (operation === 'align' || operation === 'distribute') {
    if (selected.some((o) => o.trussMount)) throw new Error('Use Distribute along chord for mounted equipment.')
    const sorted = [...selected].sort((a, b) => a.pos[axis] - b.pos[axis])
    const min = sorted[0].pos[axis], max = sorted.at(-1)!.pos[axis]
    if (sorted.length < 2) throw new Error('Select at least two objects.')
    sorted.forEach((o, i) => {
      o.pos = { ...o.pos, [axis]: operation === 'align' ? (min + max) / 2 : min + (max - min) * i / (sorted.length - 1) }
    })
  } else {
    const copies = operation === 'mirror' ? 1 : options.columns * options.rows - 1
    if (!Number.isInteger(copies) || copies < 1 || copies * selected.length > 500) throw new Error('Create between 1 and 500 new objects at a time.')
    let fid = Math.max(0, ...draft.objects.flatMap((o) => o.kind === 'fixture' ? [o.fid] : []))
    for (let n = 0; n < copies; n++) {
      const mapping = new Map(selected.map((o) => [o.id, id()]))
      const position = n + 1
      const dx = (position % options.columns) * options.spacing.x
      const dy = Math.floor(position / options.columns) * options.spacing.y
      const dz = position * options.spacing.z
      for (const source of selected) {
        const copy = structuredClone(source)
        copy.id = mapping.get(source.id)!
        if (copy.kind === 'fixture' || copy.kind === 'focus') delete copy.consoleUuid
        copy.name += operation === 'mirror' ? ' mirror' : ' ' + (position + 1)
        copy.circuit = undefined
        if (operation === 'mirror') {
          copy.pos.x = -copy.pos.x
          if (copy.kind === 'truss' && copy.piece !== 'ring') copy.rot = { x: -copy.rot.x, y: copy.rot.y, z: 180 - copy.rot.z }
          else copy.rot = { x: copy.rot.x, y: -copy.rot.y, z: -copy.rot.z }
        } else copy.pos = { x: copy.pos.x + dx, y: copy.pos.y + dy, z: copy.pos.z + dz }
        if (copy.trussMount) {
          const sourceMount = copy.trussMount
          const newTruss = mapping.get(sourceMount.trussId)
          if (newTruss && operation === 'grid') copy.trussMount = { ...sourceMount, trussId: newTruss }
          else if (operation === 'grid' && options.rows === 1 && options.spacing.y === 0 && options.spacing.z === 0) {
            const truss = draft.objects.find((o) => o.kind === 'truss' && o.id === copy.trussMount!.trussId)
            if (truss?.kind !== 'truss') throw new Error('The source chord is missing.')
            const station = sourceMount.station + dx
            if (station < 0 || station > chordLength(truss)) throw new Error('A repeated object would extend past the chord.')
            copy.trussMount = { ...sourceMount, station }
            copy.pos = chordPosition(truss, copy.trussMount, copy) ?? copy.pos
          } else delete copy.trussMount
        }
        if (copy.kind === 'fixture') {
          copy.fid = ++fid; copy.address = 0
          copy.focusId = copy.focusId && (mapping.get(copy.focusId) ?? copy.focusId)
        } else if (copy.kind === 'hoist') {
          copy.housePointId = undefined
          copy.pointName = 'Unassigned roof point'
          copy.supportTrussId = copy.supportTrussId && mapping.get(copy.supportTrussId)
          copy.directLoadId = copy.directLoadId && mapping.get(copy.directLoadId)
          const deltaZ = copy.pos.z - source.pos.z
          if (copy.hookHeight != null) copy.hookHeight += deltaZ
          if (copy.apexZ != null) copy.apexZ += deltaZ
          if (copy.rig) copy.rig.steelZ += deltaZ
          for (const leg of copy.legs) leg.anchor = { x: operation === 'mirror' ? -leg.anchor.x : leg.anchor.x + dx, y: leg.anchor.y + dy * Number(operation === 'grid'), z: leg.anchor.z + deltaZ }
        } else if (copy.kind === 'speaker') copy.delayRefId = copy.delayRefId && mapping.get(copy.delayRefId)
        else if (copy.kind === 'truss') copy.ledWallId = copy.ledWallId && mapping.get(copy.ledWallId)
        else if (copy.kind === 'box') {
          if (copy.led) { copy.led.canvasLeader = undefined; copy.led.canvasPortRoutes = undefined }
          if (copy.projectorSource) {
            const original = mapping.get(copy.projectorSource.id)
            copy.projectorSource = original ? { ...copy.projectorSource, id: original } : undefined
          }
        }
        draft.objects.push(copy)
      }
    }
  }
  return validateDraft(project, draft)
}

export const EQUIPMENT_COLUMNS = ['name', 'layer', 'x', 'y', 'z', 'fid', 'position', 'universe', 'address', 'powerW'] as const
export type EquipmentColumn = typeof EQUIPMENT_COLUMNS[number]
export function equipmentValue(o: SceneObj, column: EquipmentColumn): string {
  if (column === 'x' || column === 'y' || column === 'z') return String(Math.round(o.pos[column] * 1000))
  if (column === 'name' || column === 'layer' || column === 'powerW') return String(o[column] ?? '')
  return o.kind === 'fixture' ? String(o[column] ?? '') : ''
}

export function editEquipment(project: Project, ids: string[], start: EquipmentColumn, text: string) {
  const draft = structuredClone(project)
  const byId = new Map(draft.objects.map((o) => [o.id, o]))
  const offset = EQUIPMENT_COLUMNS.indexOf(start)
  const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((row) => row.split('\t'))
  if (rows.length > ids.length || rows.some((r) => r.length + offset > EQUIPMENT_COLUMNS.length)) throw new Error('The pasted range extends past the available rows or columns.')
  rows.forEach((row, r) => {
    const o = byId.get(ids[r])
    if (!o || o.locked) throw new Error('One of the selected rows is locked or missing.')
    row.forEach((raw, c) => {
      const value = raw.trim(), col = EQUIPMENT_COLUMNS[offset + c]
      if (equipmentValue(o, col) === value) return
      if (col === 'name' || col === 'layer') {
        if (!value || (col === 'layer' && !project.layers.some((l) => l.name === value))) throw new Error('Enter a name or use an existing layer.')
        o[col] = value
      } else if (col === 'position' && o.kind === 'fixture') o.position = value
      else if (col === 'x' || col === 'y' || col === 'z') {
        if (o.trussMount) throw new Error('Use the chord station to move mounted objects.')
        if (!value || !Number.isFinite(Number(value))) throw new Error('Enter a coordinate in millimetres.')
        o.pos = { ...o.pos, [col]: Number(value) / 1000 }
      } else if (col === 'powerW') {
        if (value && !(Number.isFinite(Number(value)) && Number(value) >= 0)) throw new Error('Power must be a positive number or blank.')
        o.powerW = value ? Number(value) : undefined
      } else if (o.kind === 'fixture' && (col === 'fid' || col === 'universe' || col === 'address')) {
        const n = Number(value)
        if (!value || !Number.isSafeInteger(n) || n < (col === 'address' ? 0 : 1) || (col === 'address' && n > 512))
          throw new Error('Check the fixture ID, universe or address.')
        o[col] = n
      } else if (value) throw new Error(col + ' applies only to lighting fixtures.')
    })
  })
  return validateDraft(project, draft)
}

export function seatingPositions(layout: SeatingLayout) {
  const { width, depth, aisle, rowPitch, columnPitch, kind } = layout
  if (![width, depth, rowPitch, columnPitch].every((n) => Number.isFinite(n) && n > 0) || !Number.isFinite(aisle) || aisle < 0 || aisle >= width)
    throw new Error('Enter positive room dimensions and pitch, and an aisle narrower than the room.')
  if (kind === 'theatre' && (rowPitch < .52 || columnPitch < .49)) throw new Error('Chair positions need at least 520 mm row pitch and 490 mm column pitch.')
  const tableRadius = kind === 'theatre' ? 0 : .78
  if (kind !== 'theatre' && (rowPitch < 2.6 || columnPitch < 2.6)) throw new Error('Use at least 2,600 mm between table centres.')
  const banks = aisle > 0 ? 2 : 1
  const available = (width - aisle) / banks
  const rows = Math.floor(depth / rowPitch), columns = Math.floor(available / columnPitch)
  const perTable = kind === 'theatre' ? 1 : Math.max(2, Math.min(kind === 'cabaret' ? 6 : 10, Math.floor(layout.seatsPerTable)))
  if (rows * columns * banks * perTable > MAX_SEATS) throw new Error('Limit each generated layout to ' + MAX_SEATS + ' seats.')
  const output: { x: number; y: number; yaw: number; section: string; type: 'table' | 'chair' }[] = []
  for (let bank = 0; bank < banks; bank++) for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    const mid = banks === 1 ? 0 : (bank ? 1 : -1) * (aisle / 2 + available / 2)
    const x = layout.pos.x + mid + (col - (columns - 1) / 2) * columnPitch
    const y = layout.pos.y + (row - (rows - 1) / 2) * rowPitch
    const section = banks === 1 ? 'Centre' : bank ? 'Right' : 'Left'
    if (kind === 'theatre') output.push({ x, y, yaw: 180, section, type: 'chair' })
    else {
      output.push({ x, y, yaw: 0, section, type: 'table' })
      for (let i = 0; i < perTable; i++) {
        const yaw = kind === 'cabaret' ? 180 + (i / (perTable - 1) - .5) * 180 : i * 360 / perTable
        const angle = yaw * Math.PI / 180
        output.push({ x: x + Math.sin(angle) * (tableRadius + .31), y: y + Math.cos(angle) * (tableRadius + .31), yaw: -yaw, section, type: 'chair' })
      }
    }
  }
  return output
}
