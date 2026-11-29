import { chordDescription } from '../engine/trussChords'
import { labelQr, shortKey } from './labelQr'
import type { Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'
import { analyse, trussEnds } from '../engine/analysis'
import { elecOf, ledBuild } from '../engine/led'
import { crewTargets, cableRun, CABLE_TYPES, gearName, type PickLine } from '../engine/production'
import { projectionPlan, projectionSurface } from '../engine/projection'

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const csv = (value: unknown) => {
  const s = String(value ?? '')
  const literal = typeof value === 'string' && /^[\s]*[=+@-]/.test(s) ? "'" + s : s
  return '"' + literal.replaceAll('"', '""') + '"'
}
export const pickListCsv = (lines: PickLine[], shortages: boolean) => [
  ['Group', 'Equipment', 'Design qty', 'Spares', 'Required', 'In stock', 'Shortage', 'Unit estimate'],
  ...lines.filter((line) => !shortages || (line.shortage ?? 0) > 0).map((line) => [
    line.group, line.name, line.count, line.spare, line.total, line.available, line.shortage, line.unitCost
  ])
].map((row) => row.map(csv).join(',')).join('\r\n')

export function routeScheduleCsv(project: Project) {
  return [
    ['Route ID', 'Cable', 'From', 'To', 'Path (m)', 'Slack (m)', 'Required (m)', 'Stock length (m)', 'Qty', 'Label at source', 'Label at destination'],
    ...(project.production?.routes ?? []).map((route) => {
      const run = cableRun(project, route)
      return [route.name, route.spec || CABLE_TYPES[route.type].name, route.from, route.to, run.routeM.toFixed(2), route.slackM,
        run.requiredM.toFixed(2), run.lostAnchor ? '' : run.stockM, route.quantity,
        route.name + ' → ' + route.to, route.name + ' ← ' + route.from]
    })
  ].map((row) => row.map(csv).join(',')).join('\r\n')
}

function connection(project: Project, o: SceneObj) {
  if (o.kind === 'fixture') return [
    'Fixture ' + o.fid, o.position || o.layer,
    o.address ? 'DMX ' + o.universe + '.' + String(o.address).padStart(3, '0') : 'Unpatched',
    o.mode, o.circuit ? 'Power ' + o.circuit : '', chordDescription(project, o)
  ].filter(Boolean).join(' · ')
  if (o.kind === 'speaker') return o.count + ' cabinets · ' + (o.role ?? 'PA') + ' · ' + (o.stack ? 'Ground stack' : o.pickMode === 'single' ? 'Single pick' : 'Front / rear picks')
  if (o.kind === 'hoist') return (o.pointName || o.name) + ' · load trim ' + o.pos.z.toFixed(2) + ' m'
  if (o.kind === 'truss') return 'Trim ' + o.pos.z.toFixed(2) + ' m'
  if (o.kind === 'box' && o.led) {
    const build = ledBuild(o, elecOf(project.power))
    if (build) return build.cols + ' × ' + build.rows + ' grid · ' + build.dataRuns.length + ' data runs · ' + build.powerRuns.length + ' power runs'
  }
  if (o.kind === 'box' && o.projection) {
    const surface = projectionSurface(o.size, o.projection)
    const plan = projectionPlan(surface.width, surface.height, o.projection)
    if (plan) return plan.tiles.length + ' × ' + plan.name + ' / ' + plan.selected.name + ' · ' + o.projection.distanceM.toFixed(2) + ' m throw'
  }
  return o.layer
}

export { crewTargets } from '../engine/production'

function diagram(objects: SceneObj[], runs: Vec3[][]) {
  const beam = objects[0]?.kind === 'truss' && objects[0].piece !== 'ring' ? trussEnds(objects[0]) : undefined
  const outlines = objects.flatMap((object) => {
    if (object.kind !== 'box') return []
    const { pos, size } = object
    return [[object, { x: pos.x - size.x / 2, y: pos.y - size.y / 2, z: pos.z - size.z / 2 },
      { x: pos.x + size.x / 2, y: pos.y + size.y / 2, z: pos.z + size.z / 2 }] as const]
  })
  const all = [...objects.map((o) => o.pos), ...(beam ?? []), ...outlines.flatMap(([, min, max]) => [min, max]), ...runs.flat()]
  if (!all.length) return ''
  const lower = (axis: 'x' | 'y' | 'z') => Math.min(...all.map((p) => p[axis]))
  const span = (axis: 'x' | 'y' | 'z') => Math.max(...all.map((p) => p[axis])) - lower(axis)
  const target = objects[0]
  const axis = target?.kind === 'box' ? target.projection?.surface === 'top' ? 'y' : 'z' : span('z') > span('y') ? 'z' : 'y'
  const scale = Math.min(620 / Math.max(span('x'), 0.5), 130 / Math.max(span(axis), 0.5))
  const px = (p: Vec3) => 35 + (p.x - lower('x')) * scale
  const py = (p: Vec3) => 150 - (p[axis] - lower(axis)) * scale
  const segment = (points: Vec3[], style: string) => '<polyline fill="none" ' + style +
    ' points="' + points.map((p) => px(p).toFixed(1) + ',' + py(p).toFixed(1)).join(' ') + '"/>'
  return '<svg viewBox="0 0 700 185" style="width:100%;max-height:170px"><rect width="700" height="185" fill="#f1f4f8"/>' +
    '<text x="16" y="18" font-size="12">' + (axis === 'z' ? 'Front schematic' : 'Plan schematic') + '</text>' +
    outlines.map(([, min, max]) => '<rect x="' + px(min) + '" y="' + py(max) + '" width="' + (px(max) - px(min)) +
      '" height="' + (py(min) - py(max)) + '" fill="#e0e8f0" stroke="#172431"/>').join('') +
    (beam ? segment(beam, 'stroke="#172431" stroke-width="5"') : '') +
    runs.map((path) => segment(path, 'stroke="#1469b6" stroke-width="2" stroke-dasharray="5 3"')).join('') +
    objects.map((o, i) => '<circle cx="' + px(o.pos) + '" cy="' + py(o.pos) + '" r="6" fill="#172431"/>' +
      '<text x="' + (px(o.pos) + 8) + '" y="' + (py(o.pos) - 7 - i % 2 * 8) + '" font-size="12">' + (i + 1) + '</text>').join('') + '</svg>'
}

export function crewSheets(project: Project, user: SpeakerType[], ids: string[]) {
  const rig = analyse(project, user)
  const sections = crewTargets(project).filter((o) => ids.includes(o.id)).map((target) => {
    const members = [target, ...project.objects.filter((o) => o.id !== target.id &&
      ((rig.attached[o.id] ?? '').split(', ').includes(target.id) || (rig.attached[target.id] ?? '').split(', ').includes(o.id)))]
    const ids = new Set(members.map((o) => o.id))
    const routes = (project.production?.routes ?? []).filter((r) => r.points.some((point) => point.objectId && ids.has(point.objectId)))
    const rows = (records: unknown[][]) => records.map((row) => '<tr>' + row.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('')
    const details = members.map((o, i) => [i + 1, o.name, gearName(project, o, user), connection(project, o)])
    return '<section><header><div><b>' + esc(project.name) + '</b> ' + esc(project.titleBlock.values.revision ?? '') + '</div><h1>' +
      esc(target.name) + '</h1></header>' + diagram(members, routes.map((r) => cableRun(project, r).points)) +
      '<table><thead><tr><th>#</th><th>Position / ID</th><th>Equipment</th><th>Connections</th></tr></thead><tbody>' + rows(details) + '</tbody></table>' +
      (routes.length ? '<h2>Cable routes</h2><table><thead><tr><th>Route</th><th>From</th><th>To</th><th>Pull</th></tr></thead><tbody>' +
        rows(routes.map((r) => {
          const run = cableRun(project, r)
          return [r.name, r.from, r.to, run.stockM && !run.lostAnchor ? r.quantity + ' × ' + run.stockM + ' m' : 'Check route (' + run.requiredM.toFixed(2) + ' m)']
        })) + '</tbody></table>' : '') +
      '<footer>Installed by ____________________ &nbsp; Checked by ____________________ &nbsp; Date / time ____________________</footer></section>'
  })
  return '<!doctype html><meta charset="utf-8"><style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font:10pt Arial,sans-serif;color:#18232d;margin:0}section{break-after:page}section:last-child{break-after:auto}h1{font-size:19pt;margin:2mm 0}h2{font-size:11pt;margin:3mm 0 1mm}table{border-collapse:collapse;width:100%;margin-top:2mm}td,th{text-align:left;border:1px solid #bbc5cf;padding:1mm 2mm}th{background:#e9eef4}tr,footer{break-inside:avoid}footer{border-top:1px solid #777;margin-top:5mm;padding-top:3mm}</style>' + sections.join('')
}

export const LABEL_SIZES = {
  compact: { title: '64 × 34 mm · 24 per A4', width: 64, height: 34, columns: 3, rows: 8 },
  large: { title: '96 × 54 mm · 10 per A4', width: 96, height: 54, columns: 2, rows: 5 }
} as const

export interface Label { code: string; title: string; lines: string[]; scanText: string; objectIds?: string[] }
export function caseLabels(project: Project, user: SpeakerType[], objectIds: string[], includeRoutes: boolean) {
  const labels: Label[] = []
  const groups = new Map<string, Label>()
  for (const o of project.objects) {
    if (!objectIds.includes(o.id) || o.kind === 'focus') continue
    const caseName = project.production?.cases?.[o.id]?.trim()
    const line = gearName(project, o, user) + ' · ' + connection(project, o)
    if (!caseName) labels.push({
      code: (o.kind === 'fixture' ? 'F' + o.fid + '-' : 'EQ-') + shortKey(o.id),
      title: o.kind === 'fixture' ? 'Fixture ' + o.fid : o.name,
      lines: [line], scanText: o.kind === 'fixture' ? 'Fixture ' + o.fid + ' / ' +
        (o.address ? 'DMX ' + o.universe + '.' + String(o.address).padStart(3, '0') : 'Unpatched') + ' / ' + (o.position || o.layer) : o.name + ' / ' + connection(project, o),
      objectIds: [o.id]
    })
    else {
      let group = groups.get(caseName)
      if (!group) {
        group = { code: 'CASE-' + shortKey(caseName), title: caseName, lines: [], scanText: caseName, objectIds: [] }
        groups.set(caseName, group)
        labels.push(group)
      }
      group.lines.push(line)
      group.objectIds!.push(o.id)
    }
  }
  if (includeRoutes) for (const route of project.production?.routes ?? []) {
    const run = cableRun(project, route)
    const size = run.stockM && !run.lostAnchor ? ' · ' + run.stockM + ' m cable' : ''
    const spec = [CABLE_TYPES[route.type].name, route.spec].filter(Boolean).join(' · ')
    for (let i = 0; i < Math.min(1000, route.quantity); i++) {
      const id = route.name + (route.quantity > 1 ? '-' + (i + 1) : '')
      const code = 'CB-' + shortKey(route.id) + '-' + (i + 1)
      labels.push({ code: code + 'A', title: id + ' · source', lines: [route.from + ' → ' + route.to + size, spec],
        scanText: id + ': ' + route.from + ' to ' + route.to + size, objectIds: route.points.flatMap((p) => p.objectId ? [p.objectId] : []) },
      { code: code + 'B', title: id + ' · destination', lines: [route.to + ' ← ' + route.from + size, spec],
        scanText: id + ': ' + route.to + ' from ' + route.from + size, objectIds: route.points.flatMap((p) => p.objectId ? [p.objectId] : []) })
    }
  }
  return labels
}

export function labelSheets(project: Project, labels: Label[], size: keyof typeof LABEL_SIZES, withQr = false) {
  const { width, height, rows, columns } = LABEL_SIZES[size]
  const perPage = rows * columns
  const linesPerLabel = size === 'compact' ? 3 : 6
  const cards = labels.flatMap((label) => Array.from({ length: Math.ceil(label.lines.length / linesPerLabel) }, (_, i) => {
    const lines = label.lines.slice(i * linesPerLabel, (i + 1) * linesPerLabel)
    return '<article>' + (withQr ? '<div class="code">' + labelQr(label.code, label.scanText) + '<span>' + esc(label.code) + '</span></div>' : '') +
      '<small>' + esc(project.name) + '</small><h1>' + esc(label.title) +
      (label.lines.length > linesPerLabel ? ' · ' + (i + 1) + '/' + Math.ceil(label.lines.length / linesPerLabel) : '') +
      '</h1>' + lines.map((line) => '<p>' + esc(line) + '</p>').join('') + '</article>'
  }))
  const pages = Array.from({ length: Math.ceil(cards.length / perPage) }, (_, i) =>
    '<section>' + cards.slice(i * perPage, (i + 1) * perPage).join('') + '</section>')
  return '<!doctype html><meta charset="utf-8"><style>@page{size:A4 portrait;margin:7mm}*{box-sizing:border-box}body{margin:0;font:8pt Arial,sans-serif}section{display:grid;grid-template-columns:repeat(' +
    columns + ',' + width + 'mm);grid-auto-rows:' + height +
    'mm;gap:1mm;break-after:page}section:last-child{break-after:auto}article{border:.25mm dashed #888;padding:2mm;height:100%;overflow:hidden}h1{font-size:11pt;margin:1mm 0}p{font-size:8pt;line-height:1.1;margin:.5mm 0;overflow-wrap:anywhere}.code{float:right;width:19mm;text-align:center;margin-left:1mm}.code svg{width:19mm;height:19mm;display:block}.code span{font:5.8pt Arial,sans-serif;overflow-wrap:anywhere}small{font-size:7pt}</style>' + pages.join('')
}
