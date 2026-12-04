import type { Analysis } from './analysis'
import type { Project, SceneObj } from '../lib/types'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { elecOf, ledBuild } from './led'
import { chordDescription } from './trussChords'

export interface LoadPathNode {
  id: string
  objectId?: string
  title: string
  detail?: string
  issue?: string
}
export interface ConnectionReview {
  name: string
  date: string
  reviewer: string
  notes: string
  snapshot: ReturnType<typeof connectionSnapshot>
}

const kg = (value: number) => value.toFixed(2) + ' kg'

export function loadPaths(project: Project, analysis: Analysis, start: string): LoadPathNode[][] {
  const objects = new Map(project.objects.map((o) => [o.id, o]))
  const points = new Map(housePoints(project).map((entry) => [entry.point.id, entry]))
  const bySource = new Map<string, Set<string>>()
  const addSupport = (load: string, support: string) => {
    const supports = bySource.get(load) ?? new Set<string>()
    supports.add(support)
    bySource.set(load, supports)
  }
  for (const truss of Object.values(analysis.trusses)) {
    for (const load of truss.loads) addSupport(load.id, truss.id)
    for (const support of truss.supports ?? []) addSupport(truss.id, support.id)
  }
  for (const hoist of Object.values(analysis.hoists)) for (const source of hoist.sources) addSupport(source.from, hoist.id)
  for (const [id, tower] of Object.entries(analysis.towers)) for (const source of tower.sources) addSupport(source.from, id)
  const terminal = (id: string, title: string, issue?: string): LoadPathNode => ({ id, title, issue })
  let budget = 160
  const visit = (id: string, before: Set<string>, path: LoadPathNode[], from?: string): LoadPathNode[][] => {
    if (budget-- <= 0) return []
    const o = objects.get(id)
    if (!o) return [[...path, terminal(id, id.startsWith('Direct ') ? id : 'Unresolved connection',
      id.startsWith('Direct ') ? 'Verify the individual anchor and bracket.' : 'A support reference could not be resolved.')]]
    if (before.has(id) || path.length >= 20) return [[...path, terminal(id, 'Load path needs review', 'The model contains a loop or an unusually deep chain of connections.')]]
    const seen = new Set(before).add(id)
    const t = analysis.trusses[id], h = analysis.hoists[id], tower = analysis.towers[id]
    const loads = t?.loads.filter((row) => row.id === from)
    const reaction = h?.sources.find((row) => row.from === from)
    const details = [
      chordDescription(project, o),
      o.trussMount ? 'Fixing: ' + (o.trussMount.fixing ?? 'clamp') : '',
      loads?.length ? 'Incoming modelled load ' + kg(loads.reduce((sum, row) => sum + row.kg, 0)) : '',
      reaction ? 'Incoming modelled load ' + kg(reaction.kg) : '',
      h ? 'Total hook design load ' + kg(h.designKg) : ''
    ].filter(Boolean)
    const issue = analysis.warnings.find((w) => w.id === id && w.level === 'error')?.text
    const route = [...path, { id, objectId: id, title: o.name, detail: details.join(' · '), issue }]
    const direct = analysis.directMounts?.[id]
    if (direct && !h && !t) return [[...route, terminal('direct:' + id,
      'Direct ' + direct.surface + ' mount' + (direct.reference ? ' · ' + direct.reference : ''),
      direct.limitKg ? undefined : 'Confirm the allowable vertical load.')]]
    if (o.kind === 'hoist') {
      if (o.suspension === 'ground') return [[...route, terminal('floor', 'Floor')]]
      if (o.housePointId) {
        const anchor = points.get(o.housePointId)
        return [[...route, {
          id: o.housePointId, title: anchor?.point.label ?? 'Missing venue point',
          detail: anchor && reviewedHousePoint(anchor.point) ? 'Recorded limit ' + kg(anchor.point.maxKg!) : undefined,
          issue: !anchor || !reviewedHousePoint(anchor.point) ? 'Confirm the venue point and load limit.' : undefined
        }]]
      }
      if (o.legs.length && h?.bridle) return o.legs.map((leg, i) => [...route, {
        id: id + ':leg:' + i, title: leg.anchorName || 'Bridle leg ' + (i + 1),
        detail: h.bridle?.legs[i] ? 'Modelled tension ' + kg(h.bridle.legs[i].tensionKg) + ' · leg WLL ' + kg(leg.wllKg) : undefined,
        issue: 'Verify the anchor and its capacity.'
      }])
      return [[...route, terminal('roof:' + id, direct ? 'Direct ' + direct.surface + ' mount' : 'Unassigned roof point',
        direct?.limitKg ? undefined : 'Confirm the building attachment and its limit.')]]
    }
    if (tower) return [[...route, terminal('floor', 'Floor', (analysis.warnings.some((w) => w.id === id && w.text.includes('does not reach the floor'))) ? 'Confirm the base support.' : undefined)]]
    const supports = [...(bySource.get(id) ?? [])].filter((member) => member !== id)
    if (!supports.length && !t) for (const member of analysis.attached[id]?.split(', ') ?? []) {
      if (objects.has(member) && member !== id) supports.push(member)
    }
    if (supports.length) return supports.flatMap((support) => visit(support, seen, route, id))
    if (analysis.attached[id] === 'floor') return [[...route, terminal('floor', 'Floor')]]
    return [[...route, terminal('unknown:' + id, 'No modelled support', 'Identify and verify the supporting connection.')]]
  }
  return objects.has(start) ? visit(start, new Set(), []) : []
}

/** Save only inputs and modelled results that matter to the recorded connection. */
export function connectionSnapshot(project: Project, analysis: Analysis, id: string) {
  const paths = loadPaths(project, analysis, id)
  const ids = new Set(paths.flatMap((path) => path.map((node) => node.id)))
  const objects = project.objects.filter((o) => ids.has(o.id)).sort((a, b) => a.id.localeCompare(b.id))
  const rounded = (n: number) => Math.round(n * 1000) / 1000
  const v = (point: SceneObj['pos']) => [point.x, point.y, point.z].map(rounded)
  const anchors = housePoints(project).filter(({ point }) => ids.has(point.id)).sort((a, b) => a.point.id.localeCompare(b.point.id))
  const couplers = (project.trussCouplers ?? []).filter((c) => ids.has(c.a.trussId) || (c.b && ids.has(c.b.trussId))).sort((a, b) => a.id.localeCompare(b.id))
  const jointObjects = new Set(couplers.flatMap((c) => c.b ? [c.a.trussId, c.b.trussId] : [c.a.trussId]))
  const jointGeometry = project.objects.filter((o) => jointObjects.has(o.id)).sort((a, b) => a.id.localeCompare(b.id))
  return {
    support: JSON.stringify(paths.map((path) => path.map((node) => node.id).join('/')).sort()),
    geometry: JSON.stringify([...objects, ...jointGeometry.filter((o) => !ids.has(o.id))]
      .map((o) => [o.id, v(o.pos), v(o.rot), o.kind === 'truss' ? [o.length, o.ringDiameter] : o.kind === 'box' ? v(o.size) : undefined])),
    hardware: JSON.stringify([objects.map((o) => [o.id, o.trussMount, o.directMount, 'typeId' in o ? o.typeId : undefined,
      o.kind === 'hoist' ? [o.suspension, o.rig, o.hookHeight, o.apexZ, o.legs] : undefined]), couplers,
      anchors.map(({ point, world }) => [point.id, v(world), point.maxKg, reviewedHousePoint(point)])]),
    loads: JSON.stringify(objects.map((o) => {
      const truss = analysis.trusses[o.id], hoist = analysis.hoists[o.id], direct = analysis.directMounts?.[o.id]
      return [o.id, truss && [rounded(truss.selfKg), ...truss.loads.map((l) => [l.id, rounded(l.s), rounded(l.kg)]).sort()],
        hoist && [rounded(hoist.designKg), rounded(hoist.buildingKg)], direct && rounded(direct.kg),
        o.kind === 'box' ? (o.led ? ledBuild(o, elecOf(project.power))?.totalKg : o.weightKg) : o.kind === 'fixture' ? [project.fixtureTypes[o.typeId]?.weightKg, o.clampKg, project.settings.cableKgPerFixture]
          : o.kind === 'speaker' ? [o.count, o.bumperKg, o.splays, o.pickMode] : undefined]
    }))
  }
}

export function reviewChanges(project: Project, analysis: Analysis, id: string, review: ConnectionReview) {
  if (!project.objects.some((o) => o.id === id)) return ['Object removed']
  const current = connectionSnapshot(project, analysis, id)
  return ([
    ['support', 'Support path'], ['geometry', 'Position, angle or span'], ['hardware', 'Hardware or anchor'], ['loads', 'Applied load']
  ] as const).flatMap(([key, title]) => current[key] === review.snapshot?.[key] ? [] : [title])
}
