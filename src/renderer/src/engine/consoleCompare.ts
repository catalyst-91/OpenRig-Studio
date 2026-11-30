import { validateDraft } from './drafting'
import { chordPosition, mountStation } from './trussChords'
import { Matrix4 } from 'three'
import JSZip from 'jszip'
import { XMLParser } from 'fast-xml-parser'
import type { FixtureObj, FocusObj, Project, Vec3 } from '../lib/types'
import { parseGdtf } from '../library/gdtf'
import { focusUuid, toUuid } from '../export/console'

interface PatchRow {
  fid: number
  previousId?: number
  uuid?: string
  fixtureGuid?: string
  focusUuid?: string
  mode?: string
  position?: string
  address?: number
  universe?: number
  pos?: Vec3
}
export type PatchChange = {
  key: 'fid' | 'mode' | 'position' | 'patch' | 'pos' | 'typeId' | 'focusId'
  current: string
  incoming: string
  change: Partial<FixtureObj>
  problem?: string
}

export const normalizeUuid = (value: unknown) => String(value ?? '').replace(/[^a-f0-9]/gi, '').toLowerCase()
const int = (v: unknown, min = 0) => {
  if (v == null || String(v).trim() === '') return undefined
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= min ? n : undefined
}
const text = (value: unknown) => typeof value === 'object' && value ? String((value as Record<string, unknown>)['#text'] ?? '') : String(value ?? '')
const arr = <T>(value: T | T[] | undefined): T[] => value === undefined ? [] : Array.isArray(value) ? value : [value]
const patchText = (universe: number, address: number) => address ? universe + '.' + String(address).padStart(3, '0') : 'Unpatched'
export const vectorText = (v: Vec3) => [v.x, v.y, v.z].map((n) => n.toFixed(3)).join(', ') + ' m'

function csvRows(source: string): string[][] {
  const s = source.replace(/^\uFEFF/, '')
  const header = s.split(/\r?\n/, 1)[0]
  const delimiter = header.includes('\t') ? '\t' : header.includes(';') && !header.includes(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"' && (quoted || field === '')) {
      if (quoted && s[i + 1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && (c === delimiter || c === '\r' || c === '\n')) {
      row.push(field); field = ''
      if (c !== delimiter) {
        if (c === '\r' && s[i + 1] === '\n') i++
        if (row.some((x) => x.trim())) rows.push(row)
        row = []
      }
    } else field += c
  }
  if (quoted) throw new Error('The CSV has an unterminated quoted value.')
  row.push(field)
  if (row.some((x) => x.trim())) rows.push(row)
  return rows
}

export function parsePatchCsv(source: string) {
  const [head, ...rows] = csvRows(source)
  if (!head) throw new Error('The patch file is empty.')
  const keys = head.map((key) => key.toLowerCase().replace(/[^a-z0-9]/g, ''))
  const key = (...names: string[]) => names.map((name) => keys.indexOf(name)).find((index) => index >= 0)
  const fidCol = key('fixtureid', 'fixtureidnumeric', 'channel', 'fid')
  if (fidCol === undefined) throw new Error('The patch needs a Fixture ID column.')
  const positions = ['x', 'y', 'z'].map((axis) => ({
    mm: key(axis + 'mm'), metres: key(axis + 'm')
  }))
  return rows.flatMap((row): PatchRow[] => {
    const read = (column?: number) => column === undefined ? undefined : row[column]?.trim()
    const fid = int(read(fidCol), 1)
    if (fid === undefined) return []
    const raw = positions.map((axis) => axis.mm !== undefined ? read(axis.mm) : read(axis.metres))
    const coords = raw.map((value, i) => value ? Number(value) / (positions[i].mm !== undefined ? 1000 : 1) : NaN)
    const absolute = int(read(key('absoluteaddress', 'absolutedmx')))
    const address = int(read(key('address', 'dmxaddress', 'dmx'))) ??
      (absolute === undefined ? undefined : absolute ? (absolute - 1) % 512 + 1 : 0)
    const universe = int(read(key('universe', 'dmxuniverse')), 1) ??
      (absolute !== undefined && absolute > 0 ? Math.floor((absolute - 1) / 512) + 1 : undefined)
    return [{ fid, previousId: int(read(key('previousfixtureid', 'oldfixtureid')), 1), mode: read(key('mode', 'gdtfmode', 'dmxmode')) || undefined,
      position: read(key('position', 'lightingposition')) || undefined,
      fixtureGuid: normalizeUuid(read(key('gdtfguid'))) || undefined,
      focusUuid: key('focusuuid') === undefined ? undefined : normalizeUuid(read(key('focusuuid'))),
      address, universe, pos: coords.every(Number.isFinite) ? { x: coords[0], y: coords[1], z: coords[2] } : undefined }]
  })
}

export interface IncomingFocus { uuid: string; name: string; pos?: Vec3 }
export async function readConsoleFile(name: string, data: Uint8Array): Promise<{ rows: PatchRow[]; focuses: IncomingFocus[] }> {
  if (!name.toLowerCase().endsWith('.mvr')) return { rows: parsePatchCsv(new TextDecoder().decode(data)), focuses: [] }
  const archive = await JSZip.loadAsync(data)
  const file = archive.file('GeneralSceneDescription.xml')
  if (!file) throw new Error('No MVR scene was found in this file.')
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false })
  const scene = parser.parse(await file.async('string')).GeneralSceneDescription?.Scene
  if (!scene) throw new Error('The MVR scene is empty.')
  const positionNames = new Map<string, string>(arr<{ uuid: string; name: string }>(scene.AUXData?.Position).map((p) => [normalizeUuid(p.uuid), p.name]))
  const fixtureGuids = new Map<string, string>()
  for (const file of Object.values(archive.files)) {
    if (file.dir || !file.name.toLowerCase().endsWith('.gdtf')) continue
    try {
      const ft = await parseGdtf(await file.async('uint8array'))
      if (ft.gdtfGuid) fixtureGuids.set(file.name.toLowerCase().replace(/\.gdtf$/, ''), normalizeUuid(ft.gdtfGuid))
    } catch { /* A bad embedded archive cannot identify a local type. */ }
  }
  const rows: PatchRow[] = []
  const focuses: IncomingFocus[] = []
  const parseMatrix = (value: unknown) => {
    const nums = text(value).match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number)
    if (nums?.length !== 12 || !nums.every(Number.isFinite)) return undefined
    const [ux, uy, uz, vx, vy, vz, wx, wy, wz, x, y, z] = nums
    return new Matrix4().set(ux, vx, wx, x / 1000, uy, vy, wy, y / 1000, uz, vz, wz, z / 1000, 0, 0, 0, 1)
  }
  const walk = (node: unknown, parent: Matrix4, inheritedMatrix = false) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, parent, inheritedMatrix)); return }
    if (!node || typeof node !== 'object') return
    const fields = node as Record<string, unknown>
    const local = parseMatrix(fields.Matrix)
    const combined = local ? parent.clone().multiply(local) : parent
    for (const [name, value] of Object.entries(fields)) {
      if (name === 'Matrix') continue
      if (name === 'FocusPoint') {
        for (const f of arr(value as Record<string, unknown> | Record<string, unknown>[])) {
          const uuid = normalizeUuid(f.uuid)
          const matrix = parseMatrix(f.Matrix)
          const combinedFocus = matrix ? combined.clone().multiply(matrix) : combined
          const [x, y, z] = combinedFocus.elements.slice(12, 15)
          if (uuid.length === 32) focuses.push({ uuid, name: text(f.name) || 'Focus', pos: matrix || local || inheritedMatrix ? { x, y, z } : undefined })
        }
        continue
      }
      if (name !== 'Fixture') { walk(value, combined, inheritedMatrix || !!local); continue }
      for (const f of arr(value as Record<string, unknown> | Record<string, unknown>[])) {
        const fid = int(f.FixtureIDNumeric ?? f.FixtureID, 1)
        if (fid === undefined) continue
        const dmx = arr((f.Addresses as { Address?: unknown } | undefined)?.Address)
          .find((entry) => typeof entry !== 'object' || !entry || int((entry as { break?: string }).break) === 0)
        const absolute = int(text(dmx))
        const fixtureMatrix = parseMatrix(f.Matrix)
        const result = fixtureMatrix ? combined.clone().multiply(fixtureMatrix) : combined
        const [x, y, z] = result.elements.slice(12, 15)
        rows.push({ fid, uuid: normalizeUuid(f.uuid), fixtureGuid: fixtureGuids.get(text(f.GDTFSpec).toLowerCase().replace(/\.gdtf$/, '')), mode: text(f.GDTFMode) || undefined,
          focusUuid: normalizeUuid(f.Focus),
          position: positionNames.get(normalizeUuid(f.Position)),
          address: absolute === undefined ? undefined : absolute ? (absolute - 1) % 512 + 1 : 0,
          universe: absolute ? Math.floor((absolute - 1) / 512) + 1 : undefined,
          pos: fixtureMatrix || local || inheritedMatrix ? { x, y, z } : undefined })
      }
    }
  }
  walk(scene.Layers, new Matrix4())
  return { rows, focuses }
}
export async function readPatchFile(name: string, data: Uint8Array) {
  return (await readConsoleFile(name, data)).rows
}

export function compareFocus(project: Project, focuses: IncomingFocus[]) {
  const local = project.objects.filter((o): o is FocusObj => o.kind === 'focus')
  const byUuid = new Map(local.map((o) => [normalizeUuid(focusUuid(o)), o]))
  const counts = new Map<string, number>()
  for (const focus of focuses) counts.set(focus.uuid, (counts.get(focus.uuid) ?? 0) + 1)
  return focuses.map((incoming) => {
    const target = byUuid.get(incoming.uuid)
    const changes: Partial<FocusObj> = {}
    const issue = (counts.get(incoming.uuid) ?? 0) > 1 ? 'The incoming focus ID appears more than once.' : target?.locked ? 'The focus point is locked.' : ''
    if (target) {
      if (incoming.name !== target.name) changes.name = incoming.name
      if (incoming.pos && Math.hypot(incoming.pos.x - target.pos.x, incoming.pos.y - target.pos.y, incoming.pos.z - target.pos.z) > .0005) changes.pos = incoming.pos
    }
    return { target, incoming, changes, issue }
  })
}

export function comparePatch(project: Project, rows: PatchRow[]) {
  const fixtures = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const localUuids = new Map(fixtures.map((f) => [normalizeUuid(toUuid(f.id)), f]))
  const aliases = new Map<string, FixtureObj[]>()
  for (const fixture of fixtures) {
    const alias = normalizeUuid(fixture.consoleUuid)
    if (alias.length === 32) aliases.set(alias, [...(aliases.get(alias) ?? []), fixture])
  }
  const byId = new Map<number, FixtureObj[]>()
  for (const f of fixtures) byId.set(f.fid, [...(byId.get(f.fid) ?? []), f])
  const focusByUuid = new Map(project.objects.filter((o) => o.kind === 'focus').map((o) => [normalizeUuid(focusUuid(o)), o]))
  const matched = rows.map((r) => {
    const fromId = byId.get(r.previousId ?? r.fid) ?? []
    const alias = r.uuid ? aliases.get(r.uuid) : undefined
    const generated = r.uuid ? localUuids.get(r.uuid) : undefined
    return { r, target: generated ?? (alias?.length === 1 ? alias[0] : fromId.length === 1 ? fromId[0] : undefined) }
  })
  const targetCounts = new Map<string, number>()
  for (const { target } of matched) if (target) targetCounts.set(target.id, (targetCounts.get(target.id) ?? 0) + 1)
  return matched.map(({ target, r }) => {
    const changes: PatchChange[] = []
    if (!target) return { row: r, changes, issue: 'No unique matching fixture in this project.' }
    if ((targetCounts.get(target.id) ?? 0) > 1) return { row: r, target, changes, issue: 'Multiple imported records match this fixture.' }
    if (r.fid !== target.fid) changes.push({ key: 'fid', current: String(target.fid), incoming: String(r.fid), change: { fid: r.fid },
      problem: byId.has(r.fid) ? 'That fixture ID is already in use.' : undefined })
    const currentType = project.fixtureTypes[target.typeId]
    if (r.fixtureGuid && r.fixtureGuid !== normalizeUuid(currentType?.gdtfGuid)) {
      const replacement = Object.values(project.fixtureTypes).find((f) => normalizeUuid(f.gdtfGuid) === r.fixtureGuid && f.gdtfPath)
      const current = currentType ? currentType.manufacturer + ' ' + currentType.name : target.typeId
      changes.push({ key: 'typeId', current, incoming: replacement ? replacement.manufacturer + ' ' + replacement.name : 'GDTF ' + r.fixtureGuid,
        change: replacement ? { typeId: replacement.id, mode: replacement.modes.find((m) => m.name === r.mode)?.name ?? replacement.modes[0]?.name } : {},
        problem: replacement ? undefined : 'Import the matching GDTF into the project before replacing this fixture.' })
    }
    if (r.mode && r.mode !== target.mode) changes.push({ key: 'mode', current: target.mode, incoming: r.mode, change: { mode: r.mode },
      problem: project.fixtureTypes[target.typeId]?.modes.some((mode) => mode.name === r.mode) ? undefined : 'Mode is unavailable for the local fixture type.' })
    if (r.position !== undefined && r.position !== target.position) changes.push({
      key: 'position', current: target.position || '—', incoming: r.position || '—', change: { position: r.position }
    })
    if (r.focusUuid !== undefined) {
      const focus = focusByUuid.get(r.focusUuid)
      if (r.focusUuid ? !focus || focus.id !== target.focusId : target.focusId) changes.push({
        key: 'focusId', current: project.objects.find((o) => o.id === target.focusId)?.name ?? '—',
        incoming: focus?.name ?? (r.focusUuid ? 'Incoming focus point' : '—'), change: { focusId: focus?.id },
        problem: r.focusUuid && !focus ? 'Accept the incoming focus point first.' : undefined
      })
    }
    const address = r.address ?? target.address, universe = r.universe ?? target.universe
    if (address !== target.address || universe !== target.universe) {
      const footprint = project.fixtureTypes[target.typeId]?.modes.find((mode) => mode.name === target.mode)?.footprint ?? 1
      changes.push({ key: 'patch', current: patchText(target.universe, target.address), incoming: patchText(universe, address),
        change: { universe, address }, problem: address > 0 && address + footprint > 513 ? 'Patch would run past channel 512 in the current mode.' : undefined })
    }
    if (r.pos && Math.hypot(r.pos.x - target.pos.x, r.pos.y - target.pos.y, r.pos.z - target.pos.z) > 0.0005) changes.push({
      key: 'pos', current: vectorText(target.pos), incoming: vectorText(r.pos), change: { pos: r.pos }
    })
    return { row: r, target, changes, issue: '' }
  })
}


export function applyConsoleChanges(p: Project, updates: { id: string; change: Partial<FixtureObj> }[]) {
  const draft = structuredClone(p)
  for (const { id, change } of updates) {
    const item = draft.objects.find((o) => o.id === id)
    if (item?.kind !== 'fixture' || item.locked) throw new Error('The fixture is missing or locked.')
    const { pos, fid, mode, position, address, universe, typeId, focusId } = change
    if (pos && item.trussMount) {
      const truss = draft.objects.find((o) => o.kind === 'truss' && o.id === item.trussMount?.trussId)
      if (truss?.kind !== 'truss') throw new Error(item.name + ': the existing truss mount is missing.')
      const mount = { ...item.trussMount, station: mountStation(truss, pos) }
      const point = chordPosition(truss, mount, item)
      if (!point || Math.hypot(point.x - pos.x, point.y - pos.y, point.z - pos.z) > .003)
        throw new Error(item.name + ': incoming XYZ is off the mounted chord. Keep the existing XYZ or move the mount in the drawing first.')
      item.trussMount = mount
    }
    if (pos) item.pos = pos
    if (fid !== undefined) item.fid = fid
    if (mode !== undefined) item.mode = mode
    if (position !== undefined) item.position = position
    if (address !== undefined) item.address = address
    if (universe !== undefined) item.universe = universe
    if (typeId !== undefined) item.typeId = typeId
    if ('focusId' in change) item.focusId = focusId
  }
  const oldDuplicates = new Set(p.objects.filter((o): o is FixtureObj => o.kind === 'fixture').map((fixture) => fixture.fid).filter((fid, i, ids) => ids.indexOf(fid) !== i))
  const used = new Set<number>()
  for (const item of draft.objects) if (item.kind === 'fixture') {
    if (used.has(item.fid) && !oldDuplicates.has(item.fid)) throw new Error('Fixture ID ' + item.fid + ' is already used.')
    used.add(item.fid)
    if (updates.some((update) => update.id === item.id && ('typeId' in update.change || 'mode' in update.change)) && !draft.fixtureTypes[item.typeId]?.modes.some((m) => m.name === item.mode))
      throw new Error(item.name + ': select a compatible fixture mode.')
  }
  return validateDraft(p, draft)
}
