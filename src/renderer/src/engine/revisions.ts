import { circuitNames, planPower } from './power'
import type { Project, Vec3 } from '../lib/types'

interface RevisionObject { id: string; name: string; rig: string; patch: string; position?: Vec3; rotation?: Vec3; department?: string; circuit?: string }
export interface ShowRevision { id: string; name: string; date: string; objects: RevisionObject[] }

function describe(project: Project): RevisionObject[] {
  const circuits = circuitNames(planPower(project))
  return project.objects.map((object) => {
    const { id, name } = object
    const record: Record<string, unknown> = { ...object }
    // Artwork itself and patch fields are compared outside the rig description.
    for (const field of ['id', 'name', 'universe', 'address', 'fid', 'mode', 'image', 'media', 'locked', 'pos', 'rot']) delete record[field]
    const patch = object.kind === 'fixture'
      ? object.fid + ' · ' + object.mode + ' · ' + (object.address ? object.universe + '.' + object.address : 'unpatched')
      : ''
    const department = object.kind === 'fixture' ? 'Lighting' : object.kind === 'speaker' ? 'Audio'
      : object.kind === 'hoist' || object.kind === 'truss' ? 'Rigging'
        : object.kind === 'box' && (object.led || object.projection) ? 'Video' : 'Venue'
    return { id, name, department, circuit: circuits[id], rig: JSON.stringify(record), patch, position: object.pos && { ...object.pos }, rotation: object.rot && { ...object.rot } }
  })
}

export function takeRevision(project: Project, id: string, name: string): ShowRevision {
  return { id, name, date: new Date().toISOString(), objects: describe(project) }
}

export function compareRevision(revision: ShowRevision, project: Project) {
  const previous = new Map(revision.objects.map((o) => [o.id, o]))
  const current = new Map(describe(project).map((o) => [o.id, o]))
  return [...new Set([...previous.keys(), ...current.keys()])].flatMap((id) => {
    const before = previous.get(id)
    const after = current.get(id)
    const changes = []
    if (!before) changes.push('Added')
    else if (!after) changes.push('Removed')
    else {
      if (before.name !== after.name) changes.push('Renamed from ' + before.name)
      if (before.position && after.position && JSON.stringify(before.position) !== JSON.stringify(after.position)) {
        const delta = (['x', 'y', 'z'] as const).map((axis) => axis.toUpperCase() + ' ' + Math.round((after.position![axis] - before.position![axis]) * 1000))
        changes.push('Moved ' + delta.join(', ') + ' mm')
      }
      if (before.rotation && after.rotation && JSON.stringify(before.rotation) !== JSON.stringify(after.rotation)) changes.push('Rotation changed')
      if (before.rig !== after.rig) changes.push('Layout or equipment changed')
      if ('department' in before && before.circuit !== after.circuit) changes.push('Circuit ' + (before.circuit ?? 'unassigned') + ' → ' + (after.circuit ?? 'unassigned'))
      if (before.patch !== after.patch) changes.push('Patch ' + before.patch + ' → ' + after.patch)
    }
    return changes.length ? [{ id, name: (after ?? before)!.name, current: !!after, department: (after ?? before)?.department, previous: before?.position, changes }] : []
  })
}
