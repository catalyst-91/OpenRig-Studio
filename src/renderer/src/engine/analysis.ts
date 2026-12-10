import { reviewChanges } from './loadPaths'
import { structuralCoupler, inspectCoupler } from './rigHardwareSelection'
import { checkChart, type ChartCheck } from './loadChart'
import { floatingProjectors } from './rigSuggestions'
import { detectConflicts } from './conflicts'
import { chordPosition, chordLength, hasRingFrameData, mountStation, ringCentreline, trussChords } from './trussChords'
import { ledCanvasIndex } from './ledCanvas'
import { fixtureConflicts } from './fixtureClearance'
import { SCREEN_ATTACHMENTS } from './projectionMount'
import { housePoints, reviewedHousePoint } from './houseRigging'
import type { FixtureType, HoistObj, Project, SceneObj, SpeakerArrayObj, SpeakerType, TrussObj, Vec3 } from '../lib/types'
import { findHoist, findSpeaker, findTruss } from '../library/builtin'
import { aluminiumEI, solveBeam, type BeamResult } from './beam'
import { weatherChecks } from './weather'
import { rad, solveBridle, type BridleResult } from './rigmath'
import { rigStack } from '../library/hardware'
import { ledBuild, elecOf } from './led'
import { findWinch, winches } from './kinetics'
import { isBeam, isCube, isVertical, cubeKg, trussAxis, trussEnds3 } from './joints'

// ---------- frames ----------
export function rotZ(v: Vec3, deg: number): Vec3 {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg))
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z }
}
export function trussEnds(t: TrussObj): [Vec3, Vec3] {
  return trussEnds3(t)
}
/** Project plan point onto a truss; returns station s (m) and plan offset. */
/** The truss a point load hangs from: within 0.4 m on plan and about the truss's depth in height. */
export function winchTruss(trusses: TrussObj[], pos: Vec3): { t: TrussObj; s: number } | undefined {
  let best: { t: TrussObj; s: number; off: number } | undefined
  for (const t of trusses) {
    if (t.directMount || isVertical(t)) continue
    const st = stationOnTruss(t, pos), tt = findTruss(t.typeId)
    if (st.off < PLAN_TOL && st.s > -0.1 && st.s < t.length + 0.1 && Math.abs(st.dz) < tt.depth / 2 + 0.6 && (!best || st.off < best.off)) best = { t, s: Math.max(0, Math.min(t.length, st.s)), off: st.off }
  }
  return best && { t: best.t, s: best.s }
}

export function stationOnTruss(t: TrussObj, p: Vec3) {
  const [start] = trussEnds(t)
  const axis = trussAxis(t)
  const dx = p.x - start.x, dy = p.y - start.y
  const plan = axis.x ** 2 + axis.y ** 2
  const s = plan > 1e-8 ? (dx * axis.x + dy * axis.y) / plan : 0
  return { s, off: Math.hypot(dx - s * axis.x, dy - s * axis.y), dz: p.z - start.z - s * axis.z }
}

// ---------- speaker arrays ----------
export interface ArrayElement {
  top: Vec3 // top-front hinge, array local (front = -Y)
  angle: number // downtilt deg
  cog: Vec3
  type: SpeakerType
}
export function arrayGeometry(a: SpeakerArrayObj, user: SpeakerType[] = []) {
  const t = findSpeaker(a.typeId, user)
  const bid = a.bumperId ?? t.bumperId
  const bumper = bid ? findSpeaker(bid, user) : undefined
  const bumperH = bumper ? bumper.dims.h : 0.1
  const els: ArrayElement[] = []
  let p: Vec3 = { x: 0, y: -t.dims.d / 2, z: -bumperH }
  let angle = a.siteAngle
  for (let i = 0; i < a.count; i++) {
    if (i > 0) angle += t.minSplay === t.maxSplay ? (t.minSplay ?? a.splays[i - 1] ?? 0) : (a.splays[i - 1] ?? 0)
    const c = Math.cos(rad(angle)), s = Math.sin(rad(angle))
    const rx = (v: Vec3): Vec3 => ({ x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c })
    const cogL = rx({ x: 0, y: t.dims.d / 2, z: -t.dims.h / 2 })
    els.push({ top: p, angle, cog: { x: p.x + cogL.x, y: p.y + cogL.y, z: p.z + cogL.z }, type: t })
    const down = rx({ x: 0, y: 0, z: -t.dims.h })
    p = { x: p.x + down.x, y: p.y + down.y, z: p.z + down.z }
  }
  const boxKg = t.weightKg * a.count
  const totalKg = boxKg + a.bumperKg
  const cogY = (els.reduce((s, e) => s + e.cog.y * t.weightKg, 0) + 0 * a.bumperKg) / Math.max(totalKg, 1e-9)
  const bottomZ = p.z
  let front = totalKg, rear = 0
  if (a.pickMode === 'front-rear' && a.pickSpacing > 0) {
    const [yf, yr] = arrayPickOffsets(a)
    front = (totalKg * (yr - cogY)) / a.pickSpacing
    rear = (totalKg * (cogY - yf)) / a.pickSpacing
  }
  return { els, totalKg, cogY, front, rear, bottomZ, type: t, bumper }
}

/** Frame limits from the speaker database: element count, stack height, splay range and frame WLL. */
export function arrayRigChecks(a: SpeakerArrayObj, g: ReturnType<typeof arrayGeometry>): { level: 'error' | 'warn' | 'info'; text: string }[] {
  const out: { level: 'error' | 'warn' | 'info'; text: string }[] = []
  const r = g.bumper?.rig
  const fname = g.bumper ? `${g.bumper.model}` : 'frame'
  if (!a.stack && a.pickMode === 'front-rear' && !(a.pickSpacing > 0))
    out.push({ level: 'error', text: `${a.name}: front and rear motor positions must be distinct.` })
  if (!a.stack && a.framePickHoles?.length && arrayPickOffsets(a).some((offset) => !a.framePickHoles!.some((hole) => Math.abs(hole - offset) < 0.0005)))
    out.push({ level: 'warn', text: `${a.name}: a motor position does not match an entered frame hole.` })
  if (!a.stack && a.pickMode === 'single' && Math.abs(g.cogY - (a.pickOffset ?? 0)) > 0.005)
    out.push({ level: 'warn', text: `${a.name}: single motor is ${Math.round(Math.abs(g.cogY - (a.pickOffset ?? 0)) * 1000)} mm from estimated balance; verify the resulting trim in the manufacturer’s software.` })
  if (r && !a.stack) {
    const max = Math.min(a.bumperExt && r.maxBoxesExt ? r.maxBoxesExt : r.maxBoxes, g.type.maxFlownElements ?? Infinity)
    if (a.count > max) out.push({ level: 'error', text: `${a.name}: ${a.count} × ${g.type.model} exceeds the ${fname} limit of ${max}${!a.bumperExt && r.maxBoxesExt ? ` (${r.maxBoxesExt} with ${r.extName ?? 'extension'})` : ''}.` })
    if (r.wllKg && g.totalKg > r.wllKg) out.push({ level: 'error', text: `${a.name}: ${g.totalKg.toFixed(0)} kg is over the ${fname} WLL of ${r.wllKg} kg.` })
    if (r.picks === 1 && a.pickMode === 'front-rear') out.push({ level: 'error', text: `${a.name}: ${fname} is listed as a single-point frame. Verify a manufacturer-approved dual-motor configuration before using these picks.` })
  }
  if (r && a.stack && r.stackMax && a.count > r.stackMax) out.push({ level: 'error', text: `${a.name}: ${a.count} boxes ground-stacked; ${fname} allows ${r.stackMax}.` })
  if (g.type.maxSplay != null && a.splays.some((x) => x > (g.type.maxSplay ?? 99) + 1e-6)) out.push({ level: 'error', text: `${a.name}: a splay angle is beyond ${g.type.model}'s ${g.type.maxSplay}° maximum.` })
  return out
}

/** Pick-centre offset (m) that puts the centre of gravity midway between the picks, to the nearest 5 mm. */
export function balancedPickOffset(a: SpeakerArrayObj, user: SpeakerType[] = []): number {
  const g = arrayGeometry({ ...a, pickOffset: 0 }, user)
  return Math.round(g.cogY / 0.005) * 0.005
}

/** Fore/aft positions in the horizontal frame plane. Negative values are downstage. */
export function arrayPickOffsets(a: SpeakerArrayObj): number[] {
  const centre = a.pickOffset ?? 0
  return a.pickMode === 'single' ? [centre] : [centre - a.pickSpacing / 2, centre + a.pickSpacing / 2]
}

/** Planning suggestion from user-entered frame holes only. Dual picks must bracket the estimated CoG. */
export function suggestFramePicks(holes: number[], cogY: number, mode: SpeakerArrayObj['pickMode']): number[] {
  const sorted = [...new Set(holes.filter(Number.isFinite))].sort((a, b) => a - b)
  if (mode === 'single') {
    const nearest = sorted.reduce<number | undefined>((best, hole) =>
      best === undefined || Math.abs(hole - cogY) < Math.abs(best - cogY) ? hole : best, undefined)
    return nearest === undefined ? [] : [nearest]
  }
  const front = sorted[0]
  const rear = sorted.at(-1)
  return front !== undefined && rear !== undefined && front < cogY && cogY < rear ? [front, rear] : []
}

export function arrayPickPoints(a: SpeakerArrayObj): Vec3[] {
  return arrayPickOffsets(a).map((offset) => {
    const local = rotZ({ x: 0, y: offset, z: 0 }, a.rot.z)
    return { x: a.pos.x + local.x, y: a.pos.y + local.y, z: a.pos.z }
  })
}

// ---------- full analysis ----------
export type RatingBasis = 'project' | 'chart' | 'indicative' | 'none'
export const BASIS_LABEL: Record<RatingBasis, string> = { project: 'Your rating', chart: 'Manufacturer table', indicative: 'Indicative rating', none: 'No rating' }
/** Use of a truss as text, never a bare percentage when the strength is unknown or only indicative. */
export const ratingText = (r: TrussResult) => r.basis === 'none' ? 'Not rated' : `${Math.round(r.util * 100)}%${r.basis === 'indicative' ? ' indicative' : ''}`
export interface TrussResult {
  id: string
  beam: BeamResult
  utilMoment: number
  utilShear: number
  utilDefl: number
  util: number
  /** where the strength figure comes from; 'none' means util only covers deflection */
  basis: RatingBasis
  chart?: ChartCheck
  loads: { id: string; s: number; kg: number; label: string }[]
  supports: { s: number; id: string }[]
  selfKg: number
}
export interface HoistResult {
  id: string
  loadKg: number // on the hook
  designKg: number // × dynamic factor
  capacityKg: number
  util: number
  buildingKg: number // to the rig point(s), incl. body + chain
  chainLength: number
  bridle?: BridleResult
  sources: { from: string; kg: number }[]
}
export interface UnsupportedPick { pos: Vec3; kg: number }

export interface Analysis {
  ringLoads?: Record<string, { loads: TrussResult['loads']; supports: TrussResult['supports'] }>
  uprightLoads?: Record<string, TrussResult['loads']>
  directMounts?: Record<string, { surface: 'ceiling' | 'wall'; kg: number; limitKg?: number; reference?: string }>
  standalonePicks: Record<string, UnsupportedPick[]>
  trusses: Record<string, TrussResult>
  hoists: Record<string, HoistResult>
  attached: Record<string, string> // object id -> what it hangs from
  warnings: { id?: string; level: 'error' | 'warn' | 'info'; text: string; code?: 'connection-review' }[]
  towers: Record<string, { loadKg: number; selfKg: number; sources: { from: string; kg: number }[] }>
  totals: { flownKg: number; groundKg: number; fixtures: number; powerW: number; hoists: number }
}

const PLAN_TOL = 0.4

export function analyse(p: Project, userSpeakers: SpeakerType[] = [], fixtureTypes: Record<string, FixtureType> = p.fixtureTypes): Analysis {
  const warnings: Analysis['warnings'] = []
  for (const connection of p.trussCouplers ?? []) {
    const check = inspectCoupler(p, connection)
    const label = check.first?.name ?? connection.a.trussId
    for (const issue of check.issues) warnings.push({ id: connection.a.trussId, level: 'error', text: label + ' · ' + check.model.name + ': ' + issue })
    if (!structuralCoupler(p, connection)) warnings.push({ id: connection.a.trussId, level: 'warn', text: label + ' · ' + check.model.name + ': no verified vertical transfer model is assigned.' })
  }
  const attached: Record<string, string> = {}
  const missingPicks = new Map<string, UnsupportedPick[]>()
  const nearTruss = new Set<string>()
  const frameSupported = new Set<string>()
  const ringLoads: NonNullable<Analysis['ringLoads']> = {}
  const uprightLoads: Record<string, TrussResult['loads']> = {}
  const allTruss = p.objects.filter((o): o is TrussObj => o.kind === 'truss')
  for (const t of allTruss) {
    if (t.piece === 'ring') {
      if (hasRingFrameData(t) && !t.directMount && !t.ballastFor) ringLoads[t.id] = { loads: [], supports: [] }
      else warnings.push({ id: t.id, level: 'error', text: `${t.name}: curved member load path is excluded until ring-specific strength and stiffness data is entered.` })
    }
    else if (!t.piece && (isVertical(t) || t.ballastFor) && findTruss(t.typeId).layoutOnly && !(t.structural?.reference.trim() && t.structural.momentKNm > 0 && t.structural.shearKN > 0))
      warnings.push({ id: t.id, level: 'error', text: `${t.name}: member loads included. Enter the applicable structural ratings and restraint reference before using the result.` })
  }
  const trusses = allTruss.filter((t) => !t.piece && !isVertical(t) && !t.ballastFor) // outriggers lie on the floor // spans analysed as beams; towers & cubes handled below
  const hoists = p.objects.filter((o): o is HoistObj => o.kind === 'hoist')
  const trussLoads: Record<string, TrussResult['loads']> = Object.fromEntries(trusses.map((t) => [t.id, []]))
  const trussSupports: Record<string, { s: number; id: string }[]> = Object.fromEntries(trusses.map((t) => [t.id, []]))
  const houseAnchors = new Map(housePoints(p).map((anchor) => [anchor.point.id, anchor]))
  const houseUse = new Map<string, number>()
  for (const h of hoists) if (h.housePointId) houseUse.set(h.housePointId, (houseUse.get(h.housePointId) ?? 0) + 1)
  const hoistDirect: Record<string, { from: string; kg: number }[]> = Object.fromEntries(hoists.map((h) => [h.id, []]))
  let groundKg = 0, powerW = 0, fixtures = 0, directKg = 0
  const directMounts: NonNullable<Analysis['directMounts']> = {}
  const registerDirect = (o: SceneObj, kg: number, demand = kg) => {
    const mount = o.directMount!
    directMounts[o.id] = { surface: mount.surface, kg, limitKg: mount.limitKg, reference: mount.reference }
    if (o.kind !== 'hoist') attached[o.id] = mount.surface === 'ceiling' ? 'Direct to ceiling' : 'Direct to wall'
    if (!(kg > 0)) warnings.push({ id: o.id, level: 'warn', text: `${o.name}: enter the installed weight for the direct mount.` })
    if (!(mount.limitKg && mount.limitKg > 0 && Number.isFinite(mount.limitKg)))
      warnings.push({ id: o.id, level: 'warn', text: `${o.name}: confirm the allowable vertical load for the direct ${mount.surface} mount.` })
    else if (demand > mount.limitKg)
      warnings.push({ id: o.id, level: 'error', text: `${o.name}: direct ${mount.surface} mount demand ${demand.toFixed(1)} kg exceeds its ${mount.limitKg} kg vertical limit.` })
    return kg
  }

  // corner cubes: a hoist above the cube (or a tower below it) supports every truss joined into it
  for (const link of p.trussCouplers ?? []) if (link.b && structuralCoupler(p, link)) {
    frameSupported.add(link.a.trussId)
    frameSupported.add(link.b.trussId)
  }
  const towers = allTruss.filter((t) => isVertical(t) && !t.ballastFor)
  const towerSupports: Record<string, { from: string; kg: number }[]> = Object.fromEntries(towers.map((t) => [t.id, []]))
  const cubeLoads: { id: string; kg: number; label: string; to: { kind: 'hoist' | 'tower' | 'truss' | 'ground'; id?: string; s?: number } }[] = []
  for (const c of allTruss.filter(isCube)) {
    if (c.triCorner) {
      warnings.push({ id: c.id, level: 'warn', text: c.name + ': layout-only corner rating. The load path is estimated in the 3D frame. Verify the exact part and joint restraint.' })
    }
    if (c.directMount) {
      directKg += registerDirect(c, cubeKg(c.typeId))
      warnings.push({ id: c.id, level: 'warn', text: `${c.name}: direct-mounted corner cube, confirm the mounting assembly and any connected spans separately.` })
      continue
    }
    const d = findTruss(c.typeId).depth
    const ax = trussAxis(c)
    const C = { x: c.pos.x + (ax.x * c.length) / 2, y: c.pos.y + (ax.y * c.length) / 2, z: c.pos.z + (ax.z * c.length) / 2 }
    const joined: { t: TrussObj; s: number }[] = []
    for (const t of trusses) {
      const e = trussEnds3(t)
      e.forEach((pt, k) => {
        if (Math.hypot(pt.x - C.x, pt.y - C.y, pt.z - C.z) < d * 0.75) joined.push({ t, s: k ? t.length : 0 })
      })
    }
    const h = hoists.find((h) => !h.supportTrussId && !h.directLoadId && !attached[h.id] && h.suspension !== 'ground' && Math.hypot(h.pos.x - C.x, h.pos.y - C.y) < d && Math.abs(h.pos.z - (C.z + d / 2)) < 0.6)
    const tw = h ? undefined : towers.find((v) => { const top = trussEnds3(v)[1]; return Math.hypot(top.x - C.x, top.y - C.y, top.z - (C.z - d / 2)) < d * 0.4 })
    const kg = c.cornerWeightKg ?? cubeKg(c.typeId)
    if (h) {
      attached[h.id] = c.id
      joined.forEach((j) => trussSupports[j.t.id].push({ s: j.s, id: h.id }))
      cubeLoads.push({ id: c.id, kg, label: c.name, to: { kind: 'hoist', id: h.id } })
    } else if (tw) {
      joined.forEach((j) => trussSupports[j.t.id].push({ s: j.s, id: tw.id }))
      cubeLoads.push({ id: c.id, kg, label: c.name, to: { kind: 'tower', id: tw.id } })
    } else if (joined.length) cubeLoads.push({ id: c.id, kg, label: c.name, to: { kind: 'truss', id: joined[0].t.id, s: joined[0].s } })
    else if (C.z < 1) cubeLoads.push({ id: c.id, kg, label: c.name, to: { kind: 'ground' } })
    else warnings.push({ id: c.id, level: 'warn', text: `${c.name}: corner cube is not joined to any truss.` })
    attached[c.id] = h?.id ?? tw?.id ?? joined[0]?.t.id ?? 'floor'
  }

  // hoists → trusses
  for (const h of hoists) {
    if (attached[h.id] || h.directLoadId) continue
    const ring = h.supportTrussId && allTruss.find((item) => item.id === h.supportTrussId && ringLoads[item.id])
    if (ring) {
      const station = mountStation(ring, h.pos)
      const at = ringCentreline(ring, station)
      if (Math.hypot(h.pos.x - at.x, h.pos.y - at.y) <= PLAN_TOL &&
          Math.abs(h.pos.z - at.z) <= findTruss(ring.typeId).depth / 2 + .5) {
        ringLoads[ring.id].supports.push({ s: station, id: h.id })
        attached[h.id] = ring.id
      } else warnings.push({ id: h.id, level: 'error', text: h.name + ': support is not aligned to the ring centreline.' })
      continue
    }
    let best: { t: TrussObj; s: number; off: number } | null = null
    for (const t of trusses) {
      if (t.directMount) continue
      if (h.supportTrussId && h.supportTrussId !== t.id) continue
      const tt = findTruss(t.typeId)
      const st = stationOnTruss(t, h.pos)
      if (st.off < PLAN_TOL && st.s > -0.2 && st.s < t.length + 0.2 && Math.abs(st.dz) < tt.depth / 2 + 0.5) {
        if (!best || st.off < best.off) best = { t, s: Math.max(0, Math.min(t.length, st.s)), off: st.off }
      }
    }
    if (h.supportTrussId && !best) warnings.push({ id: h.id, level: 'error', text: `${h.name}: no longer aligned with its dedicated truss.` })
    if (best) {
      trussSupports[best.t.id].push({ s: best.s, id: h.id })
      attached[h.id] = best.t.id
      // a motor on a joint between two pieces carries the end of each
      if (!h.supportTrussId) for (const t of trusses) {
        if (t === best.t || t.directMount) continue
        const st = stationOnTruss(t, h.pos)
        const atEnd = Math.min(Math.abs(st.s), Math.abs(st.s - t.length)) < 0.2
        if (atEnd && st.off < PLAN_TOL && Math.abs(st.dz) < findTruss(t.typeId).depth / 2 + 0.5 && (best.s < 0.2 || best.s > best.t.length - 0.2))
          trussSupports[t.id].push({ s: Math.max(0, Math.min(t.length, st.s)), id: h.id })
      }
    }
  }

  const attachToTruss = (o: SceneObj, pt: Vec3, kg: number, label: string, trussId?: string): string | null => {
    if (o.trussMount) {
      const mount = o.trussMount
      const selected = allTruss.find((t) => t.id === mount.trussId)
      const chord = selected && trussChords(selected).find((c) => c.id === mount.chord)
      if (!selected || !chord) {
        warnings.push({ id: o.id, level: 'error', text: o.name + ': selected truss or chord is missing. Choose a valid mount.' })
        return null
      }
      if (ringLoads[selected.id]) {
        ringLoads[selected.id].loads.push({ id: o.id, s: Math.max(0, Math.min(chordLength(selected), mount.station)), kg, label })
        return selected.id
      }
      if (towers.includes(selected)) {
        ;(uprightLoads[selected.id] ??= []).push({ id: o.id, s: Math.max(0, Math.min(selected.length, mount.station)), kg, label })
        return selected.id
      }
      if (!trussLoads[selected.id]) {
        warnings.push({ id: o.id, level: 'error', text: o.name + ': chord is placed for layout only. Its load is excluded from the span analysis.' })
        return selected.id
      }
      trussLoads[selected.id].push({ id: o.id, s: Math.max(0, Math.min(selected.length, mount.station)), kg, label })
      if (mount.fixing === 'zip-ties') {
        const ties = Math.max(1, mount.ties ?? 2)
        warnings.push({ id: o.id, level: kg / ties > 1.5 ? 'error' : 'warn', text: kg / ties > 1.5
          ? `${o.name}: ${(kg / ties).toFixed(1)} kg per cable tie. Ties are not rated for overhead suspension: use a clamp or rated bracket.`
          : `${o.name}: fixed with ${ties} cable ties. Ties are not a rated suspension: fit a rated safety bond to the truss.` })
      } else if (mount.fixing === 'magnet') warnings.push({ id: o.id, level: 'warn', text: `${o.name}: magnetic fixing does not hold on aluminium truss. Use only on steel, with a safety bond.` })
      if (Math.abs(chord.y) > .001) warnings.push({ id: o.id, level: 'warn', text: o.name + ': off-centre chord load. Check local chord capacity and torsion with the manufacturer.' })
      return selected.id
    }
    let best: { t: TrussObj; s: number; off: number } | null = null
    for (const t of trusses) {
      if (trussId && t.id !== trussId) continue
      const tt = findTruss(t.typeId)
      const st = stationOnTruss(t, pt)
      if (st.off < PLAN_TOL && st.s > -0.2 && st.s < t.length + 0.2 && Math.abs(st.dz) < tt.depth / 2 + 0.9) {
        if (!best || st.off < best.off) best = { t, s: Math.max(0, Math.min(t.length, st.s)), off: st.off }
      }
    }
    if (!best) return null
    trussLoads[best.t.id].push({ id: o.id, s: best.s, kg, label })
    return best.t.id
  }
  const attachToHoist = (o: SceneObj, pt: Vec3, kg: number, avoid: string[] = []): string | null => {
    let best: HoistObj | undefined
    let bestDistance = Infinity
    for (const h of hoists) {
      if (attached[h.id] || h.suspension === 'ground' || h.supportTrussId ||
        (h.directLoadId && h.directLoadId !== o.id) || avoid.includes(h.id)) continue
      const dPlan = Math.hypot(h.pos.x - pt.x, h.pos.y - pt.y)
      const dz = Math.abs(h.pos.z - pt.z)
      const distance = Math.hypot(dPlan, dz)
      if (dPlan < PLAN_TOL && dz < 0.6 && distance < bestDistance) {
        best = h
        bestDistance = distance
      }
    }
    if (!best) return null
    hoistDirect[best.id].push({ from: o.id, kg })
    return best.id
  }

  const missingPick = (o: SceneObj, pos: Vec3, kg: number, message: string) => {
    warnings.push({ id: o.id, level: 'error', text: message })
    if (o.trussMount || allTruss.some((t) => {
      const station = mountStation(t, pos)
      return trussChords(t).some((chord) => {
        const point = chordPosition(t, { trussId: t.id, chord: chord.id, station })
        return point && Math.hypot(point.x - pos.x, point.y - pos.y, point.z - pos.z) <= 1.5
      })
    })) {
      nearTruss.add(o.id)
      return
    }
    const picks = missingPicks.get(o.id) ?? []
    picks.push({ pos, kg })
    missingPicks.set(o.id, picks)
  }

  const canvases = ledCanvasIndex(p)
  const stageDecks = p.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  for (const pair of fixtureConflicts(p)) for (let i = 0; i < pair.length; i++) {
    const o = pair[i], other = pair[1 - i]
    warnings.push({ id: o.id, level: 'error', text: 'Fixture ' + o.fid + ' may interfere with fixture ' + other.fid + ' during pan/tilt. Increase spacing or confirm clearance with the manufacturer’s envelope.' })
  }
  for (const o of p.objects) {
    if (o.kind === 'fixture') {
      fixtures++
      if (o.effectFixtureFor) continue
      const ft = fixtureTypes[o.typeId]
      const kg = (ft?.weightKg ?? 10) + (o.floorMounted ? 0 : o.clampKg) + p.settings.cableKgPerFixture
      powerW += ft?.powerW ?? 0
      if (o.directMount) { directKg += registerDirect(o, kg); continue }
      if (o.floorMounted || (!o.trussMount && (o.pos.z < 0.3 || stageDecks.some((deck) => deck.kind === 'box' &&
        Math.abs(o.pos.x - deck.pos.x) <= deck.size.x / 2 && Math.abs(o.pos.y - deck.pos.y) <= deck.size.y / 2 &&
        Math.abs(o.pos.z - deck.pos.z - deck.size.z / 2) < .15)))) {
        groundKg += kg
        attached[o.id] = 'floor'
        continue
      }
      const on = attachToTruss(o, o.pos, kg, `${o.fid} ${ft?.shortName ?? ft?.name ?? ''}`) ??
        (!o.trussMount ? attachToHoist(o, o.pos, kg) : null)
      if (on) attached[o.id] = on
      else missingPick(o, o.pos, kg, `Fixture ${o.fid} has no truss or hoist connection. Add support or place it on a deck or floor.`)
    } else if (o.kind === 'speaker') {
      const g = arrayGeometry(o, userSpeakers)
      arrayRigChecks(o, g).forEach((w) => warnings.push({ id: o.id, ...w }))
      if (o.directMount) { directKg += registerDirect(o, g.totalKg); continue }
      if (o.stack) {
        groundKg += g.totalKg
        attached[o.id] = 'floor'
        continue
      }
      const picks = arrayPickPoints(o)
      const forces = o.pickMode === 'single' ? [g.totalKg] : [g.front, g.rear]
      if (forces.some((f) => f < 0))
        warnings.push({ id: o.id, level: 'error', text: `${o.name}: centre of gravity is outside the pick points – add a pull-back or change site angle.` })
      const where: string[] = []
      picks.forEach((pt, i) => {
        const kg = Math.max(0, forces[i])
        const h = attachToHoist(o, pt, kg, where)
        if (h) where.push(h)
        else {
          const t = attachToTruss(o, pt, kg, `${o.name} pick ${i + 1}`)
          if (t) where.push(t)
          else missingPick(o, pt, kg, `${o.name}: pick ${i + 1} has no hoist or truss above it.`)
        }
      })
      if (where.length) attached[o.id] = where.join(', ')
    } else if (o.kind === 'box' && o.directMount) {
      const led = o.led && ledBuild(o, elecOf(p.power))
      directKg += registerDirect(o, led ? led.totalKg : o.weightKg)
      if (led) {
        const canvas = canvases.get(o.id)
        if (o.led?.canvasLeader && !canvas) warnings.push({ id: o.id, level: 'error', text: o.name + ': the shared LED controller wall could not be found.' })
        if (canvas?.leader.id === o.id) canvas.warnings.forEach((text) => warnings.push({ id: o.id, level: 'warn', text }))
        led.warnings.filter((text) => !canvas || !led.portPlan.warnings.includes(text)).forEach((text) => warnings.push({ id: o.id, level: /over|rated for|allows|no hanging/.test(text) ? 'error' : 'warn', text }))
      }
    } else if (o.kind === 'box' && o.role === 'load') {
      const top = { ...o.pos, z: o.pos.z + o.size.z / 2 }
      if (o.symbol && o.weightKg <= 0) warnings.push({ id: o.id, level: 'error', text: `${o.name}: weight is not entered, so its load is missing from the rigging results.` })
      const on = o.trussMount ? attachToTruss(o, top, o.weightKg, o.name) : attachToHoist(o, top, o.weightKg) ?? attachToTruss(o, top, o.weightKg, o.name)
      if (on) attached[o.id] = on
      else if (o.pos.z - o.size.z / 2 < .3) groundKg += o.weightKg || 0
      else missingPick(o, top, o.weightKg, `${o.name}: flown load has no truss or motor above it.`)
    } else if (o.kind === 'box' && o.role === 'screen' && o.projection?.screenMount &&
      SCREEN_ATTACHMENTS[o.projection.screenMount.attachment].kind === 'flown' && !o.projection.surface) {
      const count = Math.max(1, Math.min(20, Math.round(o.projection.screenMount.count)))
      const supports = new Set<string>()
      for (let i = 0; i < count; i++) {
        const local = count > 1 ? o.size.x * (.8 * i / (count - 1) - .4) : 0
        const offset = rotZ({ x: local, y: 0, z: 0 }, o.rot.z)
        const top = { x: o.pos.x + offset.x, y: o.pos.y + offset.y, z: o.pos.z + o.size.z / 2 }
        const kg = o.weightKg / count
        const label = o.name + ' attachment ' + (i + 1)
        const on = attachToHoist(o, top, kg, [...supports]) ?? attachToTruss(o, top, kg, label)
        if (on) supports.add(on)
        else missingPick(o, top, kg, label + ': no aligned truss or motor. Confirm the frame pick spacing and trim.')
      }
      if (supports.size) attached[o.id] = [...supports].join(', ')
      if (o.weightKg <= 0) warnings.push({ id: o.id, level: 'warn', text: `${o.name}: enter the screen’s installed weight including the casing or frame and hardware.` })
    } else if (o.kind === 'box' && o.role === 'screen' && o.led) {
      const b = ledBuild(o, elecOf(p.power))
      if (!b) continue
      const canvas = canvases.get(o.id)
      if (o.led.canvasLeader && !canvas) warnings.push({ id: o.id, level: 'error', text: o.name + ': the shared LED controller wall could not be found.' })
      if (canvas?.leader.id === o.id) canvas.warnings.forEach((text) => warnings.push({ id: o.id, level: 'warn', text }))
      b.warnings.filter((text) => !canvas || !b.portPlan.warnings.includes(text)).forEach((text) => warnings.push({ id: o.id, level: /over|rated for|allows|no hanging/.test(text) ? 'error' : 'warn', text }))
      if (b.mount !== 'flown') {
        groundKg += b.totalKg
        attached[o.id] = 'floor'
        continue
      }
      const where: string[] = []
      const dedicated = allTruss.find((truss) => truss.ledWallId === o.id)
      for (const hp of b.hang) {
        const on = dedicated ? attachToTruss(o, hp.world, hp.kg, hp.label, dedicated.id)
          : attachToHoist(o, hp.world, hp.kg, where) ?? attachToTruss(o, hp.world, hp.kg, hp.label)
        if (on) where.push(on)
        else if (!dedicated) missingPick(o, hp.world, hp.kg, `${hp.label}: no hoist or truss above this LED hanging point.`)
        else warnings.push({ id: o.id, level: 'error', text: `${hp.label}: no aligned connection to the dedicated truss.` })
      }
      if (where.length) attached[o.id] = [...new Set(where)].join(', ')
    } else if (o.kind === 'box') {
      groundKg += o.weightKg || 0
    }
  }

  for (const cl of cubeLoads) {
    if (cl.to.kind === 'hoist') hoistDirect[cl.to.id!].push({ from: cl.id, kg: cl.kg })
    else if (cl.to.kind === 'tower') towerSupports[cl.to.id!].push({ from: cl.id, kg: cl.kg })
    else if (cl.to.kind === 'truss') trussLoads[cl.to.id!].push({ id: cl.id, s: cl.to.s!, kg: cl.kg, label: cl.label })
    else groundKg += cl.kg
  }

  // kinetic winches load the truss they hang from (or go straight to the roof)
  for (const k of p.kinetics ?? []) {
    const kg = findWinch(k.winchId).bodyKg + k.elementKg
    for (const w of winches(k)) {
      const t = winchTruss(trusses, w.pos)
      if (t) trussLoads[t.t.id].push({ id: `${k.id}:k${w.n}`, s: t.s, kg, label: `${k.name} W${w.n}` })
      else directKg += kg
    }
    powerW += findWinch(k.winchId).powerW * k.rows * k.cols
  }

  // solve trusses
  const trussRes: Record<string, TrussResult> = {}
  const hoistFromTruss: Record<string, { from: string; kg: number }[]> = {}
  for (const t of trusses) {
    // line loads become point loads every 250 mm along their length
    for (const ll of t.lineLoads ?? []) {
      const a0 = Math.max(0, Math.min(t.length, Math.min(ll.from, ll.to))), a1 = Math.max(0, Math.min(t.length, Math.max(ll.from, ll.to)))
      const n = Math.max(1, Math.round((a1 - a0) / 0.25))
      for (let i = 0; i < n; i++) trussLoads[t.id].push({ id: t.id + ':ll', s: a0 + (a1 - a0) * (i + 0.5) / n, kg: ll.kgPerM * (a1 - a0) / n, label: ll.label || 'Line load' })
    }
    const tt = findTruss(t.typeId)
    const chords = tt.shape === 'box' ? 4 : tt.shape === 'tri' ? 3 : 2
    const EI = t.structural?.strongEIkNm2 ? t.structural.strongEIkNm2 * 1000 : aluminiumEI(tt.chordD, tt.chordT, tt.chordSpacing, chords, tt.E)
    const udl = tt.weightPerM + (t.extraKg ?? 0)
    if (t.directMount) {
      warnings.push({ id: t.id, level: 'warn', text: `${t.name}: verify the vertical reaction at each direct support against its individual rating.` })
      const stations = t.directMount.stations
      const weight = udl * t.length + trussLoads[t.id].reduce((sum, load) => sum + load.kg, 0)
      directKg += registerDirect(t, weight)
      if (stations && stations.every((s) => Number.isFinite(s) && s >= 0 && s <= t.length) && Math.abs(stations[0] - stations[1]) > .001) {
        trussSupports[t.id] = stations.map((s, i) => ({ s, id: 'Direct ' + t.directMount!.surface + ' support ' + (i + 1) }))
      }
    }
    const beam = solveBeam({ length: t.length, EI, udlKgPerM: udl, supports: trussSupports[t.id], loads: trussLoads[t.id] })
    const rated = t.structural?.reference.trim() ? t.structural : undefined
    const allowM = (rated?.momentKNm ?? tt.allowMoment) / p.settings.safetyFactorTruss
    const allowV = (rated?.shearKN ?? tt.allowShear) / p.settings.safetyFactorTruss
    const span = Math.max(beam.maxSpan, beam.maxCantilever * 2, 0.001)
    const dLim = span / p.settings.deflectionLimit
    const uM = allowM > 0 ? beam.maxMomentKNm / allowM : 0
    const uV = allowV > 0 ? beam.maxShearKN / allowV : 0
    const uD = beam.maxDeflection / dLim
    trussRes[t.id] = { id: t.id, beam, utilMoment: uM, utilShear: uV, utilDefl: uD, util: Math.max(uM, uV, uD), basis: 'none', loads: trussLoads[t.id], supports: trussSupports[t.id], selfKg: udl * t.length }
    const result = trussRes[t.id]
    const complete = !!rated && rated.momentKNm > 0 && rated.shearKN > 0
    const chart = checkChart(p, { trusses: trussRes }, t)
    if (chart) result.chart = chart
    if (complete) result.basis = 'project'
    else if (chart?.usable) {
      result.basis = 'chart'
      result.util = Math.max(chart.util!, uD)
      if (chart.util! > 1) warnings.push({ id: t.id, level: 'error', text: `${t.name}: ${Math.round(chart.util! * 100)}% of the manufacturer load table.` })
    } else if (tt.layoutOnly) warnings.push({ id: t.id, level: 'error', text: `${t.name}: member loads included. Enter the applicable structural ratings and restraint reference before using the result.` +
      (chart ? ' A manufacturer load table is available in the truss settings.' : '') })
    else result.basis = 'indicative'
    if (!beam.ok) warnings.push({ id: t.id, level: frameSupported.has(t.id) ? 'info' : 'error', text: trussSupports[t.id].length
      ? `${t.name}: ${beam.error}` : frameSupported.has(t.id) ? `${t.name}: see 3D Frame Check for coupler-supported reactions.` : `${t.name}: ${t.directMount ? 'enter two distinct, verified support positions for this direct mount.' : 'no connected motors or supported towers. Add approved supports before loading this span.'}` })
    else if (beam.ok) {
      if (uM > 1 && result.basis !== 'chart') warnings.push({ id: t.id, level: 'error', text: `${t.name}: bending ${Math.round(uM * 100)}% of allowable.` })
      if (uV > 1 && result.basis !== 'chart') warnings.push({ id: t.id, level: 'error', text: `${t.name}: shear ${Math.round(uV * 100)}% of allowable.` })
      if (uD > 1) warnings.push({ id: t.id, level: 'warn', text: `${t.name}: deflection ${(beam.maxDeflection * 1000).toFixed(1)} mm exceeds span/${p.settings.deflectionLimit}.` })
      if (beam.reactions.some((r) => r.kg < -0.5))
        warnings.push({ id: t.id, level: 'error', text: `${t.name}: negative reaction at a support. Check uplift resistance and support placement.` })
      beam.reactions.forEach((r) => (hoistFromTruss[r.id] = [...(hoistFromTruss[r.id] ?? []), { from: t.id, kg: r.kg }]))
    }
    if (Math.abs(t.rot.x) > 0.5 || Math.abs(t.rot.y) > 0.5)
      warnings.push({ id: t.id, level: 'info', text: `${t.name}: inclined/rolled truss analysed as horizontal.` })
  }

  // hoist results
  const hoistRes: Record<string, HoistResult> = {}
  let flownKg = directKg
  for (const h of hoists) {
    const ht = findHoist(h.typeId)
    const sources = [...(hoistFromTruss[h.id] ?? []), ...hoistDirect[h.id]]
    const load = sources.reduce((s, x) => s + x.kg, 0)
    const design = load * (h.dynamicFactor || p.settings.defaultDynamicFactor)
    const stack = rigStack(h)
    const chainLength = h.suspension === 'ground' ? 0 : stack ? Math.max(0, stack.chainOut) : Math.max(0, (h.hookHeight ?? h.pos.z + 1) - h.pos.z)
    // whole fitted chain hangs from the structure (in the bag or out), plus attachments
    const chainKg = (stack ? Math.max(h.rig!.lift, chainLength) : chainLength) * ht.chainKgPerM
    const building = h.suspension === 'ground' ? 0 : load + ht.bodyKg + chainKg + (stack?.hardwareKg ?? 0)
    if (h.housePointId && h.suspension !== 'direct') {
      warnings.push({ id: h.id, level: 'error', text: `${h.name}: a reviewed house point requires a direct suspension assignment.` })
    } else if (h.housePointId) {
      const anchor = houseAnchors.get(h.housePointId)
      if (!anchor || !reviewedHousePoint(anchor.point)) {
        warnings.push({ id: h.id, level: 'error', text: `${h.name}: house point is missing or has no confirmed maximum load and height.` })
      } else {
        if ((houseUse.get(h.housePointId) ?? 0) > 1) warnings.push({ id: h.id, level: 'error', text: `${anchor.point.label}: assigned to more than one motor.` })
        if (Math.hypot(anchor.world.x - h.pos.x, anchor.world.y - h.pos.y) > 0.0051 || Math.abs(anchor.world.z - (h.rig?.steelZ ?? h.hookHeight ?? 0)) > 0.01)
          warnings.push({ id: h.id, level: 'error', text: `${h.name}: motor is no longer aligned with house point ${anchor.point.label}.` })
        const demand = design + (building - load)
        if (demand > anchor.point.maxKg!) warnings.push({ id: h.id, level: 'error', text: `${h.name}: estimated ${demand.toFixed(0)} kg demand exceeds the ${anchor.point.maxKg} kg limit at ${anchor.point.label}.` })
      }
    } else if (h.supportTrussId || h.directLoadId) {
      warnings.push({ id: h.id, level: 'warn', text: `${h.name}: generated motor has no verified roof point.` })
    }
    stack?.warnings.forEach((w) => warnings.push({ id: h.id, level: w.includes('300 mm') ? 'warn' : 'error', text: `${h.name}: ${w}` }))
    if (h.directMount) {
      if (h.suspension !== 'direct') warnings.push({ id: h.id, level: 'error', text: `${h.name}: select direct suspension for a ceiling or wall mounted hoist.` })
      registerDirect(h, building || load + ht.bodyKg, design + (building ? building - load : ht.bodyKg))
    }
    if (h.suspension === 'ground') groundKg += load + ht.bodyKg
    else flownKg += building
    let bridle: BridleResult | undefined
    if (h.suspension === 'bridle2' && h.legs.length >= 2) {
      const apex = { x: h.pos.x, y: h.pos.y, z: h.apexZ ?? h.hookHeight ?? h.pos.z + 1 }
      bridle = solveBridle(h.legs.map((l) => l.anchor), apex, building)
      bridle.warnings.forEach((w) => warnings.push({ id: h.id, level: 'warn', text: `${h.name}: ${w}` }))
      bridle.legs.forEach((lr, i) => {
        if (lr.tensionKg > h.legs[i].wllKg)
          warnings.push({ id: h.id, level: 'error', text: `${h.name}: leg ${i + 1} tension ${lr.tensionKg.toFixed(0)} kg exceeds its WLL ${h.legs[i].wllKg} kg.` })
      })
    }
    const util = design / ht.capacityKg
    if (util > 1) warnings.push({ id: h.id, level: 'error', text: `${h.name}: ${design.toFixed(0)} kg design load exceeds ${ht.capacityKg} kg capacity.` })
    else if (util > 0.85) warnings.push({ id: h.id, level: 'warn', text: `${h.name}: at ${Math.round(util * 100)}% of capacity.` })
    if (!sources.length) warnings.push({ id: h.id, level: 'info', text: `${h.name}: carries no load.` })
    hoistRes[h.id] = { id: h.id, loadKg: load, designKg: design, capacityKg: ht.capacityKg, util, buildingKg: building, chainLength, bridle, sources }
  }

  // towers / uprights carry their joined spans to the floor
  const towerRes: Record<string, { loadKg: number; selfKg: number; sources: { from: string; kg: number }[] }> = {}
  for (const v of towers) {
    const tt = findTruss(v.typeId)
    const sources = [...(hoistFromTruss[v.id] ?? []), ...towerSupports[v.id], ...(uprightLoads[v.id] ?? []).map((load) => ({ from: load.id, kg: load.kg }))]
    const selfKg = (tt.weightPerM + (v.extraKg ?? 0)) * v.length + (v.basePlate?.weightKg ?? 0)
    const loadKg = sources.reduce((a, x) => a + x.kg, 0)
    towerRes[v.id] = { loadKg, selfKg, sources }
    const base = trussEnds3(v)[0]
    if (v.directMount) {
      flownKg += registerDirect(v, loadKg + selfKg)
      warnings.push({ id: v.id, level: 'warn', text: `${v.name}: verify the direct-mounted upright connections separately.` })
      continue
    }
    if (base.z > 0.5) warnings.push({ id: v.id, level: 'warn', text: `${v.name}: upright does not reach the floor (base at ${(base.z * 1000).toFixed(0)} mm).` })
    groundKg += loadKg + selfKg
    attached[v.id] = attached[v.id] ?? 'floor'
  }

  for (const object of p.objects) {
    if (object.kind === 'truss' && object.directMount && (object.piece === 'ring' || findTruss(object.typeId).layoutOnly)) {
      warnings.push({ id: object.id, level: 'warn', text: `${object.name}: direct mount is marked for layout. Verify this assembly's weight and supports separately.` })
    }
    if (object.kind !== 'box' || !object.projection) continue
    const count = floatingProjectors(p, object, attached).length
    if (count) warnings.push({ id: object.id, level: 'warn', text: `${object.name}: ${count} floating projector${count === 1 ? '' : 's'}. Plan a support truss with motors or a rated platform at the lens position.` })
  }
  for (const c of detectConflicts(p)) warnings.push({ id: c.id, level: c.level, text: c.text })
  const standalonePicks = Object.fromEntries([...missingPicks].filter(([id]) => !attached[id] && !nearTruss.has(id)))
  if (p.weather?.on) for (const w of weatherChecks(p.weather)) if (w.level !== 'info') warnings.push(w)
  const result: Analysis = { ringLoads, uprightLoads, directMounts, standalonePicks, trusses: trussRes, hoists: hoistRes, towers: towerRes,
    attached, warnings, totals: { flownKg, groundKg, fixtures, powerW, hoists: hoists.length } }
  for (const [id, review] of Object.entries(p.connectionReviews ?? {})) {
    const changes = reviewChanges(p, result, id, review)
    if (changes.length) warnings.push({ id, level: 'warn', code: 'connection-review', text: review.name + ': connection changed since the last review · ' + changes.join(', ') })
  }
  return result
}
