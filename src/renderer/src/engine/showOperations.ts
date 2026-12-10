import { applySymbol } from './symbols'
import { analyse } from './analysis'
import { cableRun, type CableRoute } from './production'
import { checkPatch } from './patchcheck'
import { planPower } from './power'
import { shotObstructions, type SignalLink } from './showPreview'
import { syncChordMounts } from './trussChords'
import { ledCanvasIndex } from './ledCanvas'
import { elecOf, ledBuild } from './led'
import type { FixtureType, Project, SceneObj, SpeakerType, Vec3 } from '../lib/types'

export interface Impact { section: string; name: string; detail: string }
export const same = (a: unknown, b: unknown) => stable(a) === stable(b)
function stable(value: unknown): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined'
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).filter((key) => record[key] !== undefined).sort().map((key) => JSON.stringify(key) + ':' + stable(record[key])).join(',') + '}'
}
const mm = (n: number) => Math.round(n * 1000) + ' mm'

export function moveDraft(project: Project, ids: string[], delta: Vec3) {
  if (!ids.length || !Math.hypot(delta.x, delta.y, delta.z)) return project
  const draft = structuredClone(project)
  for (const object of draft.objects) {
    if (!ids.includes(object.id) || object.locked || object.trussMount) continue
    object.pos = plus(object.pos, delta)
  }
  syncChordMounts(draft)
  return draft
}

export function changeImpact(before: Project, after: Project, speakers: SpeakerType[]): Impact[] {
  if (before === after) return []
  const rows: Impact[] = []
  const push = (section: string, name: string, detail: string) => rows.push({ section, name, detail })
  const previous = analyse(before, speakers), next = analyse(after, speakers)
  const names = new Map([...before.objects, ...after.objects].map((o) => [o.id, o.name]))
  for (const id of new Set([...Object.keys(previous.hoists), ...Object.keys(next.hoists)])) {
    const old = previous.hoists[id], current = next.hoists[id]
    if (!old || !current || Math.abs(old.buildingKg - current.buildingKg) > .05 || !same(old.sources, current.sources))
      push('Rigging', names.get(id) ?? id, (old?.buildingKg.toFixed(1) ?? '—') + ' → ' + (current?.buildingKg.toFixed(1) ?? '—') + ' kg at point')
  }
  for (const id of new Set([...Object.keys(previous.attached), ...Object.keys(next.attached)]))
    if (previous.attached[id] !== next.attached[id]) push('Rigging', names.get(id) ?? id, 'Load path changed.')
  const existing = new Set(previous.warnings.map(({ id, text }) => id + ':' + text))
  for (const item of next.warnings) if (!existing.has(item.id + ':' + item.text) && item.level !== 'info')
    push('Checks', names.get(item.id ?? '') ?? 'Show', item.text)

  for (const route of after.production?.routes ?? []) {
    const source = before.production?.routes?.find((r) => r.id === route.id)
    const old = source && cableRun(before, source), current = cableRun(after, route)
    if (!old || Math.abs(old.requiredM - current.requiredM) > .001 || old.lostAnchor !== current.lostAnchor || old.stockM !== current.stockM)
      push('Cable routes', route.name, (old ? mm(old.requiredM) : '—') + ' → ' + mm(current.requiredM) +
        (current.lostAnchor || current.overLimit || !current.stockM ? ' · review the route and cable length' : ''))
  }
  const circuitIndex = (p: Project) => {
    const plan = planPower(p)
    return new Map([...plan.house.map((h) => [h.name, { phase: h.phase, amps: h.used, ids: h.loads.map((l) => l.id).sort() }] as const),
      ...plan.distros.flatMap((d) => d.circuits.map((c) => [d.name + '/' + c.name, { phase: c.phase, amps: c.amps, ids: c.loads.map((l) => l.id).sort() }] as const))])
  }
  const oldCircuits = circuitIndex(before), circuits = circuitIndex(after)
  for (const key of new Set([...oldCircuits.keys(), ...circuits.keys()])) {
    const old = oldCircuits.get(key), current = circuits.get(key)
    if (!same(old, current)) push('Power', key, (old ? old.phase + ' ' + old.amps.toFixed(1) + ' A' : '—') + ' → ' +
      (current ? current.phase + ' ' + current.amps.toFixed(1) + ' A' : '—') + ' · circuit assignment or current changed')
  }
  for (const shot of after.preview?.shots ?? []) {
    const old = before.preview?.shots?.find((item) => item.id === shot.id)
    const from = old ? shotObstructions(before, old).map((o) => o.name) : []
    const to = shotObstructions(after, shot).map((o) => o.name)
    if (!same(from, to) || !same(old, shot)) push('Broadcast', shot.name, to.length ? 'Possible obstructions: ' + to.join(', ') : 'Shot or clearance changed.')
  }
  const earlierPatch = new Set(checkPatch(before).issues.map((issue) => issue.text))
  for (const issue of checkPatch(after).issues) if (!earlierPatch.has(issue.text)) push('Lighting patch', 'DMX', issue.text)
  const oldObjects = new Map(before.objects.map((o) => [o.id, o]))
  const newObjects = new Map(after.objects.map((o) => [o.id, o]))
  const changed = [...after.objects.filter((o) => !same(o, oldObjects.get(o.id))), ...before.objects.filter((o) => !newObjects.has(o.id))]
  const affectedKinds = new Set(changed.map((o) =>
    o.kind === 'box' ? (o.led ? 'LED build & cabling' : o.projection ? 'Projection plan' : 'Venue / set plan') :
      ({ fixture: 'Lighting plot & instruments', speaker: 'Audio plan & arrays', hoist: 'Rigging plot & pick sheets', truss: 'Rigging plot & truss report', focus: 'Focus positions' }[o.kind])))
  for (const name of affectedKinds) push('Paperwork', name, 'Regenerate the affected drawing or schedule.')
  return rows
}

type OutputGroup = { id: string; label: string; unit: string; processor: number }
export interface Failure { devices: string[]; power: string[]; led: string[] }

export function failureOptions(project: Project) {
  const power = planPower(project)
  const ledBuilds = ledGroups(project)
  return {
    power: [...power.distros.map((d) => 'Distro · ' + d.name), ...(power.settings.houseOn ? power.house.map((c) => 'House · ' + c.name) : [])],
    led: ledBuilds.flatMap(({ id, name, outputs }) => [...new Map(outputs.flatMap((port) => [
      [port.unit, { id: id + ':' + port.unit, name: name + ' · ' + port.label.split(' · ')[0] }] as const,
      ['host-' + port.processor, { id: id + ':host-' + port.processor, name: name + ' · Processor ' + port.processor }] as const
    ])).values()].filter((unit, _, list) => !/:proc-\d+$/.test(unit.id) || !list.some((other) => other.name === unit.name && other !== unit)))
  }
}

function ledGroups(project: Project): { id: string; name: string; outputs: OutputGroup[]; routes: Record<string, { primary?: string; secondary?: string }>; runs: { id: string; name: string }[] }[] {
  const shared = ledCanvasIndex(project)
  return project.objects.flatMap((o) => {
    if (o.kind !== 'box' || !o.led) return []
    const group = shared.get(o.id)
    if (group) return group.leader.id === o.id ? [{ id: o.id, name: o.name, outputs: group.ports.outputs, routes: group.ports.routes, runs: group.runs }] : []
    const build = ledBuild(o, elecOf(project.power))
    return build ? [{ id: o.id, name: o.name, outputs: build.portPlan.outputs, routes: build.portPlan.routes, runs: build.dataRuns.map((run) => run.run) }] : []
  })
}

export function simulateFailure(project: Project, failure: Failure): Impact[] {
  const rows: Impact[] = []
  const offline = new Set(failure.devices)
  const plan = planPower(project)
  const lostLoads = new Set<typeof plan.loads[number]>()
  const out = (name: string, loads: typeof plan.loads) => {
    if (!failure.power.includes(name)) return
    for (const load of loads) {
      lostLoads.add(load)
      rows.push({ section: 'Power offline', name: load.name, detail: name })
    }
  }
  for (const d of plan.distros) out('Distro · ' + d.name, d.circuits.flatMap((c) => c.loads))
  if (plan.settings.houseOn) for (const c of plan.house) out('House · ' + c.name, c.loads)
  const available = new Set(plan.loads.filter((load) => !lostLoads.has(load)).map((load) => load.id))
  for (const load of lostLoads) if (!available.has(load.id)) offline.add(load.id)
  const all = (project.preview?.signals ?? []).filter((link) => link.from && link.to)
  for (const kind of new Set(all.map((link) => link.kind))) {
    const links = all.filter((l) => l.kind === kind)
    const roots = new Set(links.filter((l) => !links.some((r) => r.to === l.from)).map((l) => l.from))
    const reach = (broken: Set<string>, includeBackup: boolean) => {
      const seen = new Set([...roots].filter((id) => !broken.has(id)))
      const queue = [...seen]
      while (queue.length) {
        const node = queue.shift()
        for (const link of links) if (link.from === node && (includeBackup || !link.backup) && !broken.has(link.to) && !seen.has(link.to)) {
          seen.add(link.to); queue.push(link.to)
        }
      }
      return seen
    }
    const initial = reach(new Set(), true), primaryBefore = reach(new Set(), false)
    const alive = reach(offline, true), primary = reach(offline, false)
    for (const dest of new Set(links.map((l) => l.to))) {
      if (!initial.has(dest)) continue
      const name = project.objects.find((o) => o.id === dest)?.name ?? dest
      if (!alive.has(dest)) rows.push({ section: kind + ' offline', name, detail: 'No surviving path from the original source. Review repatch.' })
      else if (primaryBefore.has(dest) && !primary.has(dest)) rows.push({ section: kind + ' backup', name, detail: 'A backup path still reaches the destination. Verify switchover.' })
    }
  }
  for (const group of ledGroups(project)) {
    const ports = new Map(group.outputs.map((port) => [port.id, port]))
    const usable = (id?: string) => {
      const port = id && ports.get(id)
      return !!port && !failure.led.includes(group.id + ':' + port.unit) &&
        !failure.led.includes(group.id + ':host-' + port.processor) && !offline.has(group.id)
    }
    for (const run of group.runs) {
      const route = group.routes[run.id]
      if (!route?.primary || usable(route.primary)) continue
      const backup = usable(route.secondary)
      rows.push({ section: backup ? 'LED backup' : 'LED offline', name: group.name + ' / ' + run.name,
        detail: backup ? 'Secondary output survives. Verify processor switchover.' : 'No surviving assigned output. Review repatch or restore the unit.' })
    }
  }
  return rows
}

export interface Assembly {
  id: string; name: string; objects: SceneObj[]; fixtureTypes: FixtureType[]; speakers?: SpeakerType[]; routes: CableRoute[]; signals: SignalLink[]; labels: Record<string, string>
  layers?: Project['layers']
  symbols?: import('./symbols').SymbolDef[]
}
const plus = (a: Vec3, b: Vec3) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })

export function captureAssembly(project: Project, selection: string[], name: string, id: string, speakers: SpeakerType[] = []): Assembly {
  const selected = new Set(selection)
  const objects = project.objects.filter((o) => selected.has(o.id))
  const fixtureTypes = Object.values(project.fixtureTypes).filter((f) => objects.some((o) => o.kind === 'fixture' && o.typeId === f.id))
  const routes = (project.production?.routes ?? []).filter((r) => r.points.some((point) => point.objectId) && r.points.every((point) => !point.objectId || selected.has(point.objectId)))
  const signals = (project.preview?.signals ?? []).filter((l) => selected.has(l.from) && selected.has(l.to))
  return structuredClone({ id, name, objects, fixtureTypes, speakers: speakers.filter((s) => objects.some((o) =>
    o.kind === 'speaker' && (o.typeId === s.id || o.bumperId === s.id || speakers.find((t) => t.id === o.typeId)?.bumperId === s.id))),
    symbols: project.drafting?.symbols?.filter((s) => objects.some((o) => o.kind === 'box' && o.symbol?.id === s.id)),
    routes, signals, layers: project.layers.filter((l) => objects.some((o) => o.layer === l.name)),
    labels: Object.fromEntries(Object.entries(project.production?.cases ?? {}).filter(([key]) => selected.has(key))) })
}

export function insertAssembly(project: Project, assembly: Assembly, at: Vec3, id: () => string) {
  const source = structuredClone(assembly)
  const first = source.objects[0]
  if (!first) return []
  const delta = { x: at.x - first.pos.x, y: at.y - first.pos.y, z: at.z - first.pos.z }
  const map = new Map(source.objects.map((o) => [o.id, id()]))
  const lookup = (key?: string) => key ? map.get(key) : undefined
  const caseNames = Object.values(project.production?.cases ?? {})
  let groupName = source.name, suffix = 1
  while (caseNames.some((label) => label.startsWith(groupName + ' · '))) groupName = source.name + ' ' + ++suffix
  const taken = new Set(project.objects.flatMap((o) => o.kind === 'fixture' ? [o.fid] : []))
  for (const fixture of source.fixtureTypes) {
    if (project.fixtureTypes[fixture.id] && !same(project.fixtureTypes[fixture.id], fixture))
      throw new Error('Fixture profile differs from the destination project: ' + fixture.name)
    project.fixtureTypes[fixture.id] = fixture
  }
  for (const symbol of source.symbols ?? []) if (!project.drafting?.symbols?.some((s) => s.id === symbol.id)) ((project.drafting ??= {}).symbols ??= []).push(symbol)
  for (const layer of source.layers ?? []) if (!project.layers.some((l) => l.name === layer.name)) project.layers.push(layer)
  for (const o of source.objects) {
    const old = o.id
    o.id = map.get(old)!
    o.pos = plus(o.pos, delta)
    o.locked = undefined; o.circuit = undefined
    if (o.trussMount) {
      const trussId = lookup(o.trussMount.trussId)
      o.trussMount = trussId ? { ...o.trussMount, trussId } : undefined
    }
    if (o.kind === 'fixture') {
      while (taken.has(o.fid)) o.fid++
      taken.add(o.fid); o.address = 0; o.focusId = lookup(o.focusId)
    } else if (o.kind === 'speaker') o.delayRefId = lookup(o.delayRefId)
    else if (o.kind === 'truss') o.ledWallId = lookup(o.ledWallId)
    else if (o.kind === 'hoist') {
      o.housePointId = undefined
      o.pointName = 'Unassigned roof point'
      o.supportTrussId = lookup(o.supportTrussId); o.directLoadId = lookup(o.directLoadId)
      if (o.rig) o.rig.steelZ += delta.z
      if (o.hookHeight != null) o.hookHeight += delta.z
      if (o.apexZ != null) o.apexZ += delta.z
      for (const leg of o.legs) leg.anchor = plus(leg.anchor, delta)
    } else if (o.kind === 'box') {
      // a copy follows this show's own version of its symbol
      const symbol = o.symbol && project.drafting?.symbols?.find((x) => x.id === o.symbol!.id)
      if (symbol) applySymbol(o, symbol)
      if (o.led) {
        o.led.canvasLeader = lookup(o.led.canvasLeader); o.led.canvasPortRoutes = undefined; o.led.canvasPortMode = 'auto'
      }
      if (o.projectorSource) {
        const linked = lookup(o.projectorSource.id)
        o.projectorSource = linked ? { ...o.projectorSource, id: linked } : undefined
      }
    }
    if (source.labels[old]) (((project.production ??= {}).cases) ??= {})[o.id] = groupName + ' · ' + source.labels[old]
  }
  const routes = source.routes.map((r) => ({ ...r, id: id(), points: r.points.map((p) => ({ ...p, pos: plus(p.pos, delta), objectId: lookup(p.objectId) })) }))
  if (routes.length) ((project.production ??= {}).routes ??= []).push(...routes)
  if (source.signals.length) ((project.preview ??= {}).signals ??= []).push(...source.signals.map((link) =>
    ({ ...link, id: id(), from: lookup(link.from)!, to: lookup(link.to)! })))
  project.objects.push(...source.objects)
  return source.objects.map((o) => o.id)
}
