// Special-effects safety zones: a minimum distance from the audience and a clear column above each
// flame, spark, CO2 and confetti position; laser beams kept high enough over the audience; low fog kept
// off exits. Distances are planning defaults, editable per effect: the effect supplier's figures and the
// local authority's conditions always govern.
import type { BoxObj, Project, SceneObj, Vec3 } from '../lib/types'
import type { SfxKind } from './sfx'
import { seatObjects } from './sightlines'

export interface SfxZone { audienceM: number; overheadM: number; sideM: number }
/** default zone per effect: horizontal distance to the audience, clear height above the head, clear radius around it */
export function defaultZone(kind: SfxKind, height = 3): SfxZone {
  switch (kind) {
    case 'flame': return { audienceM: Math.max(5, height), overheadM: height * 1.5 + 1, sideM: Math.max(1.5, height * 0.3) }
    case 'spark': return { audienceM: 1.5, overheadM: height + 0.5, sideM: 0.75 }
    case 'co2': return { audienceM: 3, overheadM: height + 0.5, sideM: 1 }
    case 'confetti': return { audienceM: 2, overheadM: height, sideM: 1.5 }
    case 'laser': return { audienceM: 0, overheadM: 0, sideM: 0 }
    case 'low-fog':
    case 'haze':
    case 'fog': return { audienceM: 0, overheadM: 0, sideM: 0 }
  }
}

export interface SfxFinding { id: string; name: string; kind: SfxKind; zone: SfxZone; level: 'error' | 'warn' | 'ok'; text: string; nearestAudienceM?: number; clashes: string[] }

/** Points where the audience is: seats, or the audio audience area sampled every metre. */
export function audiencePoints(p: Project): Vec3[] {
  const seats = seatObjects(p).map((s) => ({ x: s.pos.x, y: s.pos.y, z: 0 }))
  if (seats.length) return seats
  const a = p.settings.audio?.audience
  if (!a) return []
  const pts: Vec3[] = []
  for (let x = a.x0; x <= a.x1 + 1e-6; x += 1) for (let y = a.y0; y <= a.y1 + 1e-6; y += 1) pts.push({ x, y, z: 0 })
  return pts
}

const plan = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y)

function bounds(o: SceneObj): { min: Vec3; max: Vec3 } | undefined {
  if (o.kind === 'box') { const b = o as BoxObj, r = Math.hypot(b.size.x, b.size.y) / 2; return { min: { x: b.pos.x - r, y: b.pos.y - r, z: b.pos.z - b.size.z / 2 }, max: { x: b.pos.x + r, y: b.pos.y + r, z: b.pos.z + b.size.z / 2 } } }
  if (o.kind === 'fixture' || o.kind === 'hoist' || o.kind === 'speaker') return { min: { x: o.pos.x - 0.4, y: o.pos.y - 0.4, z: o.pos.z - 0.8 }, max: { x: o.pos.x + 0.4, y: o.pos.y + 0.4, z: o.pos.z + 0.2 } }
  return undefined
}

export function sfxSafety(p: Project): SfxFinding[] {
  const audience = audiencePoints(p)
  const out: SfxFinding[] = []
  const trussSegs = p.objects.filter((o) => o.kind === 'truss')
  for (const box of p.objects) {
    if (box.kind !== 'box' || !box.sfx) continue
    const s = box.sfx
    // the effect fires from the top of its unit
    const o = { ...box, pos: { ...box.pos, z: box.pos.z + box.size.z / 2 } }
    const zone = { ...defaultZone(s.kind, s.height), ...(box.sfxZone ?? {}) }
    const clashes: string[] = []
    let nearest: number | undefined
    for (const a of audience) { const d = plan(o.pos, a); if (nearest === undefined || d < nearest) nearest = d }
    let level: SfxFinding['level'] = 'ok'
    const texts: string[] = []
    if (s.kind === 'laser') {
      // beam height over the audience: from the head along its tilt, at every audience point within reach
      const tilt = ((s.tilt ?? 0) * Math.PI) / 180, reach = s.reach ?? 30
      let low = Infinity
      for (const a of audience) { const d = plan(o.pos, a); if (d <= reach) low = Math.min(low, o.pos.z + Math.tan(tilt) * d - (a.z + 0)) }
      if (Number.isFinite(low) && low < 3) { level = 'error'; texts.push(`beams come down to ${low.toFixed(1)} m over the audience: keep them at least 3 m above standing audience unless an audience-scanning assessment (MPE) allows it.`) }
      else if (Number.isFinite(low)) texts.push(`lowest beam ${low.toFixed(1)} m over the audience.`)
    } else if (s.kind === 'fog' || s.kind === 'haze' || s.kind === 'low-fog') {
      texts.push(s.kind === 'low-fog' ? 'keep low fog off exits, stairs and step edges; check the detector plan.' : 'check visibility at exits and review the venue detector plan.')
    } else {
      if (nearest !== undefined && nearest < zone.audienceM) { level = 'error'; texts.push(`${nearest.toFixed(1)} m from the audience, inside the ${zone.audienceM.toFixed(1)} m safety distance.`) }
      // the clear column above the effect: nothing within sideM radius up to overheadM above
      const top = o.pos.z + zone.overheadM
      for (const other of p.objects) {
        if (other.id === o.id) continue
        const b = bounds(other)
        if (b && b.min.z < top && b.max.z > o.pos.z + 0.3) {
          const dx = Math.max(b.min.x - o.pos.x, 0, o.pos.x - b.max.x), dy = Math.max(b.min.y - o.pos.y, 0, o.pos.y - b.max.y)
          if (Math.hypot(dx, dy) < zone.sideM) clashes.push(other.name)
        }
      }
      for (const t of trussSegs) {
        if (t.kind !== 'truss' || t.pos.z <= o.pos.z || t.pos.z > top) continue
        const c = Math.cos((t.rot.z * Math.PI) / 180), sn = Math.sin((t.rot.z * Math.PI) / 180)
        const along = (o.pos.x - t.pos.x) * c + (o.pos.y - t.pos.y) * sn
        const s2 = Math.max(0, Math.min(t.length, along))
        const q = { x: t.pos.x + c * s2, y: t.pos.y + sn * s2, z: t.pos.z }
        if (plan(q, o.pos) < zone.sideM && !clashes.includes(t.name)) clashes.push(t.name)
      }
      if (clashes.length) { level = 'error'; texts.push(`inside its ${zone.overheadM.toFixed(1)} m clear height: ${clashes.slice(0, 5).join(', ')}${clashes.length > 5 ? '…' : ''}.`) }
      if (!audience.length) { level = level === 'ok' ? 'warn' : level; texts.push('no seats or audience area in the show to measure the safety distance against.') }
    }
    out.push({ id: o.id, name: o.name, kind: s.kind, zone, level, text: texts.map((t) => t[0].toUpperCase() + t.slice(1)).join(' ') || 'Clear of the audience and overhead.', nearestAudienceM: nearest, clashes })
  }
  return out
}
