// Live worksheets, label legends and data tags: one set of fields, read from the model every time.
import type { Project, SceneObj, SpeakerType } from '../lib/types'
import { findHoist, findTruss } from '../library/builtin'
import { analyse, type Analysis } from './analysis'
import { CLASSES, classOf, isLocked } from './classes'
import { editEquipment, validateDraft, type EquipmentColumn } from './drafting'
import type { DrawingSheet, SheetItem } from './drawingSheets'
import { footprintOf } from './patchcheck'
import { circuitNames, objectWatts, planPower, type Load, type PowerPlan } from './power'
import { CABLE_TYPES, cableRun, gearName, type CableRoute } from './production'
import { chordDescription } from './trussChords'

export type WorksheetSource = 'fixtures' | 'rigging' | 'equipment' | 'power' | 'cables'
export const SOURCES: Record<WorksheetSource, string> = { fixtures: 'Lighting fixtures', rigging: 'Truss and motors', equipment: 'All equipment', power: 'Power loads', cables: 'Cable routes' }
type Value = string | number | undefined
interface Row { id: string; objectId?: string; object?: SceneObj; route?: CableRoute; load?: Load; circuit?: string; phase?: string; breakerA?: number; unknown?: boolean }
export interface SheetContext { project: Project; analysis: Analysis; speakers: SpeakerType[]; power: () => PowerPlan; circuits: () => Record<string, string>; loads: () => Row[] }

/** `full` is the whole show. Circuits and phases come from it even when some objects are left out of the paperwork. */
export function sheetContext(project: Project, analysis: Analysis, speakers: SpeakerType[] = [], full = project): SheetContext {
  let plan: PowerPlan | undefined, names: Record<string, string> | undefined, loads: Row[] | undefined
  const power = () => plan ??= planPower(full)
  return { project, analysis, speakers, power, circuits: () => names ??= circuitNames(power()), loads: () => loads ??= powerRows(power(), project, full) }
}

function powerRows(plan: PowerPlan, project: Project, full: Project) {
  const shown = new Map(project.objects.map((o) => [o.id, o])), all = new Set(full.objects.map((o) => o.id))
  const row = (load: Load, n: number, extra: Partial<Row> = {}): Row[] => all.has(load.id) && !shown.has(load.id) ? []
    : [{ id: load.id + ':' + (extra.circuit ?? '') + ':' + (load.part ?? n), objectId: shown.has(load.id) ? load.id : undefined, object: shown.get(load.id), load, ...extra }]
  return [
    ...plan.distros.flatMap((d) => d.circuits.flatMap((c) => c.loads.flatMap((l, n) => row(l, n, { circuit: c.id, phase: c.phase, breakerA: c.breakerA })))),
    ...plan.house.flatMap((c) => c.loads.flatMap((l, n) => row(l, n, { circuit: c.name, phase: c.phase, breakerA: c.amps }))),
    ...plan.unassigned.flatMap((l, n) => row(l, n)),
    ...plan.unknown.flatMap((l, n) => row({ ...l, watts: 0, amps: 0 } as Load, n, { unknown: true }))
  ]
}

interface FieldDef {
  label: string; unit?: string; on: WorksheetSource[]; total?: boolean
  get: (c: SheetContext, r: Row) => Value
  /** set a checked value on a copy of the show */
  set?: (p: Project, r: Row, text: string) => void
}
const OBJECTS: WorksheetSource[] = ['fixtures', 'rigging', 'equipment']
const round = (n: number | undefined, places = 1) => n == null || !Number.isFinite(n) ? undefined : Math.round(n * 10 ** places) / 10 ** places
const fixture = (r: Row) => r.object?.kind === 'fixture' ? r.object : undefined
const hoist = (r: Row) => r.object?.kind === 'hoist' ? r.object : undefined
const truss = (r: Row) => r.object?.kind === 'truss' ? r.object : undefined
const equipment = (column: EquipmentColumn) => (p: Project, r: Row, text: string) => { p.objects = editEquipment(p, [r.objectId!], column, text).objects }
const textOn = (key: 'notes' | 'purpose' | 'color' | 'pointName') => (p: Project, r: Row, text: string) => {
  const o = p.objects.find((x) => x.id === r.objectId)
  if (!o || (key !== 'notes' && key !== 'pointName' && o.kind !== 'fixture') || (key === 'pointName' && o.kind !== 'hoist')) throw new Error('That field does not apply to this item.')
  ;(o as unknown as Record<string, string | undefined>)[key] = text || undefined
}
const onRoute = (apply: (route: CableRoute, text: string) => void) => (p: Project, r: Row, text: string) => {
  const route = p.production?.routes?.find((x) => x.id === r.id)
  if (!route) throw new Error('That cable route was removed.')
  apply(route, text)
}
const whole = (text: string, min: number, label: string) => { const n = Number(text); if (!text || !Number.isSafeInteger(n) || n < min) throw new Error(label + ' must be a whole number from ' + min + '.'); return n }
const pad = (n: number) => String(n).padStart(3, '0')

export const FIELDS = {
  name: { label: 'Name', on: [...OBJECTS, 'power', 'cables'], get: (_, r) => r.load?.name ?? r.route?.name ?? r.object?.name, set: (p, r, text) => {
    if (!text) throw new Error('Enter a name.')
    if (r.route) onRoute((route) => { route.name = text })(p, r, text)
    else equipment('name')(p, r, text)
  } },
  type: { label: 'Type', on: OBJECTS, get: (c, r) => gearName(c.project, r.object!, c.speakers) },
  layer: { label: 'Layer', on: OBJECTS, get: (_, r) => r.object?.layer, set: equipment('layer') },
  cls: { label: 'Class', on: OBJECTS, get: (_, r) => r.object && CLASSES.find((k) => k.id === classOf(r.object!))?.label },
  x: { label: 'X', unit: 'mm', on: OBJECTS, get: (_, r) => r.object && Math.round(r.object.pos.x * 1000) },
  y: { label: 'Y', unit: 'mm', on: OBJECTS, get: (_, r) => r.object && Math.round(r.object.pos.y * 1000) },
  z: { label: 'Height', unit: 'mm', on: OBJECTS, get: (_, r) => r.object && Math.round(r.object.pos.z * 1000) },
  notes: { label: 'Notes', on: OBJECTS, get: (_, r) => r.object?.notes, set: textOn('notes') },
  fid: { label: 'Fixture ID', on: ['fixtures'], get: (_, r) => fixture(r)?.fid, set: equipment('fid') },
  unit: { label: 'Unit', on: ['fixtures'], get: (_, r) => fixture(r)?.unit, set: (p, r, text) => { const n = whole(text, 1, 'Unit'); const o = p.objects.find((x) => x.id === r.objectId); if (o?.kind === 'fixture') o.unit = n } },
  position: { label: 'Position', on: ['fixtures'], get: (_, r) => fixture(r)?.position, set: equipment('position') },
  purpose: { label: 'Purpose', on: ['fixtures'], get: (_, r) => fixture(r)?.purpose, set: textOn('purpose') },
  color: { label: 'Colour', on: ['fixtures'], get: (_, r) => fixture(r)?.color, set: textOn('color') },
  mode: { label: 'Mode', on: ['fixtures'], get: (_, r) => fixture(r)?.mode },
  universe: { label: 'Universe', on: ['fixtures'], get: (_, r) => fixture(r)?.universe, set: equipment('universe') },
  address: { label: 'Address', on: ['fixtures'], get: (_, r) => fixture(r)?.address || undefined, set: equipment('address') },
  patch: { label: 'Patch', on: ['fixtures'], get: (_, r) => { const f = fixture(r); return f?.address ? f.universe + '.' + pad(f.address) : undefined } },
  patchRange: { label: 'Patch range', on: ['fixtures'], get: (c, r) => { const f = fixture(r); return f?.address ? f.universe + '.' + pad(f.address) + '–' + pad(f.address + footprintOf(c.project, f) - 1) : undefined } },
  channels: { label: 'Channels', on: ['fixtures'], total: true, get: (c, r) => { const f = fixture(r); return f && footprintOf(c.project, f) } },
  weight: { label: 'Weight with clamp', unit: 'kg', on: ['fixtures'], total: true, get: (c, r) => { const f = fixture(r), w = f && c.project.fixtureTypes[f.typeId]?.weightKg; return f && w ? round(w + f.clampKg) : undefined } },
  mount: { label: 'Truss and tube', on: ['fixtures', 'equipment'], get: (c, r) => r.object && chordDescription(c.project, r.object) },
  station: { label: 'From truss start', unit: 'mm', on: ['fixtures', 'equipment'], get: (_, r) => r.object?.trussMount && Math.round(r.object.trussMount.station * 1000) },
  point: { label: 'Rigging point', on: ['rigging'], get: (_, r) => hoist(r)?.pointName, set: textOn('pointName') },
  length: { label: 'Length', unit: 'mm', on: ['rigging'], get: (_, r) => { const t = truss(r); return t && Math.round((t.piece === 'ring' ? Math.PI * (t.ringDiameter ?? 4) : t.length) * 1000) } },
  trussWeight: { label: 'Truss weight', unit: 'kg', on: ['rigging'], total: true, get: (_, r) => { const t = truss(r); return t && t.piece !== 'cube' ? round(findTruss(t.typeId).weightPerM * (t.piece === 'ring' ? Math.PI * (t.ringDiameter ?? 4) : t.length)) : undefined } },
  load: { label: 'Hook load', unit: 'kg', on: ['rigging'], total: true, get: (c, r) => hoist(r) && round(c.analysis.hoists[r.id]?.loadKg) },
  roofLoad: { label: 'Load to roof', unit: 'kg', on: ['rigging'], total: true, get: (c, r) => { const h = hoist(r); return h && h.suspension !== 'ground' ? round(c.analysis.hoists[r.id]?.buildingKg) : undefined } },
  capacity: { label: 'Capacity', unit: 'kg', on: ['rigging'], get: (_, r) => { const h = hoist(r); return h && findHoist(h.typeId).capacityKg } },
  use: { label: 'Capacity used', unit: '%', on: ['rigging'], get: (c, r) => { const u = hoist(r) && c.analysis.hoists[r.id]?.util; return u == null ? undefined : round(u * 100, 0) } },
  hook: { label: 'Upper hook', unit: 'mm', on: ['rigging'], get: (_, r) => { const h = hoist(r); return h?.hookHeight == null ? undefined : Math.round(h.hookHeight * 1000) } },
  circuit: { label: 'Circuit', on: ['fixtures', 'equipment', 'power'], get: (c, r) => r.load ? r.circuit : c.circuits()[r.id] },
  watts: { label: 'Power', unit: 'W', on: ['fixtures', 'equipment', 'power'], total: true, get: (c, r) => r.load ? r.unknown ? undefined : round(r.load.watts, 0) : r.object && (round(objectWatts(c.project, r.object) ?? undefined, 0)), set: equipment('powerW') },
  amps: { label: 'Current', unit: 'A', on: ['power'], total: true, get: (_, r) => r.unknown ? undefined : round(r.load?.amps, 2) },
  phase: { label: 'Phase', on: ['power'], get: (_, r) => r.phase },
  breaker: { label: 'Breaker', unit: 'A', on: ['power'], get: (_, r) => r.breakerA },
  group: { label: 'Group', on: ['power'], get: (_, r) => r.load?.group },
  cableType: { label: 'Cable', on: ['cables'], get: (_, r) => r.route && CABLE_TYPES[r.route.type].name },
  spec: { label: 'Specification', on: ['cables'], get: (_, r) => r.route?.spec, set: onRoute((route, text) => { route.spec = text }) },
  from: { label: 'From', on: ['cables'], get: (c, r) => c.project.objects.find((o) => o.id === r.route?.from)?.name },
  to: { label: 'To', on: ['cables'], get: (c, r) => c.project.objects.find((o) => o.id === r.route?.to)?.name },
  run: { label: 'Length needed', unit: 'm', on: ['cables'], get: (c, r) => { const run = r.route && cableRun(c.project, r.route); return run?.enoughPoints ? round(run.requiredM) : undefined } },
  stock: { label: 'Cable length', unit: 'm', on: ['cables'], get: (c, r) => r.route && cableRun(c.project, r.route).stockM },
  quantity: { label: 'Quantity', on: ['cables'], total: true, get: (_, r) => r.route?.quantity, set: onRoute((route, text) => { route.quantity = whole(text, 1, 'Quantity') }) }
} satisfies Record<string, FieldDef>
/** model fields, plus the custom record fields of symbols as `record:Name` */
export type FieldId = keyof typeof FIELDS | `record:${string}`
const record = (name: string): FieldDef => ({ label: name, on: ['equipment'], get: (_, r) => r.object?.kind === 'box' ? r.object.symbol?.records[name] : undefined, set: (p, r, text) => {
  const o = p.objects.find((x) => x.id === r.objectId)
  if (o?.kind !== 'box' || !o.symbol || !Object.hasOwn(o.symbol.records, name)) throw new Error(name + ' is not a record field of this item.')
  o.symbol.records[name] = text
} })
const field = (id: string): FieldDef | undefined => id.startsWith('record:') ? record(id.slice(7)) : Object.hasOwn(FIELDS, id) ? (FIELDS as Record<string, FieldDef>)[id] : undefined
export const fieldsFor = (source: WorksheetSource, p?: Project): FieldId[] => [...(Object.keys(FIELDS) as FieldId[]).filter((id) => field(id)!.on.includes(source)),
  ...(source === 'equipment' ? [...new Set((p?.drafting?.symbols ?? []).flatMap((s) => s.records.map((x) => x.name)))].map((name): FieldId => `record:${name}`) : [])]
export const canEdit = (id: string, source: WorksheetSource) => !!field(id)?.set && !(source === 'power')
export const fieldLabel = (id: string) => { const f = field(id); return f ? f.label + (f.unit ? ' ' + f.unit : '') : id }

export const FILTERS = { contains: 'contains', is: 'is', not: 'is not', above: 'is above', below: 'is below', blank: 'is empty', filled: 'is filled in' } as const
export interface WorksheetFilter { field: FieldId; op: keyof typeof FILTERS; value: string }
export interface Worksheet {
  id: string; name: string; source: WorksheetSource; columns: FieldId[]
  /** fields that may be changed from this worksheet */
  editable: FieldId[]
  filters?: WorksheetFilter[]; groupBy?: FieldId; sort?: FieldId; descending?: boolean; totals?: boolean
}
export const WORKSHEET_PRESETS: Omit<Worksheet, 'id'>[] = [
  { name: 'Instrument schedule', source: 'fixtures', columns: ['unit', 'fid', 'type', 'mode', 'patchRange', 'purpose', 'color', 'weight'], editable: ['purpose', 'color'], groupBy: 'position', sort: 'unit', totals: true },
  { name: 'Motor schedule', source: 'rigging', columns: ['name', 'point', 'type', 'x', 'y', 'load', 'capacity', 'use', 'roofLoad'], editable: ['point'], filters: [{ field: 'capacity', op: 'filled', value: '' }], sort: 'name', totals: true },
  { name: 'Circuit schedule', source: 'power', columns: ['name', 'phase', 'breaker', 'watts', 'amps'], editable: [], groupBy: 'circuit', sort: 'name', totals: true },
  { name: 'Cable schedule', source: 'cables', columns: ['name', 'spec', 'from', 'to', 'run', 'stock', 'quantity'], editable: ['spec', 'quantity'], groupBy: 'cableType', sort: 'name' }
]

function sourceRows(c: SheetContext, source: WorksheetSource): Row[] {
  if (source === 'power') return c.loads()
  if (source === 'cables') return (c.project.production?.routes ?? []).map((route) => ({ id: route.id, route }))
  return c.project.objects.filter((o) => source === 'fixtures' ? o.kind === 'fixture' : source === 'rigging' ? o.kind === 'truss' || o.kind === 'hoist' : o.kind !== 'focus')
    .map((object) => ({ id: object.id, objectId: object.id, object }))
}
const order = (a: Value, b: Value) => a == null ? b == null ? 0 : 1 : b == null ? -1 : typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })
const empty = (v: Value) => v == null || v === ''
function passes(v: Value, f: WorksheetFilter) {
  const text = String(v ?? '').toLowerCase(), want = f.value.trim().toLowerCase()
  switch (f.op) {
    case 'blank': return empty(v)
    case 'filled': return !empty(v)
    case 'contains': return text.includes(want)
    case 'is': return text === want
    case 'not': return text !== want
    case 'above': return !empty(v) && want !== '' && Number(v) > Number(want)
    case 'below': return !empty(v) && want !== '' && Number(v) < Number(want)
  }
}
export const showValue = (v: Value) => empty(v) ? '—' : typeof v === 'number' && Math.abs(v) >= 1000 ? v.toLocaleString('en-GB') : String(v)
// numbers that identify something are never grouped with commas
const PLAIN = new Set<string>(['fid', 'unit', 'universe', 'address'])
const cell = (id: string, v: Value) => PLAIN.has(id) && !empty(v) ? String(v) : showValue(v)

export interface SheetRow { id: string; objectId?: string; values: Value[]; cells: string[] }
export interface SheetGroup { name?: string; rows: SheetRow[]; totals: string[] }
export function buildWorksheet(c: SheetContext, w: Worksheet) {
  const columns = w.columns.filter((id) => field(id)?.on.includes(w.source))
  const read = (r: Row, id: FieldId) => field(id)!.get(c, r)
  const valid = (id?: FieldId) => id && field(id)?.on.includes(w.source) ? id : undefined
  const by = valid(w.groupBy), sort = valid(w.sort)
  const rows = sourceRows(c, w.source).filter((r) => (w.filters ?? []).every((f) => !valid(f.field) || passes(read(r, f.field), f)))
  if (sort) rows.sort((a, b) => order(read(a, sort), read(b, sort)) * (w.descending ? -1 : 1))
  const groups = new Map<string, Row[]>()
  for (const r of rows) { const key = by ? cell(by, read(r, by)) : ''; groups.set(key, [...groups.get(key) ?? [], r]) }
  // a total never hides figures it does not have
  const totals = (list: Row[]) => columns.map((id) => {
    if (!field(id)!.total) return ''
    const values = list.map((r) => read(r, id)), known = values.filter((v): v is number => typeof v === 'number')
    const applies = w.source === 'rigging' ? known.length : values.length, missing = applies - known.length
    return known.length ? showValue(round(known.reduce((a, b) => a + b, 0), 1)) + (missing ? ' + ' + missing + ' unknown' : '') : applies ? 'Unknown' : ''
  })
  const out: SheetGroup[] = [...groups].sort(([a], [b]) => a === '—' ? 1 : b === '—' ? -1 : a.localeCompare(b, undefined, { numeric: true })).map(([name, list]) => ({
    name: by ? field(by)!.label + ' ' + (name === '—' ? 'not set' : name) : undefined, totals: totals(list),
    rows: list.map((r) => { const values = columns.map((id) => read(r, id)); return { id: r.id, objectId: r.objectId, values, cells: values.map((v, i) => cell(columns[i], v)) } })
  }))
  return { columns, groups: out, totals: totals(rows), count: rows.length }
}
export type BuiltWorksheet = ReturnType<typeof buildWorksheet>

/** Change one cell. Only fields the worksheet lists as editable, and only when the result passes the usual checks. */
export function editWorksheet(project: Project, w: Worksheet, rowId: string, id: FieldId, text: string) {
  const f = field(id)
  if (!w.editable.includes(id) || !canEdit(id, w.source) || !f?.on.includes(w.source)) throw new Error(fieldLabel(id) + ' cannot be changed from this worksheet.')
  const object = project.objects.find((o) => o.id === rowId), route = project.production?.routes?.find((r) => r.id === rowId)
  if (w.source === 'cables' ? !route : !object) throw new Error('That item was removed.')
  if (object && isLocked(project, object)) throw new Error(object.name + ' is locked.')
  const draft = structuredClone(project)
  f.set!(draft, { id: rowId, objectId: object?.id, object, route }, text.trim())
  return validateDraft(project, draft)
}

export function worksheetCsv(built: BuiltWorksheet, grouped: boolean) {
  // a leading = + - @ in typed text would run as a formula in a spreadsheet
  const q = (v: Value) => { const s = typeof v === 'number' ? String(v) : (v ?? '').replace(/^[=+\-@]/, "'$&"); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  return [[...(grouped ? ['Group'] : []), ...built.columns.map(fieldLabel)], ...built.groups.flatMap((g) => g.rows.map((r) => [...(grouped ? [g.name] : []), ...r.values]))].map((r) => r.map(q).join(',')).join('\r\n')
}

// ---------- placed on sheets ----------
export type SheetLine = { kind: 'group'; text: string } | { kind: 'row'; cells: string[] } | { kind: 'total'; cells: string[] }
export function worksheetLines(built: BuiltWorksheet, w: Worksheet): SheetLine[] {
  const total = (cells: string[], label: string): SheetLine[] => w.totals && cells.some(Boolean) ? [{ kind: 'total', cells: cells.map((c, i) => c || (i === 0 ? label : '')) }] : []
  const grouped = built.groups.some((g) => g.name)
  return [...built.groups.flatMap((g): SheetLine[] => [...(g.name ? [{ kind: 'group' as const, text: g.name + ' · ' + g.rows.length }] : []), ...g.rows.map((r) => ({ kind: 'row' as const, cells: r.cells })), ...(grouped ? total(g.totals, 'Subtotal') : [])]),
    ...total(built.totals, 'Total')]
}
export const LINE = 13
/** title, heading row and the footer line */
export const tableCapacity = (item: Pick<SheetItem, 'h'>) => Math.max(1, Math.floor((item.h - 18 - LINE - 12) / LINE))

/** Which lines an item shows. A continued table starts where the one before it stopped. */
export function tableSlice(sheets: DrawingSheet[], item: SheetItem, total: number) {
  const items = new Map(sheets.flatMap((s) => s.items.map((i) => [i.id, i] as const)))
  let start = 0, part = 1
  const seen = new Set([item.id])
  for (let at = item; at.continues; part++) {
    const before = items.get(at.continues)
    if (!before || seen.has(before.id) || before.worksheetId !== item.worksheetId) break
    start += tableCapacity(before); seen.add(before.id); at = before
  }
  const end = Math.min(total, start + tableCapacity(item)), next = [...items.values()].find((i) => i.continues === item.id && i.worksheetId === item.worksheetId)
  return { start: Math.min(start, total), end, part, next, left: total - end }
}

/** What is wrong with a placed table, if anything. */
export function worksheetProblem(p: Project, item: SheetItem, speakers: SpeakerType[] = []) {
  const w = p.drafting?.worksheets?.find((x) => x.id === item.worksheetId)
  if (!w) return 'its worksheet was removed.'
  const items = (p.drafting?.sheets ?? []).flatMap((s) => s.items)
  if (item.continues && !items.some((i) => i.id === item.continues && i.worksheetId === item.worksheetId)) return 'the table it continues was removed, so it starts again from the top.'
  const slice = tableSlice(p.drafting?.sheets ?? [], item, worksheetLines(buildWorksheet(sheetContext(p, analyse(p, speakers), speakers), w), w).length)
  return slice.left && !slice.next ? slice.left + (slice.left === 1 ? ' row does' : ' rows do') + ' not fit.' : undefined
}

/** Sheets that carry the rest of a table that does not fit. */
export function continuationSheets(item: SheetItem, left: number, name: string, id: () => string): DrawingSheet[] {
  const out: DrawingSheet[] = []
  let before = item.id
  for (let rest = left; rest > 0 && out.length < 100;) {
    const next: SheetItem = { id: id(), kind: 'worksheet', worksheetId: item.worksheetId, continues: before, title: item.title, x: 10, y: 10, w: 980, h: 590 }
    out.push({ id: id(), name: name + ' ' + (out.length + 2), items: [next] })
    rest -= tableCapacity(next); before = next.id
  }
  return out
}

// ---------- label legends and tags ----------
export type LabelTarget = 'fixture' | 'hoist' | 'truss'
export interface LegendSlot { field: FieldId; place: 'above' | 'below' | 'left' | 'right'; shape: 'none' | 'circle' | 'box' }
export interface LabelLegend { id: string; name: string; target: LabelTarget; slots: LegendSlot[] }
export const LABEL_SOURCE: Record<LabelTarget, WorksheetSource> = { fixture: 'fixtures', hoist: 'rigging', truss: 'rigging' }
export const LEGEND_PRESETS: Omit<LabelLegend, 'id'>[] = [
  { name: 'ID, patch and colour', target: 'fixture', slots: [{ field: 'fid', place: 'above', shape: 'circle' }, { field: 'patch', place: 'below', shape: 'none' }, { field: 'color', place: 'right', shape: 'none' }] },
  { name: 'Unit and circuit', target: 'fixture', slots: [{ field: 'unit', place: 'above', shape: 'circle' }, { field: 'circuit', place: 'below', shape: 'box' }, { field: 'purpose', place: 'below', shape: 'none' }] },
  { name: 'Point and roof load', target: 'hoist', slots: [{ field: 'name', place: 'right', shape: 'none' }, { field: 'roofLoad', place: 'right', shape: 'none' }] },
  { name: 'Name and length', target: 'truss', slots: [{ field: 'name', place: 'below', shape: 'none' }, { field: 'length', place: 'below', shape: 'none' }] }
]
export interface PlacedLabel { text: string; place: LegendSlot['place']; shape: LegendSlot['shape'] }
export function labelsFor(c: SheetContext, legends: LabelLegend[], o: SceneObj): PlacedLabel[] | undefined {
  const legend = legends.find((l) => l.target === o.kind)
  return legend?.slots.flatMap((s) => {
    const f = field(s.field), v = f?.get(c, { id: o.id, objectId: o.id, object: o })
    return empty(v) ? [] : [{ text: cell(s.field, v) + (f!.unit ? ' ' + f!.unit : ''), place: s.place, shape: s.shape }]
  })
}
export const sourceOf = (o: SceneObj): WorksheetSource => o.kind === 'fixture' ? 'fixtures' : o.kind === 'truss' || o.kind === 'hoist' ? 'rigging' : 'equipment'
export function tagLines(c: SheetContext, o: SceneObj, fields: string[]) {
  return fields.flatMap((id) => {
    const f = field(id)
    if (!f?.on.includes(sourceOf(o))) return []
    const v = f.get(c, { id: o.id, objectId: o.id, object: o })
    return [id === 'name' ? showValue(v) : f.label + ' ' + cell(id, v) + (f.unit && !empty(v) ? ' ' + f.unit : '')]
  })
}
