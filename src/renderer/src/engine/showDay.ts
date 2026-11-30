import { ampChannelName, amplifiers, audioSources, audioOutputCount, rackChannels } from './autoCable'
import type { BoxObj, Project, SceneObj, SpeakerType } from '../lib/types'
import { snapshotId } from '../library/specRegistry'
import { planPower } from './power'
import { ledCanvasIndex } from './ledCanvas'
import { elecOf, ledBuild } from './led'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { projectionSurface, projectionPlan } from './projection'

export const departments = ['Rigging', 'Lighting', 'Audio', 'Video', 'Power'] as const
export type Department = typeof departments[number]
export interface ShowIssue {
  id: string; title: string; detail: string; department: Department; severity: 'warning' | 'blocker'
  owner: string; status: 'open' | 'working' | 'resolved'; objectId?: string; source?: string; snapshotId?: string
}
export interface DepartmentApproval { department: Department; revision: string; signature: string; owner: string; at: string }
export interface StationHandoff { startup: string; fallback: string; owner: string }
export interface ShowMode {
  id: string; name: string; note: string
  objects: Record<string, { pos: BoxObj['pos']; rot: BoxObj['rot']; media?: BoxObj['media'] }>
}
export interface SourceRecord { source: string; document: string; revision: string; values: string; checked: boolean; fingerprint?: string }
export interface ShowDay {
  issues?: ShowIssue[]
  approvals?: DepartmentApproval[]
  stations?: Record<string, StationHandoff>
  modes?: ShowMode[]
  sources?: Record<string, SourceRecord>
}

export function objectDepartment(o?: SceneObj): Department {
  if (o?.kind === 'fixture' || o?.kind === 'focus') return 'Lighting'
  if (o?.kind === 'speaker' || (o?.kind === 'box' && (o.stageIo || o.ampRack))) return 'Audio'
  if (o?.kind === 'box' && (o.role === 'screen' || o.projection || o.projectorSource)) return 'Video'
  return 'Rigging'
}

export function departmentSignature(p: Project, department: Department) {
  const own = p.objects.filter((o) => objectDepartment(o) === department)
  const ids = new Set(own.map((o) => o.id))
  const routes = (p.production?.routes ?? []).filter((r) => department === 'Power' || r.points.some((point) => point.objectId && ids.has(point.objectId)))
  const signals = (p.preview?.signals ?? []).filter((s) => ids.has(s.from) || ids.has(s.to))
  const shared = own.map(({ locked, ...object }) => object)
  const sources = Object.entries(p.showDay?.sources ?? {}).filter(([id]) => ids.has(id)).map(([id, { checked, fingerprint, ...record }]) => [id, record])
  const relevant = {
    Rigging: { objects: p.objects.map((o) => ({ id: o.id, position: o.pos, rotation: o.rot, mount: o.trussMount,
      load: o.kind === 'fixture' ? [p.fixtureTypes[o.typeId]?.weightKg, o.clampKg] : o.kind === 'speaker' ? [o.equipmentSpec, o.count, o.bumperKg, o.pickMode, o.pickSpacing, o.splays, o.rot] :
        o.kind === 'box' ? [o.weightKg, o.equipmentSpec, o.led, o.projection?.screenMount] : o })), house: housePoints(p).map((a) => [a.point, a.world]), settings: p.settings },
    Lighting: { types: own.flatMap((o) => o.kind === 'fixture' ? [p.fixtureTypes[o.typeId]] : []) },
    Audio: { settings: p.settings.audio, channels: p.fieldWork?.audio, patchOuts: p.production?.audioOuts },
    Video: { modes: p.showDay?.modes },
    Power: { plan: department === 'Power' ? planPower(p) : undefined, feeds: p.fieldWork?.feeds }
  }
  return snapshotId(department, { shared, routes, signals, sources, design: relevant[department] })
}

export interface DependencyEdge { id: string; from: string; to: string; description: string; kind: 'signal' | 'power' | 'led'; backup: boolean }

export function dependencies(p: Project) {
  const nodes = new Map(p.objects.map((o) => [o.id, o.name]))
  const edges: DependencyEdge[] = []
  const connect = (id: string, from: string, to: string, description: string, kind: DependencyEdge['kind'], backup = false) => {
    edges.push({ id, from, to, description, kind, backup })
  }
  for (const link of p.preview?.signals ?? []) {
    if (nodes.has(link.from) && nodes.has(link.to)) connect('signal:' + link.id, link.from, link.to, link.kind + ' · ' + link.output + ' → ' + link.input, 'signal', link.backup)
  }
  const rackById = new Map(amplifiers(p).map((rack) => [rack.id, rack]))
  const ioById = new Map(audioSources(p).map((source) => [source.id, source]))
  for (const out of p.production?.audioOuts ?? []) {
    const source = ioById.get(out.sourceId), rack = rackById.get(out.rackId)
    if (source && rack && out.out >= 1 && out.out <= audioOutputCount(source) && out.channel >= 1 && out.channel <= rackChannels(rack))
      connect('audio-out:' + out.sourceId + ':' + out.out, out.sourceId, out.rackId, 'XLR out ' + out.out + ' → ' + ampChannelName(rack, out.channel), 'signal')
  }
  const power = planPower(p)
  const addCircuit = (id: string, label: string, loads: typeof power.loads) => {
    nodes.set(id, label)
    loads.forEach((load, index) => {
      if (!nodes.has(load.id)) nodes.set(load.id, load.name)
      connect(id + ':' + index, id, load.id, (load.part ?? load.name) + ' · ' + load.watts + ' W', 'power')
    })
  }
  power.house.forEach((c, i) => addCircuit('house-power:' + i, c.name, c.loads))
  power.distros.forEach((d, i) => {
    const id = 'distro:' + i
    nodes.set(id, d.name)
    d.circuits.forEach((c) => {
      const circuit = id + ':' + c.id
      addCircuit(circuit, c.name, c.loads)
      connect(circuit, id, circuit, c.phase + ' · ' + c.amps.toFixed(1) + ' A', 'power')
    })
  })
  const canvases = ledCanvasIndex(p)
  for (const wall of p.objects) {
    if (wall.kind !== 'box' || !wall.led) continue
    const build = ledBuild(wall, elecOf(p.power))
    if (!build) continue
    const canvas = canvases.get(wall.id)
    const plan = canvas?.ports ?? build.portPlan
    const group = canvas?.leader ?? wall
    const runs = canvas ? canvas.runs.filter((run) => run.id.startsWith(wall.id + ':')) : build.dataRuns.map(({ run }) => run)
    const ports = new Map(plan.outputs.map((port) => [port.id, port]))
    const upstream = new Set<string>()
    for (const run of runs) {
      const route = plan.routes[run.id]
      for (const side of ['primary', 'secondary'] as const) {
        const port = ports.get(route?.[side] ?? '')
        if (!port) continue
        const processor = 'led:' + group.id + ':processor:' + port.processor
        const unit = port.unit === 'proc-' + port.processor ? processor : 'led:' + group.id + ':extender:' + port.unit
        nodes.set(processor, group.name + ' · processor ' + port.processor)
        if (unit !== processor) {
          nodes.set(unit, group.name + ' · ' + port.label.split(' · ')[0])
          const key = processor + '>' + unit + ':' + side
          if (!upstream.has(key)) connect(key + ':' + wall.id, processor, unit, port.label, 'led', side === 'secondary')
          upstream.add(key)
        }
        const runNode = 'led-run:' + group.id + ':' + wall.id + ':' + run.id
        nodes.set(runNode, wall.name + ' · ' + run.name)
        connect(runNode + ':' + side, unit, runNode, port.label, 'led', side === 'secondary')
        connect(runNode + ':wall:' + side, runNode, wall.id, run.name, 'led', side === 'secondary')
      }
    }
  }
  return { nodes, edges }
}

export function dependencyImpact(graph: ReturnType<typeof dependencies>, start: string) {
  type Pair = { primary: boolean; backup: boolean }
  const relevant = graph.edges.filter((e) => e.kind !== 'power')
  const forward = new Map<string, DependencyEdge[]>(), backward = new Map<string, DependencyEdge[]>()
  for (const edge of graph.edges) {
    forward.set(edge.from, [...(forward.get(edge.from) ?? []), edge])
    backward.set(edge.to, [...(backward.get(edge.to) ?? []), edge])
  }
  const trace = (index: Map<string, DependencyEdge[]>, roots: string[], reversed = false, kind?: 'power') => {
    const seen = new Set(roots)
    for (const id of seen) for (const edge of index.get(id) ?? []) {
      if (kind && edge.kind !== kind) continue
      seen.add(reversed ? edge.from : edge.to)
    }
    return seen
  }
  const affected = trace(forward, [start]); affected.delete(start)
  const losing = trace(forward, [start], false, 'power')
  const flags = (edges: DependencyEdge[], nodes: Set<string>) => {
    const result = new Map<string, Pair>()
    for (const edge of edges) if (nodes.has(edge.from)) {
      const row = result.get(edge.to) ?? { primary: false, backup: false }
      row[edge.backup ? 'backup' : 'primary'] = true
      result.set(edge.to, row)
    }
    return result
  }
  const direct = flags(relevant, new Set([start, ...affected]))
  return [...affected].map((id) => {
    const incoming = backward.get(id) ?? []
    const redundant = incoming.some((e) => e.backup) && incoming.some((e) => !e.backup && e.kind !== 'power')
    const sourceChain = (backup: boolean) => {
      const set = new Set(incoming.filter((e) => e.kind !== 'power' && e.backup === backup).map((e) => e.from))
      const upstreamSignals = new Map<string, DependencyEdge[]>()
      for (const e of relevant) if (e.backup === backup) upstreamSignals.set(e.to, [...(upstreamSignals.get(e.to) ?? []), e])
      const sources = trace(upstreamSignals, [...set], true)
      sources.delete(id)
      return trace(backward, [...sources], true, 'power')
    }
    const primary = redundant ? sourceChain(false) : new Set<string>()
    const backup = redundant ? sourceChain(true) : new Set<string>()
    const flags = direct.get(id)
    return { id, name: graph.nodes.get(id) ?? id, primary: !!flags?.primary, backup: !!flags?.backup,
      shared: [...primary].filter((node) => backup.has(node) && !node.startsWith('led-run:') && (node === start || losing.has(node))).map((node) => graph.nodes.get(node) ?? node),
      power: losing.has(id) }
  })
}

export function canModeObject(o: SceneObj): o is BoxObj {
  return o.kind === 'box' && !o.locked && !o.projectorSource &&
    (o.role === 'screen' || !!o.led || !!o.projection || (o.role === 'set' && !o.trussMount))
}

export function showModeDraft(p: Project, mode: ShowMode) {
  const draft = structuredClone(p)
  for (const o of draft.objects) {
    const settings = mode.objects[o.id]
    if (!settings) continue
    if (!canModeObject(o)) throw new Error(o.name + ' is locked, mounted or no longer a supported mode object.')
    if (![...Object.values(settings.pos), ...Object.values(settings.rot)].every(Number.isFinite)) throw new Error('Enter finite positions and angles.')
    const heldScreen = !!(o.trussMount || o.led || o.projection)
    if (!heldScreen) { o.pos = { ...settings.pos }; o.rot = { ...settings.rot } }
    if (o.role === 'screen' || heldScreen || o.role === 'set') o.media = settings.media
  }
  return draft
}

export function sourceRows(p: Project) {
  return p.objects.flatMap((o) => {
    const flags: string[] = []
    const installed: string[] = []
    const record = p.showDay?.sources?.[o.id]
    const legacy = p.fieldWork?.sources?.[o.id]
    let origin = 'Project object'
    if (o.kind === 'fixture') {
      const fixture = p.fixtureTypes[o.typeId]
      origin = fixture?.gdtfPath ? 'Project GDTF profile' : 'Project fixture definition'
      if (fixture?.weightKg) installed.push(fixture.weightKg + ' kg fixture body')
      if ((o.powerW ?? fixture?.powerW) != null) installed.push((o.powerW ?? fixture?.powerW) + ' W maximum')
      const mode = fixture?.modes.find((mode) => mode.name === o.mode)
      if (mode) installed.push(o.mode + ' · ' + mode.footprint + ' DMX slots')
      if (!(fixture?.weightKg && fixture.weightKg > 0)) flags.push('Installed fixture weight missing')
      if (o.powerW == null && !(fixture?.powerW && fixture.powerW > 0)) flags.push('Maximum draw missing')
      if (!fixture?.modes.find((mode) => mode.name === o.mode)?.footprint) flags.push('Mode footprint missing')
      if (o.powerW != null) flags.push('Object power override')
    } else if (o.kind === 'box' && o.led) {
      const spec = ledBuild(o, elecOf(p.power))
      origin = o.equipmentSpec ? 'Pinned cabinet data' : 'Cabinet library'
      if (spec) installed.push(spec.panelKg.toFixed(1) + ' kg cabinets', spec.totalKg.toFixed(1) + ' kg total', spec.maxW + ' W maximum')
      if (!spec?.panelKg) flags.push('Cabinet weight missing')
      if (!spec?.maxW) flags.push('Maximum draw missing')
      if ([o.led.kg, o.led.maxW, o.led.avgW, o.led.panelW, o.led.panelH, o.led.customRig].some((entry) => entry != null)) flags.push('Cabinet or hardware override')
    } else if (o.kind === 'box' && o.projectorSource) {
      installed.push(o.weightKg + ' kg installed', (o.powerW ?? 'Unknown') + ' W maximum')
      if (!(o.weightKg > 0)) flags.push('Installed projector weight missing')
      if (!(o.powerW && o.powerW > 0)) flags.push('Maximum draw missing')
    } else if (o.kind === 'box' && o.projection) {
      const surface = projectionSurface(o.size, o.projection)
      const plan = projectionPlan(surface.width, surface.height, o.projection)
      origin = plan?.source ?? 'Project lens data'
      if (plan) installed.push(plan.selected.name, o.projection.distanceM + ' m throw', plan.near.toFixed(2) + '–' + plan.far.toFixed(2) + ' m lens range')
      else flags.push('Lens or throw data missing')
    } else if (o.kind === 'speaker' || o.kind === 'truss') {
      origin = o.equipmentSpec ? 'Pinned equipment data' : 'Equipment library'
      const spec = o.equipmentSpec
      if (spec?.kind === 'truss') installed.push(spec.truss.weightPerM + ' kg/m', spec.truss.allowMoment + ' kNm bending', spec.truss.allowShear + ' kN shear')
      if (spec?.kind === 'speaker') installed.push(spec.speaker.weightKg + ' kg per box')
      if (!spec) flags.push('Specification is not pinned')
      if (spec?.kind === 'truss' && (spec.truss.layoutOnly || !(spec.truss.allowMoment > 0 && spec.truss.allowShear > 0))) flags.push('Structural ratings missing')
      if (spec?.kind === 'speaker' && !spec.speaker.weightKg) flags.push('Cabinet weight missing')
    } else if (o.kind === 'hoist' && o.housePointId) {
      const point = housePoints(p).find((row) => row.point.id === o.housePointId)?.point
      if (point) installed.push(point.label, (point.heightM ?? 'Unknown') + ' m roof height', (point.maxKg ?? 'Unknown') + ' kg point limit')
      if (!point || !reviewedHousePoint(point)) flags.push('House point height or rating unconfirmed')
    } else if (!record && !legacy) return []
    const fingerprint = snapshotId('installed', [origin, installed, flags, o.equipmentSpec])
    const verified = record ? !!record.checked && record.fingerprint === fingerprint : !!legacy?.verified
    if (record?.checked && record.fingerprint !== fingerprint) flags.push('Installed values changed since review')
    else if (!verified) flags.push('Source awaiting review')
    return [{ id: o.id, name: o.name, origin, installed, fingerprint, verified, flags, record, legacy }]
  })
}
