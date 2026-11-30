import type { BoxObj, Project, SceneObj, TrussObj, Vec3 } from '../lib/types'
import { rotZ } from './analysis'
import { validateDraft } from './drafting'
import { chordLength } from './trussChords'
import { isBeam, trussAxis } from './joints'

export type LinkMode = 'offset' | 'centre' | 'edge' | 'width' | 'spread'
export interface LayoutLink {
  id: string; anchor: string; target: string; mode: LinkMode; offset: Vec3; yaw: number; edge?: -1 | 1; widthDelta?: number; rank: number
}
export interface LayoutEdit { pos: Vec3; yaw: number; width: number; depth?: number; height?: number; inset: number }

type LayoutAnchor = TrussObj | BoxObj
export function canAnchor(o: SceneObj): o is LayoutAnchor {
  return o.kind === 'box' ? o.role === 'deck' || o.role === 'set' || o.role === 'screen'
    : o.kind === 'truss' && isBeam(o)
}

const relative = (o: SceneObj, anchor: SceneObj) => rotZ({
  x: o.pos.x - anchor.pos.x, y: o.pos.y - anchor.pos.y, z: o.pos.z - anchor.pos.z
}, -anchor.rot.z)
const widthOf = (o: LayoutAnchor) => o.kind === 'box' ? o.size.x : o.length

export function createLinks(project: Project, anchorId: string, targets: string[], mode: LinkMode, id: () => string) {
  const anchor = project.objects.find((o) => o.id === anchorId)
  if (!anchor || !canAnchor(anchor)) throw new Error('Choose a stage, set piece, screen or straight truss.')
  const picked = project.objects.filter((o) => targets.includes(o.id) && o.id !== anchorId)
  if (!picked.length) throw new Error('Choose at least one follower.')
  const next = (project.layoutLinks ?? []).filter((link) => !picked.some((o) => o.id === link.target))
  for (const o of picked) {
    if (o.locked || o.kind === 'hoist') throw new Error('Unlock the followers and choose equipment other than hoists.')
    const ancestry = new Set<string>()
    let parent: string | undefined = anchorId
    while (parent) {
      if (parent === o.id || ancestry.has(parent)) throw new Error('These links would make a dependency loop.')
      ancestry.add(parent)
      const item: SceneObj | undefined = project.objects.find((entry) => entry.id === parent)
      parent = next.find((link) => link.target === parent)?.anchor ?? item?.trussMount?.trussId
    }
    if (mode === 'spread') {
      if (anchor.kind !== 'truss' || o.kind !== 'fixture' || o.trussMount?.trussId !== anchorId)
        throw new Error('Spread applies to fixtures mounted on the chosen straight truss.')
    } else if (o.trussMount || (o.kind === 'truss' && o.piece === 'cube')) {
      throw new Error('Mounted equipment follows its truss. Use Spread for fixture positions along a chord.')
    }
    if (mode === 'width' && (anchor.kind !== 'box' || o.kind !== 'truss' || !isBeam(o)))
      throw new Error('Width links require a stage, set piece or screen with a straight truss follower.')
    if ((mode === 'centre' || mode === 'edge') && anchor.kind !== 'box') throw new Error('Centre and edge links require a stage, set piece or screen.')
  }
  return [...next, ...picked.map((o): LayoutLink => {
    const offset = relative(o, anchor)
    const edge = offset.x < 0 ? -1 : 1
    if (mode === 'width' && o.kind === 'truss') {
      const axis = rotZ(trussAxis(o), -anchor.rot.z)
      offset.y += axis.y * o.length / 2
      offset.z += axis.z * o.length / 2
    }
    if (mode === 'edge') offset.x -= edge * widthOf(anchor) / 2
    const rank = o.trussMount?.station ?? offset.x
    const widthDelta = mode === 'width' && o.kind === 'truss' ? o.length - widthOf(anchor) : undefined
    return { id: id(), anchor: anchorId, target: o.id, mode, offset, edge, widthDelta, yaw: o.rot.z - anchor.rot.z, rank }
  })]
}

export function previewLinkedLayout(project: Project, anchorId: string, edit: LayoutEdit) {
  const p = structuredClone(project)
  const index = new Map(p.objects.map((o) => [o.id, o]))
  const anchor = index.get(anchorId)
  if (!anchor || !canAnchor(anchor) || anchor.locked || anchor.trussMount) throw new Error('Choose an unlocked, independent anchor.')
  if (![...Object.values(edit.pos), edit.yaw, edit.width, edit.depth ?? 1, edit.height ?? 1, edit.inset].every(Number.isFinite) ||
    edit.width <= 0 || (edit.depth ?? 1) <= 0 || (edit.height ?? 1) <= 0 || edit.inset < 0) throw new Error('Enter valid dimensions, position and end inset.')
  anchor.pos = { ...edit.pos }
  anchor.rot.z = edit.yaw
  if (anchor.kind === 'box') anchor.size = { x: edit.width, y: edit.depth ?? anchor.size.y, z: edit.height ?? anchor.size.z }
  else anchor.length = edit.width

  const links = p.layoutLinks ?? []
  const visited = new Set<string>()
  const follow = (parent: LayoutAnchor) => {
    if (visited.has(parent.id)) throw new Error('There is a loop in these layout links.')
    visited.add(parent.id)
    const entries = links.filter((link) => link.anchor === parent.id)
    const groups = new Map<string, { link: LayoutLink; target: SceneObj }[]>()
    for (const link of entries) {
      const target = index.get(link.target)
      if (!target) continue
      if (target.locked) throw new Error(target.name + ' is locked.')
      if (link.mode === 'spread') {
        if (parent.kind !== 'truss' || !target.trussMount || target.trussMount.trussId !== parent.id) throw new Error('The fixture mount changed. Recreate its spread link.')
        const key = target.trussMount.chord
        const members = groups.get(key) ?? []
        members.push({ link, target }); groups.set(key, members)
        continue
      }
      if (target.trussMount) throw new Error(target.name + ' is now mounted to a truss. Remove its layout link first.')
      const x = link.mode === 'centre' || link.mode === 'width' ? 0 : link.mode === 'edge' ? link.offset.x + (link.edge ?? 1) * widthOf(parent) / 2 : link.offset.x
      const relative = rotZ({ ...link.offset, x }, parent.rot.z)
      target.pos = { x: parent.pos.x + relative.x, y: parent.pos.y + relative.y, z: parent.pos.z + relative.z }
      target.rot.z = parent.rot.z + link.yaw
      if (link.mode === 'width') {
        if (target.kind !== 'truss' || !isBeam(target)) throw new Error('The linked truss is no longer straight and horizontal.')
        const length = widthOf(parent) + (link.widthDelta ?? 0)
        if (length <= 0) throw new Error(target.name + ' would have no usable length.')
        const axis = trussAxis(target)
        target.pos = {
          x: target.pos.x - axis.x * length / 2,
          y: target.pos.y - axis.y * length / 2,
          z: target.pos.z - axis.z * length / 2
        }
        target.length = length
      }
      if (canAnchor(target)) follow(target)
    }
    if (parent.kind === 'truss') for (const group of groups.values()) {
      const length = chordLength(parent)
      if (edit.inset * 2 >= length) throw new Error('End insets leave no usable truss length.')
      group.sort((a, b) => a.link.rank - b.link.rank).forEach(({ target }, i) => {
        target.trussMount!.station = group.length === 1 ? length / 2 : edit.inset + i / (group.length - 1) * (length - 2 * edit.inset)
      })
    }
  }
  follow(anchor)
  for (const o of p.objects) {
    if (!o.trussMount || !visited.has(o.trussMount.trussId)) continue
    const beam = index.get(o.trussMount.trussId)
    if (beam?.kind === 'truss' && o.trussMount.station > chordLength(beam) + .0005)
      throw new Error(o.name + ' is beyond the new truss end. Move it or include it in a spread link.')
  }
  validateDraft(project, p)
  const original = new Map(project.objects.map((o) => [o.id, o]))
  for (const o of p.objects) {
    const prev = original.get(o.id)
    if (prev?.locked && o.trussMount && visited.has(o.trussMount.trussId) &&
      (o.pos.x !== prev.pos.x || o.pos.y !== prev.pos.y || o.pos.z !== prev.pos.z))
      throw new Error(o.name + ' is locked and would move with its truss.')
  }
  return p
}
