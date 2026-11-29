import type { HouseRigPoint, Project, SceneObj, Underlay } from '../lib/types'
import type { HouseCircuit } from './power'
import { same } from './showOperations'
import { blockedFixture } from './fixtureClearance'
import { checkPatch } from './patchcheck'
import { syncChordMounts } from './trussChords'

type Point = { drawing: Underlay; point: HouseRigPoint }
type MergeValue = SceneObj | Point | HouseCircuit
export interface MergeRow {
  id: string
  name: string
  group: 'Lighting' | 'Audio' | 'Rigging' | 'Video' | 'Venue' | 'Power'
  kind: 'object' | 'point' | 'circuit'
  before?: MergeValue
  incoming?: MergeValue
  conflict: boolean
}

export function readProject(text: string): Project {
  const p = JSON.parse(text) as Project
  const vector = (v: unknown) => !!v && typeof v === 'object' && ['x', 'y', 'z'].every((key) =>
    Number.isFinite((v as Record<string, unknown>)[key]))
  if (p?.format !== 'openrig-project' || !Array.isArray(p.objects) || !Array.isArray(p.underlays) ||
      !Array.isArray(p.layers) || !p.fixtureTypes || !p.settings || !p.titleBlock ||
      !p.objects.every((o) => typeof o?.id === 'string' && typeof o.name === 'string' &&
        ['fixture', 'box', 'speaker', 'truss', 'hoist', 'focus'].includes(o.kind) && vector(o.pos) && vector(o.rot)) ||
      new Set(p.objects.map((o) => o.id)).size !== p.objects.length) throw new Error('Choose a valid OpenRig project file.')
  return p
}

function items(project: Project) {
  const values = new Map<string, Pick<MergeRow, 'name' | 'group' | 'kind'> & { value: MergeValue }>()
  for (const object of project.objects) {
    const group = object.kind === 'fixture' || object.kind === 'focus' ? 'Lighting' : object.kind === 'speaker' ? 'Audio'
      : object.kind === 'truss' || object.kind === 'hoist' ? 'Rigging' : object.led || object.projection ? 'Video' : 'Venue'
    values.set('object:' + object.id, { name: object.name, group, kind: 'object', value: object })
  }
  for (const drawing of project.underlays) for (const point of drawing.rigPoints ?? [])
    values.set('point:' + drawing.id + ':' + point.id, { name: point.label, group: 'Rigging', kind: 'point', value: { drawing, point } })
  for (const circuit of project.power?.house ?? [])
    values.set('circuit:' + circuit.name, { name: circuit.name, group: 'Power', kind: 'circuit', value: circuit })
  return values
}

const relevant = (value?: MergeValue) => value && 'point' in value ? value.point : value

export function compareProjects(local: Project, other: Project, base?: Project): MergeRow[] {
  const here = items(local), there = items(other), original = base && items(base)
  return [...new Set([...here.keys(), ...there.keys()])].flatMap((id) => {
    const a = here.get(id), b = there.get(id), prev = original?.get(id)
    if (same(relevant(a?.value), relevant(b?.value))) return []
    if (base && same(relevant(b?.value), relevant(prev?.value))) return []
    const info = (b ?? a)!
    return [{ id, name: info.name, group: info.group, kind: info.kind,
      before: a?.value, incoming: b?.value, conflict: base ? !same(relevant(a?.value), relevant(prev?.value)) : !!a }]
  })
}

export function mergedProject(local: Project, other: Project, rows: MergeRow[]) {
  const draft = structuredClone(local)
  for (const { kind, before, incoming } of rows) {
    if (kind === 'object') {
      const a = before as SceneObj | undefined, b = incoming as SceneObj | undefined
      if (a?.locked) throw new Error(a.name + ' is locked.')
      if (b?.kind === 'fixture') {
        const type = other.fixtureTypes[b.typeId]
        if (type && draft.fixtureTypes[type.id] && !same(type, draft.fixtureTypes[type.id]))
          throw new Error('Resolve the differing fixture profile before merging ' + b.name + '.')
        if (type) draft.fixtureTypes[type.id] = type
        if (!draft.fixtureTypes[b.typeId]) throw new Error('Missing fixture profile for ' + b.name + '.')
      }
      if (b && !draft.layers.some((layer) => layer.name === b.layer))
        draft.layers.push(structuredClone(other.layers.find((layer) => layer.name === b.layer) ?? { name: b.layer, visible: true, color: '#8294a8' }))
      const index = draft.objects.findIndex((o) => o.id === (a ?? b)?.id)
      if (b && index >= 0) draft.objects[index] = structuredClone(b)
      else if (b) draft.objects.push(structuredClone(b))
      else if (index >= 0) draft.objects.splice(index, 1)
    } else if (kind === 'point') {
      const a = before as Point | undefined, b = incoming as Point | undefined
      const source = (a ?? b)!
      let drawing = draft.underlays.find((u) => u.id === source.drawing.id)
      if (!drawing) {
        drawing = { ...structuredClone(source.drawing), rigPoints: [] }
        draft.underlays.push(drawing)
      }
      drawing.rigPoints = (drawing.rigPoints ?? []).filter((point) => point.id !== source.point.id)
      if (b) drawing.rigPoints.push(structuredClone(b.point))
    } else {
      const source = (incoming ?? before) as HouseCircuit
      draft.power = { ...draft.power, house: (draft.power?.house ?? []).filter((item) => item.name !== source.name) }
      if (incoming) draft.power.house!.push(structuredClone(incoming as HouseCircuit))
    }
  }
  syncChordMounts(draft)
  const old = new Set(checkPatch(local).issues.filter((i) => i.level === 'error').map((i) => i.text))
  const added = checkPatch(draft).issues.find((i) => i.level === 'error' && !old.has(i.text))
  if (added) throw new Error(added.text)
  for (const row of rows) {
    const object = row.kind === 'object' && draft.objects.find((o) => o.id === (row.incoming as SceneObj | undefined)?.id)
    if (object && object.kind === 'fixture' && blockedFixture(draft, object) && !local.objects.some((o) => o.id === object.id && same(o, object)))
      throw new Error(object.name + ' would interfere with another fixture.')
  }
  return draft
}
