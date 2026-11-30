import type { HoistObj, Project, SpeakerType } from '../lib/types'
import { analyse, stationOnTruss } from './analysis'
import { housePoints, reviewedHousePoint } from './houseRigging'
import { findHoist, findTruss, HOIST_TYPES } from '../library/builtin'
import { defaultRig, rigStack } from '../library/hardware'
import { isBeam } from './joints'
import { validateDraft } from './drafting'

export function roofOptions(p: Project, trussId: string, trim: number, hoistType: string, speakers: SpeakerType[]) {
  const t = p.objects.find((o) => o.id === trussId)
  if (t?.kind !== 'truss' || !isBeam(t) || Math.abs(t.rot.x) > .01 || Math.abs(t.rot.y) > .01 || findTruss(t.typeId).layoutOnly)
    throw new Error('Choose a horizontal truss with structural data.')
  if (!Number.isFinite(trim) || trim <= 0 || t.locked) throw new Error('Enter a positive trim for an unlocked truss.')
  if (!HOIST_TYPES.some((item) => item.id === hoistType && item.id !== 'tower-gs' && item.id !== 'deadhang'))
    throw new Error('Choose a chain motor or block.')
  const original = analyse(p, speakers)
  const already = p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && (o.supportTrussId === trussId || original.attached[o.id] === trussId))
    .sort((a, b) => stationOnTruss(t, a.pos).s - stationOnTruss(t, b.pos).s)
  if ((already.length !== 0 && already.length !== 2) || already.some((o) => o.locked || o.suspension !== 'direct' || o.directLoadId))
    throw new Error('This comparison needs an unsupported beam or exactly two unlocked direct motors. Existing bridles and towers need a separate review.')
  const existingIds = new Set(already.map((o) => o.id))
  const occupied = new Set(p.objects.flatMap((o) => o.kind === 'hoist' && !existingIds.has(o.id) && o.housePointId ? [o.housePointId] : []))
  const nearby = housePoints(p).map((anchor) => ({ ...anchor, ...stationOnTruss(t, anchor.world) }))
    .filter((anchor) => anchor.off <= .005 && anchor.s >= 0 && anchor.s <= t.length && !occupied.has(anchor.point.id))
  const incomplete = nearby.filter(({ point }) => !reviewedHousePoint(point))
  const eligible = nearby.filter(({ point }) => reviewedHousePoint(point)).sort((a, b) => a.s - b.s)
  const pairs = eligible.flatMap((a, i) => eligible.slice(i + 1).filter((b) => b.s - a.s >= .2).map((b) => ({ a, b })))
    .sort((u, v) => Math.abs(u.a.s - t.length / 6) + Math.abs(u.b.s - t.length * 5 / 6) - Math.abs(v.a.s - t.length / 6) - Math.abs(v.b.s - t.length * 5 / 6))
  const originalFindings = new Set(original.warnings.map((w) => w.id + ':' + w.text))
  const options = pairs.slice(0, 30).map(({ a, b }) => {
    const draft = structuredClone(p)
    const truss = draft.objects.find((o) => o.id === trussId)!
    truss.pos.z = trim
    const motorHeight = trim + findTruss(t.typeId).depth / 2
    const motors = [a, b].map((anchor, i): HoistObj => {
      const prev = already[i]
      let id = 'roof-option:' + trussId + ':' + i
      while (draft.objects.some((o) => o.id === id)) id += ':new'
      const pos = { ...anchor.world, z: motorHeight }
      const h: HoistObj = {
        ...(prev ?? { id, kind: 'hoist', layer: 'Rigging', name: t.name + ' · roof motor ' + (i + 1), rot: { x: 0, y: 0, z: 0 }, dynamicFactor: p.settings.defaultDynamicFactor }),
        pos, typeId: prev?.typeId ?? hoistType, hookHeight: anchor.world.z, suspension: 'direct', legs: [], supportTrussId: trussId,
        pointName: anchor.point.label, housePointId: anchor.point.id
      }
      h.rig = { ...(h.rig ?? defaultRig(h)), steelZ: anchor.world.z }
      h.hookHeight = rigStack(h)?.hookZ ?? anchor.world.z
      return h
    })
    draft.objects = [...draft.objects.filter((o) => !existingIds.has(o.id)), ...motors]
    const errors: string[] = []
    try { validateDraft(p, draft) } catch (e) { errors.push((e as Error).message) }
    const result = analyse(draft, speakers)
    const relevant = new Set([trussId, ...motors.map((o) => o.id)])
    const warnings = result.warnings.filter((w) => w.level !== 'info' && (relevant.has(w.id ?? '') || !originalFindings.has(w.id + ':' + w.text)))
    errors.push(...warnings.filter((w) => w.level === 'error').map((w) => w.text))
    const beam = result.trusses[trussId]
    if (!beam?.beam.ok) errors.push('Beam support check did not solve.')
    const picks = motors.map((h, i) => {
      const anchor = [a, b][i], load = result.hoists[h.id]
      return { name: anchor.point.label, pos: anchor.world, station: anchor.s, limit: anchor.point.maxKg!, motor: findHoist(h.typeId).name,
        chain: rigStack(h)?.chainOut ?? load.chainLength, reaction: load.loadKg, demand: load.designKg + load.buildingKg - load.loadKg }
    })
    return { id: a.point.id + ':' + b.point.id, draft, picks, utilisation: beam?.util ?? Infinity, errors: [...new Set(errors)], warnings: warnings.filter((w) => w.level === 'warn').map((w) => w.text) }
  }).sort((a, b) => a.errors.length - b.errors.length || a.utilisation - b.utilisation)
  return { incomplete, eligible: eligible.length, options, pairCount: pairs.length }
}
