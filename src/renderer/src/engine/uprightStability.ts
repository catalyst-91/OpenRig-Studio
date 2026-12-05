// Free-standing uprights (ground-support towers, goalpost legs, single masts): will they tip, and what
// stops them? Each upright is checked for overturning about the edge of its base in 16 directions.
//
//   stabilising   = Σ W·(b − e·u)        weights inside the tipping edge (self weight, base plate, centred load)
//   overturning   = Σ H·z  +  Σ W·(e·u − b)   lateral loads at their height, plus weights hung beyond the edge
//   required      stabilising ≥ FoS × overturning
//
// When it falls short, the shortfall is turned into ballast at a lever arm: on the base plate (arm b), at the end of
// an outrigger or rear truss laid on the floor (arm b + L), or a tie-back at height (force = shortfall / height).
// What is behind the upright decides which of these can be built: an outrigger needs clear floor, a tie-back needs
// a wall or structure the venue approves. Figures are a planning guide for a competent person, not a certificate.
import type { BoxObj, Project, TrussObj, Vec3 } from '../lib/types'
import { findTruss } from '../library/builtin'
import type { Analysis } from './analysis'
import { isVertical, trussEnds3 } from './joints'

export const STABILITY = {
  /** factor of safety against overturning */
  fos: 1.5,
  /** notional lateral load: out-of-plumb, accidental pushes, unbalanced loading (fraction of vertical load) */
  notional: 0.025,
  /** default square base plate */
  plateM: 0.8,
  plateKg: 35,
  /** practical ballast limits */
  plateMaxKg: 500,
  blockKg: 1000,
  /** wind force coefficient for lattice truss and solidity of a typical 4-chord section */
  cfTruss: 1.6,
  solidity: 0.3,
  cfScreen: 1.3,
  outriggers: [1, 1.5, 2, 3, 4]
}

export interface StabilityOption {
  kind: 'plate' | 'outrigger' | 'tie-back' | 'wider-base' | 'move'
  feasible: boolean
  title: string
  detail: string
  ballastKg?: number
  /** plan position for the ballast or tie (stage metres) */
  at?: { x: number; y: number; z: number }
  lengthM?: number
}
export interface UprightStability {
  id: string
  name: string
  heightM: number
  verticalKg: number
  selfKg: number
  baseHalfM: number
  /** the worst direction the upright would tip towards (degrees, 0 = +X stage left, 90 = +Y upstage) */
  tipDeg: number
  stabilisingKgm: number
  overturningKgm: number
  /** achieved factor against overturning in the worst direction */
  factor: number
  ok: boolean
  /** extra stabilising moment needed (kg·m) */
  shortfallKgm: number
  lateral: { source: string; kg: number; atM: number }[]
  eccentric: { name: string; kg: number; offsetM: number }[]
  /** clear floor behind the upright (opposite the tip), to the nearest wall or obstruction */
  clearBehindM: number
  behind?: string
  options: StabilityOption[]
}

const DIRS = 16
const planDist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

/** Distance along a plan ray to the first box that stands on the floor (walls, decks, set pieces). */
export function clearance(p: Project, from: { x: number; y: number }, dir: { x: number; y: number }, ignore: Set<string>, maxM = 12): { m: number; name?: string } {
  let best = { m: maxM, name: undefined as string | undefined }
  for (const o of p.objects) {
    if (o.kind !== 'box' || ignore.has(o.id)) continue
    const b = o as BoxObj
    const bottom = b.pos.z - b.size.z / 2
    if (bottom > 1.2 || b.size.z < 0.25) continue // overhead items and floor markings do not block
    // ray against the box's rotated rectangle, in the box's frame
    const a = -(b.rot.z * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    const ox = from.x - b.pos.x, oy = from.y - b.pos.y
    const px = ox * c - oy * s, py = ox * s + oy * c, dx = dir.x * c - dir.y * s, dy = dir.x * s + dir.y * c
    const hx = b.size.x / 2, hy = b.size.y / 2
    let t0 = -Infinity, t1 = Infinity
    for (const [p0, d, h] of [[px, dx, hx], [py, dy, hy]] as const) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(p0) > h) { t0 = Infinity; break } continue }
      const ta = (-h - p0) / d, tb = (h - p0) / d
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb))
    }
    if (t0 <= t1 && t1 > 0) {
      const hit = Math.max(0, t0)
      if (hit < best.m) best = { m: hit, name: b.name }
    }
  }
  return best
}

const distToSegment = (q: { x: number; y: number }, a: Vec3, b: Vec3) => {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy
  const t = L2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy)
}

export function uprightStability(p: Project, a: Analysis): UprightStability[] {
  const trusses = p.objects.filter((o): o is TrussObj => o.kind === 'truss')
  const towers = trusses.filter((t) => isVertical(t) && !t.directMount && !findTruss(t.typeId).layoutOnly)
  const beams = trusses.filter((t) => !isVertical(t) && t.piece !== 'cube' && t.piece !== 'ring' && !findTruss(t.typeId).layoutOnly)
  const wind = p.weather?.on ? Math.max(p.weather.windMs, p.weather.gustMs ?? 0) : 0
  const q = 0.613 * wind * wind / 9.81 // kg per m² of wind pressure
  const out: UprightStability[] = []
  for (const v of towers) {
    const [base, top] = trussEnds3(v)
    if (base.z > 0.5) continue
    const tt = findTruss(v.typeId)
    const res = a.towers[v.id]
    const selfKg = res?.selfKg ?? tt.weightPerM * v.length
    const verticalKg = res?.loadKg ?? 0
    const b = (v.basePlate ? Math.min(v.basePlate.width, v.basePlate.depth) : STABILITY.plateM) / 2
    // spans landing on this upright's head
    const atHead = beams.filter((t) => { const [e0, e1] = trussEnds3(t); return Math.min(Math.hypot(e0.x - top.x, e0.y - top.y, e0.z - top.z), Math.hypot(e1.x - top.x, e1.y - top.y, e1.z - top.z)) < Math.max(0.6, tt.depth * 1.5) })
    // a span carried only here is a cantilever: its whole weight sits off the upright's axis
    const eccentric: UprightStability['eccentric'] = []
    const ecc: { kg: number; e: { x: number; y: number }; floor?: boolean }[] = []
    for (const t of atHead) {
      const r = a.trusses[t.id]
      const supports = r?.supports.length ?? 0
      const otherTower = towers.some((o) => o !== v && (() => { const [e0, e1] = trussEnds3(t), h = trussEnds3(o)[1]; return Math.min(planDist(e0, h), planDist(e1, h)) < 0.6 })())
      if (supports >= 2 || otherTower) continue
      const [e0, e1] = trussEnds3(t)
      const kg = (r?.selfKg ?? findTruss(t.typeId).weightPerM * t.length) + (r?.loads.reduce((s, l) => s + l.kg, 0) ?? 0)
      const mid = { x: (e0.x + e1.x) / 2 - base.x, y: (e0.y + e1.y) / 2 - base.y }
      ecc.push({ kg, e: mid }); eccentric.push({ name: t.name, kg: Math.round(kg), offsetM: Math.round(Math.hypot(mid.x, mid.y) * 100) / 100 })
    }
    // ballast and outriggers already placed for this upright steady it
    for (const o of p.objects) {
      if (o.kind === 'box' && o.ballastFor === v.id) ecc.push({ kg: o.weightKg, e: { x: o.pos.x - base.x, y: o.pos.y - base.y }, floor: true })
      if (o.kind === 'truss' && o.ballastFor === v.id) { const [e0, e1] = trussEnds3(o); ecc.push({ kg: findTruss(o.typeId).weightPerM * o.length, e: { x: (e0.x + e1.x) / 2 - base.x, y: (e0.y + e1.y) / 2 - base.y }, floor: true }) }
    }
    const placedKg = p.objects.reduce((s, o) => s + (o.kind === 'box' && o.ballastFor === v.id ? o.weightKg : o.kind === 'truss' && o.ballastFor === v.id ? findTruss(o.typeId).weightPerM * o.length : 0), 0)
    // the centred load excludes cantilevered spans already counted off-axis
    const centredKg = Math.max(0, verticalKg - (ecc.reduce((s, x) => s + x.kg, 0) - placedKg)) + selfKg + (v.basePlate ? (res ? 0 : v.basePlate.weightKg) : STABILITY.plateKg)
    const totalKg = centredKg + ecc.reduce((s, x) => s + x.kg, 0)
    // screens hung from spans at this head catch the wind too
    const screens = p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.role === 'screen' && atHead.some((t) => { const [e0, e1] = trussEnds3(t); return distToSegment(o.pos, e0, e1) < 0.8 && o.pos.z + o.size.z / 2 > Math.min(e0.z, e1.z) - 1.2 }))
    let worst: { u: { x: number; y: number }; deg: number; stab: number; over: number; lateral: UprightStability['lateral'] } | undefined
    for (let k = 0; k < DIRS; k++) {
      const ang = (k / DIRS) * Math.PI * 2, u = { x: Math.cos(ang), y: Math.sin(ang) }
      const lateral: UprightStability['lateral'] = [{ source: 'notional 2.5 % of the vertical load (out of plumb, pushes)', kg: (totalKg - placedKg) * STABILITY.notional, atM: top.z }]
      if (q > 0) {
        lateral.push({ source: `wind on the upright (${wind.toFixed(1)} m/s)`, kg: q * STABILITY.cfTruss * STABILITY.solidity * v.length * tt.depth, atM: (base.z + top.z) / 2 })
        for (const t of atHead) {
          const [e0, e1] = trussEnds3(t), L = Math.hypot(e1.x - e0.x, e1.y - e0.y) || 1
          const across = Math.abs(((e1.x - e0.x) * u.y - (e1.y - e0.y) * u.x) / L) // area facing the wind
          const share = towers.some((o) => o !== v && (() => { const h = trussEnds3(o)[1]; return Math.min(planDist(e0, h), planDist(e1, h)) < 0.6 })()) ? 0.5 : 1
          const f = q * STABILITY.cfTruss * STABILITY.solidity * t.length * findTruss(t.typeId).depth * across * share
          if (f > 0.5) lateral.push({ source: `wind on ${t.name}`, kg: f, atM: (e0.z + e1.z) / 2 })
        }
        for (const s of screens) {
          const n = { x: -Math.sin(s.rot.z * Math.PI / 180), y: Math.cos(s.rot.z * Math.PI / 180) }
          const f = q * STABILITY.cfScreen * s.size.x * s.size.z * Math.abs(n.x * u.x + n.y * u.y) * 0.5
          if (f > 0.5) lateral.push({ source: `wind on ${s.name}`, kg: f, atM: s.pos.z })
        }
      }
      let stab = centredKg * b, over = lateral.reduce((s, l) => s + l.kg * (l.atM - base.z), 0)
      // floor ballast beyond the edge rests on the floor (its outrigger widens the base): it never overturns
      for (const x of ecc) { const d = x.e.x * u.x + x.e.y * u.y; if (d < b) stab += x.kg * (b - d); else if (!x.floor) over += x.kg * (d - b) }
      if (!worst || stab / Math.max(1e-6, over) < worst.stab / Math.max(1e-6, worst.over)) worst = { u, deg: Math.round(ang * 180 / Math.PI), stab, over, lateral }
    }
    const w = worst!
    const factor = w.over > 0 ? w.stab / w.over : 99
    const shortfall = Math.max(0, STABILITY.fos * w.over - w.stab)
    const back = { x: -w.u.x, y: -w.u.y }
    const ignore = new Set<string>(p.objects.filter((o) => (o.kind === 'box' || o.kind === 'truss') && o.ballastFor === v.id).map((o) => o.id))
    const clear = clearance(p, base, back, ignore)
    const options: StabilityOption[] = []
    const fmt = (kg: number) => `${Math.ceil(kg / 25) * 25} kg`
    if (shortfall > 0) {
      // 1. ballast on the base plate
      const plateKg = shortfall / b
      options.push({ kind: 'plate', feasible: plateKg <= STABILITY.plateMaxKg, ballastKg: Math.ceil(plateKg), at: { x: base.x, y: base.y, z: 0 },
        title: `Ballast on the base plate: ${fmt(plateKg)}`,
        detail: plateKg <= STABILITY.plateMaxKg ? `Stack rated ballast (steel plates or blocks) centrally on the ${STABILITY.plateM * 1000} mm base plate, secured so it cannot slide off.`
          : `Too much to stack on a ${STABILITY.plateM * 1000} mm plate (over ${STABILITY.plateMaxKg} kg). Use an outrigger or a tie-back instead.` })
      // 2. outrigger / rear truss laid on the floor, ballast at its end, on the side away from the tip
      const room = clear.m - 0.4 // half a ballast block plus a working gap
      const fits = STABILITY.outriggers.filter((L) => L <= room)
      const pickL = fits.find((L) => shortfall / (b + L) <= STABILITY.blockKg) ?? fits[fits.length - 1]
      if (pickL) {
        const kg = shortfall / (b + pickL)
        options.push({ kind: 'outrigger', feasible: kg <= STABILITY.blockKg * 2, lengthM: pickL, ballastKg: Math.ceil(kg),
          at: { x: base.x + back.x * (b + pickL), y: base.y + back.y * (b + pickL), z: 0 },
          title: `Outrigger ${pickL} m behind, ${fmt(kg)} at its end`,
          detail: `Pin a ${pickL} m length of truss to the base, laid on the floor pointing ${compass(back)} (away from the tip), with ${fmt(kg)} of ballast tied off at its far end (${(b + pickL).toFixed(1)} m from the upright's centre). A raking brace from about two-thirds height down to a ballasted foot at the same spot does the same job. ${clear.m < 12 ? `${clear.m.toFixed(1)} m of clear floor before ${clear.name ?? 'an obstruction'}.` : ''}` })
      } else {
        options.push({ kind: 'outrigger', feasible: false, title: 'No room for an outrigger behind',
          detail: `Only ${Math.max(0, clear.m).toFixed(1)} m clear before ${clear.name ?? 'an obstruction'} on the ${compass(back)} side. A rear truss or outrigger cannot be built here.` })
      }
      // 3. tie-back at height: worth it when something solid is close behind
      if (clear.m < 3) {
        const h = Math.max(1, top.z - base.z - 0.3)
        const kg = shortfall / h
        options.push({ kind: 'tie-back', feasible: true, ballastKg: undefined, at: { x: base.x + back.x * clear.m, y: base.y + back.y * clear.m, z: base.z + h },
          title: `Tie back to ${clear.name ?? 'the structure behind'}: ${fmt(kg)} horizontal pull`,
          detail: `A rated strap or wire from the head of the upright to an approved anchor on ${clear.name ?? 'the wall'} at about ${h.toFixed(1)} m, taking ${fmt(kg)} horizontally (plus the tie's angle). Needs the venue's written approval for the anchor and its capacity.` })
      }
      // 4. a wider base
      const needB = (STABILITY.fos * w.over) / Math.max(1, totalKg)
      if (needB > b && needB < 2) options.push({ kind: 'wider-base', feasible: clear.m >= needB + 0.1, title: `Wider base: ${Math.ceil(needB * 2 * 10) / 10} m square`,
        detail: `Outriggers on all four sides (or a larger plate) giving a ${Math.ceil(needB * 2 * 10) / 10} m footprint stabilises it with no extra ballast${clear.m >= needB + 0.1 ? ', if the floor has room on every side' : `, but there is only ${clear.m.toFixed(1)} m behind it`}.` })
      if (!options.some((o) => o.feasible)) options.push({ kind: 'move', feasible: true, title: 'Move or re-plan the upright',
        detail: 'None of the usual fixes fit here. Move the upright away from the obstruction, halve the cantilever, or hang the load from motors instead.' })
    }
    out.push({ id: v.id, name: v.name, heightM: Math.round((top.z - base.z) * 100) / 100, verticalKg: Math.round(verticalKg), selfKg: Math.round(selfKg), baseHalfM: b,
      tipDeg: w.deg, stabilisingKgm: Math.round(w.stab), overturningKgm: Math.round(w.over), factor: Math.round(factor * 100) / 100, ok: shortfall <= 0,
      shortfallKgm: Math.round(shortfall), lateral: w.lateral.map((l) => ({ ...l, kg: Math.round(l.kg * 10) / 10 })), eccentric,
      clearBehindM: Math.round(clear.m * 10) / 10, behind: clear.m < 12 ? clear.name : undefined, options })
  }
  return out
}

// +X is stage left (house right), +Y upstage
const COMPASS = ['stage left', 'upstage left', 'upstage', 'upstage right', 'stage right', 'downstage right', 'downstage', 'downstage left']
/** Direction name in stage terms. */
export function compass(d: { x: number; y: number }) {
  const deg = ((Math.atan2(d.y, d.x) * 180 / Math.PI) + 360) % 360
  return COMPASS[Math.round(deg / 45) % 8]
}
