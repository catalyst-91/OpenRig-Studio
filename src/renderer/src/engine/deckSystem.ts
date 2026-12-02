// Stage deck construction: module grid, leg positions, bracing and skirts, for drawing decks
// hollow on their legs and for a parts estimate (generic steel decks or a Layher scaffold system).
import type { BoxObj } from '../lib/types'

export type DeckKind = 'generic' | 'layher' | 'solid'
export type SkirtSides = 'none' | 'front' | 'three' | 'all'
export interface DeckSystem {
  kind: DeckKind
  /** module size in plan, m (deck boards / bays) */
  moduleX: number
  moduleY: number
  skirt?: SkirtSides
  skirtColour?: string
}

export const DECK_KINDS: { id: DeckKind; label: string; hint: string }[] = [
  { id: 'generic', label: 'Stage deck on legs', hint: 'Steel or aluminium deck frames on square legs, braced when tall.' },
  { id: 'layher', label: 'Layher scaffold stage', hint: 'Deck panels on Allround scaffold standards with rosettes every 0.5 m, ledgers and diagonals. Check sizes against the Layher catalogue.' },
  { id: 'solid', label: 'Solid block', hint: 'Drawn as a closed box (rostra, built risers).' }
]
export const DECK_MODULES: [number, number][] = [[2, 1], [1, 1], [2, 0.5], [1, 0.5], [2.07, 1.04], [2.57, 1.04], [3.07, 1.04]]

export const TOP_THICKNESS = { generic: 0.1, layher: 0.12 }
export const deckSystemOf = (o: BoxObj): DeckSystem => o.deckSystem ?? { kind: 'generic', moduleX: 2, moduleY: 1 }
/** Decks drawn hollow: stage decks 150 mm or taller with a rectangular or traced plan. */
export const hollowDeck = (o: BoxObj) => o.role === 'deck' && o.size.z >= 0.15 && (!o.shape || o.shape === 'box' || o.shape === 'outline') && deckSystemOf(o).kind !== 'solid' && !o.furnitureParts?.length && !o.model

const inPoly = (x: number, y: number, poly: { x: number; y: number }[]) => {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Leg positions (deck-local, centre origin): every module corner inside the deck, inset from the edge. */
export function deckLegs(o: BoxObj): { x: number; y: number }[] {
  const sys = deckSystemOf(o)
  const w = o.size.x, d = o.size.y
  const nx = Math.max(1, Math.round(w / sys.moduleX)), ny = Math.max(1, Math.round(d / sys.moduleY))
  const inset = 0.06
  const poly = o.shape === 'outline' && o.outline && o.outline.length > 2 ? o.outline.map((q) => ({ x: q.x * w, y: q.y * d })) : null
  const legs: { x: number; y: number }[] = []
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    const x = Math.max(-w / 2 + inset, Math.min(w / 2 - inset, -w / 2 + (w * i) / nx))
    const y = Math.max(-d / 2 + inset, Math.min(d / 2 - inset, -d / 2 + (d * j) / ny))
    if (poly && !inPoly(x, y, poly)) continue
    legs.push({ x, y })
  }
  if (poly) {
    // traced outlines: legs along the edge too, every module length, so curved fronts are supported
    poly.forEach((a, k) => {
      const b = poly[(k + 1) % poly.length], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / sys.moduleX))
      for (let s = 0; s < n; s++) {
        const t = s / n, px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t
        // step inside towards the centroid
        const cx = -px, cy = -py, cl = Math.hypot(cx, cy) || 1
        const q = { x: px + (cx / cl) * inset * 1.5, y: py + (cy / cl) * inset * 1.5 }
        if (!legs.some((l) => Math.hypot(l.x - q.x, l.y - q.y) < Math.min(sys.moduleX, sys.moduleY) * 0.45)) legs.push(q)
      }
    })
  }
  return legs
}

/** Perimeter edges of the plan (deck-local), for skirts and perimeter bracing. */
export function deckEdges(o: BoxObj): { a: { x: number; y: number }; b: { x: number; y: number }; side: 'front' | 'back' | 'left' | 'right' }[] {
  const w = o.size.x, d = o.size.y
  const poly = o.shape === 'outline' && o.outline && o.outline.length > 2 ? o.outline.map((q) => ({ x: q.x * w, y: q.y * d })) : [{ x: -w / 2, y: -d / 2 }, { x: w / 2, y: -d / 2 }, { x: w / 2, y: d / 2 }, { x: -w / 2, y: d / 2 }]
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]
    const nx = b.y - a.y, ny = -(b.x - a.x) // outward normal for counter-clockwise plans
    let area = 0
    poly.forEach((p, k) => { const q = poly[(k + 1) % poly.length]; area += p.x * q.y - q.x * p.y })
    const s = area > 0 ? 1 : -1
    const ox = nx * s, oy = ny * s
    const side: 'front' | 'back' | 'left' | 'right' = Math.abs(oy) >= Math.abs(ox) ? (oy < 0 ? 'front' : 'back') : ox < 0 ? 'left' : 'right'
    return { a, b, side }
  })
}

export const skirtedEdges = (o: BoxObj) => {
  const sides = deckSystemOf(o).skirt ?? 'none'
  if (sides === 'none') return []
  return deckEdges(o).filter((e) => sides === 'all' || e.side === 'front' || (sides === 'three' && e.side !== 'back'))
}

/** Parts estimate for one deck: panels, legs, scaffold ledgers and diagonals, skirt length. */
export function deckParts(o: BoxObj) {
  const sys = deckSystemOf(o)
  const legs = deckLegs(o).length
  const area = o.shape === 'outline' && o.outline ? Math.abs(o.outline.reduce((s, q, i) => { const r = o.outline![(i + 1) % o.outline!.length]; return s + q.x * r.y - r.x * q.y }, 0) / 2) * o.size.x * o.size.y : o.size.x * o.size.y
  const panels = Math.ceil(area / (sys.moduleX * sys.moduleY) - 0.01)
  const legH = Math.max(0, o.size.z - (sys.kind === 'layher' ? TOP_THICKNESS.layher : TOP_THICKNESS.generic))
  const levels = sys.kind === 'layher' ? Math.max(1, Math.floor(legH / 0.5)) : legH > 0.6 ? 1 : 0
  const nx = Math.max(1, Math.round(o.size.x / sys.moduleX)), ny = Math.max(1, Math.round(o.size.y / sys.moduleY))
  const ledgers = sys.kind === 'layher' ? levels * (nx * (ny + 1) + ny * (nx + 1)) : 0
  const perimeterBays = 2 * (nx + ny)
  const diagonals = sys.kind === 'layher' ? Math.ceil(perimeterBays / 2) : legH > 0.6 ? perimeterBays : 0
  const skirt = skirtedEdges(o).reduce((s, e) => s + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), 0)
  return { panels, legs, legLength: legH, ledgers, diagonals, skirtM: skirt, module: `${sys.moduleX} × ${sys.moduleY} m` }
}
