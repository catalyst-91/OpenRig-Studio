// Crowd capacity and egress: occupants against exit widths (with the largest exit assumed lost), the time
// to clear through each exit, and the walking distance from every seat or standing spot to its nearest exit
// around the stage, tables and set — so a stage or FOH position that blocks an aisle or a door shows up.
// Planning figures (Purple Guide / Green Guide style): the venue's fire strategy and licence govern.
import type { BoxObj, Project, Vec3 } from '../lib/types'
import { audiencePoints } from './sfxSafety'
import { seatObjects } from './sightlines'

export interface Exit { id: string; name: string; x: number; y: number; widthM: number; stairs?: boolean }
export interface EgressSettings { exits: Exit[]; occupants?: number; standingPerM2: number; evacMin?: number; maxTravelM: number; flowPerMMin: number }
export const defaultEgress = (): EgressSettings => ({ exits: [], standingPerM2: 2, maxTravelM: 45, flowPerMMin: 82 })

export interface EgressResult {
  occupants: number; occupantSource: string
  exits: (Exit & { assigned: number; clearMin: number; blockedBy?: string })[]
  totalWidthM: number; usableWidthM: number; neededWidthM: number; evacMin: number
  worstClearMin: number
  travel: { maxM: number; overLimit: number; points: { at: Vec3; m: number }[] }
  grid?: { x0: number; y0: number; cell: number; w: number; h: number; dist: Float64Array; blocked: Uint8Array }
  notes: string[]
}

/** Exits from the egress list and from doors placed off a venue drawing. */
export function allExits(p: Project): Exit[] {
  const set = p.egress?.exits ?? []
  const doors = p.objects.filter((o): o is BoxObj => o.kind === 'box' && o.venueMarker?.kind === 'door')
    .map((d) => ({ id: d.id, name: d.name, x: d.pos.x, y: d.pos.y, widthM: Math.max(d.size.x, d.size.y) }))
  return [...set, ...doors.filter((d) => !set.some((e) => e.id === d.id))]
}

const floorStanding = (o: BoxObj) => o.pos.z - o.size.z / 2 < 0.3 && o.size.z > 0.3 && !o.canopy

export function egress(p: Project, s: EgressSettings = { ...defaultEgress(), ...(p.egress ?? {}) }): EgressResult {
  const notes: string[] = []
  const seats = seatObjects(p)
  const pts = audiencePoints(p)
  const area = p.settings.audio?.audience
  const occupants = s.occupants ?? (seats.length ? seats.length : area ? Math.round((area.x1 - area.x0) * (area.y1 - area.y0) * s.standingPerM2) : 0)
  const occupantSource = s.occupants !== undefined ? 'entered' : seats.length ? `${seats.length} seats` : area ? `standing area at ${s.standingPerM2} per m²` : 'none'
  const outdoor = !!p.weather?.on
  const evacMin = s.evacMin ?? (outdoor ? 8 : seats.length ? 2.5 : 2)
  const exits = allExits(p)
  const totalWidthM = exits.reduce((a, e) => a + e.widthM, 0)
  const usableWidthM = exits.length > 1 ? totalWidthM - Math.max(...exits.map((e) => e.widthM)) : totalWidthM
  const neededWidthM = occupants / (s.flowPerMMin * evacMin)
  if (!exits.length) notes.push('No exits entered. Add the venue\'s exits (position and clear width) to check capacity and travel distances.')
  else if (usableWidthM < neededWidthM) notes.push(`With the widest exit lost, ${usableWidthM.toFixed(1)} m of exit width remains; ${occupants} people need ${neededWidthM.toFixed(1)} m to clear in ${evacMin} min. Reduce capacity or add exit width.`)
  if (exits.length === 1 && occupants > 60) notes.push('Only one exit: most guidance needs at least two independent exits for more than 60 people.')

  // walking distance on a 0.5 m grid around obstacles (seats are passable but slow, as moving along a row)
  const obstacles = p.objects.filter((o): o is BoxObj => o.kind === 'box' && floorStanding(o) && !seats.includes(o) && !o.venueMarker?.kind?.includes('door'))
  const all = [...pts, ...exits.map((e) => ({ x: e.x, y: e.y, z: 0 }))]
  const out: EgressResult = { occupants, occupantSource, exits: [], totalWidthM, usableWidthM, neededWidthM, evacMin, worstClearMin: 0, travel: { maxM: 0, overLimit: 0, points: [] }, notes }
  if (!all.length || !exits.length) { out.exits = exits.map((e) => ({ ...e, assigned: 0, clearMin: 0 })); return out }
  const cell = 0.5
  const x0 = Math.min(...all.map((q) => q.x)) - 3, x1 = Math.max(...all.map((q) => q.x)) + 3
  const y0 = Math.min(...all.map((q) => q.y)) - 3, y1 = Math.max(...all.map((q) => q.y)) + 3
  const w = Math.ceil((x1 - x0) / cell), h = Math.ceil((y1 - y0) / cell)
  if (w * h > 400000) { notes.push('Area too large for the walking-distance grid; straight-line distances used.'); }
  const blocked = new Uint8Array(w * h), slow = new Uint8Array(w * h)
  const owner = new Map<number, string>()
  const mark = (b: BoxObj, arr: Uint8Array, pad: number) => {
    const c = Math.cos((b.rot.z * Math.PI) / 180), sn = Math.sin((b.rot.z * Math.PI) / 180)
    const r = Math.hypot(b.size.x, b.size.y) / 2 + pad
    for (let j = Math.max(0, Math.floor((b.pos.y - r - y0) / cell)); j <= Math.min(h - 1, Math.ceil((b.pos.y + r - y0) / cell)); j++)
      for (let i = Math.max(0, Math.floor((b.pos.x - r - x0) / cell)); i <= Math.min(w - 1, Math.ceil((b.pos.x + r - x0) / cell)); i++) {
        const dx = x0 + (i + 0.5) * cell - b.pos.x, dy = y0 + (j + 0.5) * cell - b.pos.y
        const lx = dx * c + dy * sn, ly = -dx * sn + dy * c
        if (Math.abs(lx) <= b.size.x / 2 + pad && Math.abs(ly) <= b.size.y / 2 + pad) { arr[j * w + i] = 1; if (arr === blocked && !owner.has(j * w + i)) owner.set(j * w + i, b.name) }
      }
  }
  if (w * h <= 400000) { for (const b of obstacles) mark(b, blocked, 0.05); for (const b of seats) mark(b, slow, 0) }
  const idx = (q: { x: number; y: number }) => { const i = Math.max(0, Math.min(w - 1, Math.floor((q.x - x0) / cell))), j = Math.max(0, Math.min(h - 1, Math.floor((q.y - y0) / cell))); return j * w + i }
  // Dijkstra from every exit at once, remembering which exit each cell drains to
  const dist = new Float64Array(w * h).fill(Infinity), via = new Int16Array(w * h).fill(-1)
  const heap: [number, number][] = []
  const push = (d: number, k: number) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const pa = (i - 1) >> 1; if (heap[pa][0] <= heap[i][0]) break; [heap[pa], heap[i]] = [heap[i], heap[pa]]; i = pa } }
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m } } return top }
  const exitInfo = exits.map((e) => ({ ...e, assigned: 0, clearMin: 0, blockedBy: undefined as string | undefined }))
  exits.forEach((e, n) => {
    const k = idx(e)
    if (blocked[k]) exitInfo[n].blockedBy = owner.get(k)
    else { dist[k] = 0; via[k] = n; push(0, k) }
  })
  for (const ex of exitInfo) if (ex.blockedBy) notes.push(`${ex.name} is blocked by ${ex.blockedBy}: move it clear, or the exit does not count.`)
  const steps = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]
  while (heap.length) {
    const [d, k] = pop()
    if (d > dist[k]) continue
    const i = k % w, j = (k / w) | 0
    for (const [di, dj, c] of steps) {
      const ni = i + di, nj = j + dj
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue
      const nk = nj * w + ni
      if (blocked[nk]) continue
      if (di && dj && (blocked[j * w + ni] || blocked[nj * w + i])) continue // no squeezing past corners
      const nd = d + c * cell * (slow[nk] ? 2 : 1)
      if (nd < dist[nk]) { dist[nk] = nd; via[nk] = via[k]; push(nd, nk) }
    }
  }
  const share = pts.length ? occupants / pts.length : 0
  for (const q of pts) {
    const k = idx(q)
    const m = dist[k]
    out.travel.points.push({ at: q, m: Number.isFinite(m) ? m : Infinity })
    if (via[k] >= 0) exitInfo[via[k]].assigned += share
  }
  const finite = out.travel.points.filter((t) => Number.isFinite(t.m))
  out.travel.maxM = finite.length ? Math.max(...finite.map((t) => t.m)) : 0
  out.travel.overLimit = out.travel.points.filter((t) => t.m > s.maxTravelM).length
  const trapped = out.travel.points.length - finite.length
  if (trapped) notes.push(`${trapped} audience positions have no route to an exit: something closes them in.`)
  if (out.travel.overLimit) notes.push(`${out.travel.overLimit} positions are more than ${s.maxTravelM} m walk from an exit (furthest ${out.travel.maxM.toFixed(0)} m).`)
  for (const e of exitInfo) { e.assigned = Math.round(e.assigned); e.clearMin = e.widthM > 0 ? e.assigned / (s.flowPerMMin * (e.stairs ? 66 / 82 : 1) * e.widthM) : Infinity }
  out.exits = exitInfo
  out.worstClearMin = Math.max(0, ...exitInfo.filter((e) => !e.blockedBy).map((e) => e.clearMin))
  if (out.worstClearMin > evacMin) { const e = exitInfo.reduce((a, b) => (b.clearMin > a.clearMin ? b : a)); notes.push(`${e.name} takes ${e.clearMin.toFixed(1)} min to clear its ${e.assigned} people (target ${evacMin} min): the nearest-exit split is uneven, so direct people to other exits or widen it.`) }
  out.grid = { x0, y0, cell, w, h, dist, blocked }
  return out
}

/** Plan of walking distances: green near an exit to red at the limit, obstacles grey, exits marked. */
export function egressSvg(r: EgressResult, maxM: number, width = 900) {
  const g = r.grid
  if (!g) return ''
  const s = Math.min(width / (g.w * g.cell), 3000 / (g.h * g.cell))
  const W = g.w * g.cell * s, H = g.h * g.cell * s
  const parts: string[] = []
  // one rect per horizontal run of the same colour band keeps the drawing small
  const band = (k: number) => (g.blocked[k] ? -1 : Number.isFinite(g.dist[k]) ? Math.min(12, Math.floor((g.dist[k] / maxM) * 12)) : -2)
  const ch = (g.cell * s + 0.3).toFixed(1)
  for (let j = 0; j < g.h; j++) {
    let i = 0
    while (i < g.w) {
      const b = band(j * g.w + i)
      let e = i + 1
      while (e < g.w && band(j * g.w + e) === b) e++
      if (b !== -2) {
        const fill = b === -1 ? 'fill="#8a9099"' : `fill="hsl(${(120 * (1 - b / 12)).toFixed(0)},65%,${b >= 12 ? 40 : 55}%)" opacity="0.55"`
        parts.push(`<rect x="${(i * g.cell * s).toFixed(1)}" y="${(H - (j + 1) * g.cell * s).toFixed(1)}" width="${((e - i) * g.cell * s + 0.3).toFixed(1)}" height="${ch}" ${fill}/>`)
      }
      i = e
    }
  }
  for (const e of r.exits) {
    const x = (e.x - g.x0) * s, y = H - (e.y - g.y0) * s
    parts.push(`<rect x="${x - (e.widthM * s) / 2}" y="${y - 3}" width="${e.widthM * s}" height="6" fill="${e.blockedBy ? '#c0392b' : '#1e8e3e'}"/><text x="${x}" y="${y - 6}" font-size="11" text-anchor="middle" font-family="Helvetica">${e.name.replace(/[<&>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</text>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" width="${W.toFixed(0)}" height="${H.toFixed(0)}">${parts.join('')}</svg>`
}
