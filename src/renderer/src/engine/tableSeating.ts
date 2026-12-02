// Chairs set around a table. The first places go on the far side from the stage, so guests look
// across the table at the show; more chairs work round both sides, and the seat with its back to
// the stage is filled last. A grouped table carries its chairs when it is moved or turned.
import type { BoxObj, Project, Vec3 } from '../lib/types'

/** Space each guest needs along the table edge, and the gap from the edge to the chair centre. */
const PLACE = 0.62, TIGHT = 0.45, OFF = 0.32
/** a trestle seat: three to a 1.8 m side */
const BENCH = 0.6
const CHAIR = { x: 0.44, y: 0.5, z: 0.93 }

export type SeatTable = Pick<BoxObj, 'pos' | 'rot' | 'size' | 'venueModel'>
export interface ChairSpot { x: number; y: number; rotZ: number }

export const seatsTable = (o: { kind: string; venueModel?: { kind: string } }): o is BoxObj =>
  o.kind === 'box' && (o.venueModel?.kind === 'round-table' || o.venueModel?.kind === 'trestle-table')

/** Chairs that belong to a table. */
export const tableChairs = (p: Project, tableId: string) =>
  p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.seatsAt === tableId)

/** Most chairs that fit: shoulder to shoulder round a round table; both sides and the ends of a trestle. */
export function chairCapacity(t: SeatTable): number {
  if (t.venueModel?.kind === 'trestle-table') return 2 * Math.max(1, Math.floor(t.size.x / BENCH + 1e-6)) + (t.size.y >= 0.6 ? 2 : 0)
  const r = (t.size.x + t.size.y) / 4
  return Math.max(2, Math.floor(2 * Math.PI * (r + OFF) / TIGHT))
}

/** Centre of the stage the room looks at: the largest stage deck, if there is one. */
export function stageCentre(p: Project): { x: number; y: number } | undefined {
  const decks = p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.layer === 'Stage' && o.role === 'deck')
  const big = decks.sort((a, b) => b.size.x * b.size.y - a.size.x * a.size.y)[0]
  return big ? { x: big.pos.x, y: big.pos.y } : undefined
}

/**
 * Where `n` chairs go round a table, in project coordinates. `stage` is what the guests watch;
 * without one the room is taken to face +Y. Each chair faces the table (its front is −Y, so a
 * chair facing direction θ is turned θ + 90°).
 */
export function layoutChairs(t: SeatTable, n: number, stage?: { x: number; y: number }): ChairSpot[] {
  n = Math.max(0, Math.min(Math.round(n), chairCapacity(t)))
  if (!n) return []
  const tr = t.rot.z * Math.PI / 180, cos = Math.cos(tr), sin = Math.sin(tr)
  const world = (lx: number, ly: number) => ({ x: t.pos.x + lx * cos - ly * sin, y: t.pos.y + lx * sin + ly * cos })
  const toStage = stage ? Math.atan2(stage.y - t.pos.y, stage.x - t.pos.x) : Math.PI / 2
  const deg = (r: number) => r * 180 / Math.PI
  if (t.venueModel?.kind === 'trestle-table') {
    const L = t.size.x, W = t.size.y, k = Math.max(1, Math.floor(L / BENCH + 1e-6))
    // which long side faces away from the stage: the local −Y or +Y side
    const local = toStage - tr
    const farSign = Math.sin(local) > 0 ? -1 : 1
    const side = (sign: number, count: number) => Array.from({ length: count }, (_, i) => {
      const lx = (i - (count - 1) / 2) * Math.min(BENCH, L / count)
      const p = world(lx, sign * (W / 2 + OFF))
      const facing = tr + (sign > 0 ? -Math.PI / 2 : Math.PI / 2)
      return { ...p, rotZ: deg(facing) + 90 }
    })
    const far = Math.min(n, k), ends = W >= 0.6 ? Math.min(2, n - far) : 0, near = n - far - ends
    const out = side(farSign, far)
    for (let i = 0; i < ends; i++) {
      // the stage-left end first, then the other end
      const s = i === 0 ? (Math.cos(local) > 0 ? -1 : 1) : (Math.cos(local) > 0 ? 1 : -1)
      const p = world(s * (L / 2 + OFF), 0)
      out.push({ ...p, rotZ: deg(tr + (s > 0 ? Math.PI : 0)) + 90 })
    }
    return out.concat(side(-farSign, near))
  }
  // round or oval: spread from the far side, each guest a place-width apart, until the ring closes
  const a = t.size.x / 2, b = t.size.y / 2, rMean = (a + b) / 2
  const step = Math.min(PLACE / (rMean + OFF), 2 * Math.PI / n)
  const far = toStage + Math.PI
  return Array.from({ length: n }, (_, i) => {
    const ang = far + (i - (n - 1) / 2) * step
    const lx = Math.cos(ang - tr), ly = Math.sin(ang - tr)
    const edge = 1 / Math.sqrt((lx / a) ** 2 + (ly / b) ** 2)
    const r = edge + OFF
    return { x: t.pos.x + Math.cos(ang) * r, y: t.pos.y + Math.sin(ang) * r, rotZ: deg(ang + Math.PI) + 90 }
  })
}

const norm = (d: number) => Math.round((((d % 360) + 360) % 360) * 1000) / 1000

/**
 * Replace a table's chairs with `n` laid out towards the stage. Keeps the chair style of the
 * chairs already there. Returns the number placed (limited to what fits).
 */
export function setTableChairs(p: Project, table: BoxObj, n: number, makeId: () => string): number {
  const old = tableChairs(p, table.id)
  const like = old[0]
  const spots = layoutChairs(table, n, stageCentre(p))
  const floor = table.pos.z - table.size.z / 2
  const layer = like?.layer ?? table.layer
  p.objects = p.objects.filter((o) => !(o.kind === 'box' && o.seatsAt === table.id))
  spots.forEach((s, i) => {
    const chair: BoxObj = {
      id: makeId(), name: `${table.name} seat ${i + 1}`, layer, kind: 'box', role: 'set',
      pos: { x: s.x, y: s.y, z: floor + (like?.size.z ?? CHAIR.z) / 2 }, rot: { x: 0, y: 0, z: norm(s.rotZ) },
      size: like ? { ...like.size } : { ...CHAIR }, color: like?.color ?? '#24262b', weightKg: like?.weightKg ?? 0,
      venueModel: like?.venueModel ? { ...like.venueModel } : { kind: 'banquet-chair', frame: 'chrome' },
      seatsAt: table.id
    }
    p.objects.push(chair)
  })
  table.seating = { grouped: table.seating?.grouped ?? true }
  return spots.length
}

/** After a grouped table moves or turns: carry its chairs with it, keeping where each one sits. */
export function followTable(p: Project, table: BoxObj, before: { pos: Vec3; rot: Vec3 }) {
  if (!table.seating?.grouped) return
  const dr = (table.rot.z - before.rot.z) * Math.PI / 180
  if (!dr && table.pos.x === before.pos.x && table.pos.y === before.pos.y && table.pos.z === before.pos.z) return
  const cos = Math.cos(dr), sin = Math.sin(dr)
  for (const c of tableChairs(p, table.id)) {
    if (c.locked) continue
    const dx = c.pos.x - before.pos.x, dy = c.pos.y - before.pos.y
    c.pos = {
      x: Math.round((table.pos.x + dx * cos - dy * sin) * 1000) / 1000,
      y: Math.round((table.pos.y + dx * sin + dy * cos) * 1000) / 1000,
      z: Math.round((c.pos.z + table.pos.z - before.pos.z) * 1000) / 1000
    }
    c.rot = { ...c.rot, z: norm(c.rot.z + table.rot.z - before.rot.z) }
  }
}
