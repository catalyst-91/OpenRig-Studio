// Doors on a venue plan, read from the standard symbol: a quarter-circle swing arc from the hinge,
// usually with the door leaf drawn open at 90°. Two arcs that meet in the middle are a double door.
import type { DrawingPoint, PdfPlanShape, VenueDrawingMark } from './venueDrawing'

interface Swing { hinge: DrawingPoint; closed: DrawingPoint; open: DrawingPoint; r: number; leaf: boolean }
const dist = (a: DrawingPoint, b: DrawingPoint) => Math.hypot(a.x - b.x, a.y - b.y)

/** A 90° arc: returns the hinge (arc centre) and radius when every point lies on it. */
export function quarterArc(points: DrawingPoint[]): { hinge: DrawingPoint; r: number; a: DrawingPoint; b: DrawingPoint } | null {
  if (points.length < 3) return null
  const a = points[0], b = points[points.length - 1]
  const chord = dist(a, b)
  if (chord < 1e-6) return null
  const r = chord / Math.SQRT2
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const px = -(b.y - a.y) / 2, py = (b.x - a.x) / 2 // half the chord, turned 90°
  for (const s of [1, -1]) {
    const hinge = { x: m.x + s * px, y: m.y + s * py }
    if (points.every((p) => Math.abs(dist(p, hinge) - r) < r * 0.07)) {
      // the arc must bulge away from the hinge (its middle point is further from the chord than the hinge side)
      const mid = points[Math.floor(points.length / 2)]
      if ((mid.x - m.x) * (hinge.x - m.x) + (mid.y - m.y) * (hinge.y - m.y) < 0) return { hinge, r, a, b }
    }
  }
  return null
}

/**
 * Door marks in page points. `mPerPt` converts to metres for the size check (leaf 0.55–1.35 m).
 * The mark's angle runs along the wall; `swing` is the side the door opens to (+1 left of that direction).
 */
export function doorMarks(shapes: PdfPlanShape[], mPerPt: number, uid: () => string): VenueDrawingMark[] {
  const lines = shapes.filter((s) => s.endpoints && s.stroke)
  const swings: Swing[] = []
  for (const s of shapes) {
    if (!s.points || !s.stroke || s.points.length < 3 || (!s.curved && s.points.length < 5)) continue
    const arc = quarterArc(s.points)
    if (!arc) continue
    const metres = arc.r * mPerPt
    if (metres < 0.55 || metres > 1.35) continue
    const tol = arc.r * 0.12
    // the door leaf: a straight line from the hinge to one end of the arc
    let open: DrawingPoint | undefined
    for (const l of lines) {
      const [p, q] = l.endpoints!
      for (const [h, e] of [[p, q], [q, p]]) {
        if (dist(h, arc.hinge) > tol) continue
        if (dist(e, arc.a) < tol) open = arc.a
        else if (dist(e, arc.b) < tol) open = arc.b
      }
      if (open) break
    }
    // without a leaf, the closed end lies along a wall line through the hinge
    if (!open) {
      const along = (e: DrawingPoint) => lines.some((l) => {
        const [p, q] = l.endpoints!, L = dist(p, q)
        if (L < arc.r * 0.8) return false
        const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L
        const off = Math.abs((arc.hinge.x - p.x) * uy - (arc.hinge.y - p.y) * ux)
        const dx = (e.x - arc.hinge.x) / arc.r, dy = (e.y - arc.hinge.y) / arc.r
        return off < tol && Math.abs(dx * ux + dy * uy) > 0.95
      })
      open = along(arc.a) && !along(arc.b) ? arc.b : arc.a
    }
    const closed = open === arc.a ? arc.b : arc.a
    if (swings.some((w) => dist(w.hinge, arc.hinge) < tol && dist(w.closed, closed) < tol)) continue
    swings.push({ hinge: arc.hinge, closed, open, r: arc.r, leaf: true })
  }
  // pair double doors: two leaves whose closed ends meet
  const used = new Set<Swing>()
  const marks: VenueDrawingMark[] = []
  let n = 0
  for (const s of swings) {
    if (used.has(s)) continue
    const pair = swings.find((o) => o !== s && !used.has(o) && dist(o.closed, s.closed) < Math.max(s.r, o.r) * 0.15 &&
      Math.abs(o.r - s.r) < Math.max(s.r, o.r) * 0.35)
    const from = s.hinge, to = pair ? pair.hinge : s.closed
    const angle = -Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI // y-down page → y-up local
    // which side of the wall the leaf opens to, in local (y-up) terms
    const wx = to.x - from.x, wy = -(to.y - from.y), ox = s.open.x - s.hinge.x, oy = -(s.open.y - s.hinge.y)
    used.add(s); if (pair) used.add(pair)
    n++
    marks.push({ id: uid(), kind: 'door', label: (pair ? 'Double door ' : 'Door ') + n, source: 'symbol',
      x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, width: dist(from, to), angle, leaves: pair ? 2 : 1, swing: wx * oy - wy * ox >= 0 ? 1 : -1 })
  }
  return marks
}
