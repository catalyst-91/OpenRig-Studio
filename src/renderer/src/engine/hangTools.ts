// Hang a run of fixtures along a truss in one action: evenly spread or at a fixed pitch, on one
// chord or alternating front and back, each clamped to the chord with its station recorded.
import type { FixtureObj, Project, TrussObj } from '../lib/types'
import { chordLength, chordPosition, defaultChord, trussChords } from './trussChords'
import { makeFixture } from '../lib/store'

export interface HangOptions {
  typeId: string
  /** spread `count` units between the margins, or one every `pitch` metres */
  mode: 'even' | 'pitch'
  count: number
  pitch: number
  /** clear length kept free at each end, m */
  margin: number
  chord?: string
  /** alternate between the two lowest chords (front and back) */
  alternate?: boolean
  /** skip stations already holding a unit within this distance, m */
  avoid?: number
}

/** Stations along the truss for the options (metres from its start). */
export function hangStations(t: TrussObj, o: Pick<HangOptions, 'mode' | 'count' | 'pitch' | 'margin'>): number[] {
  const L = chordLength(t), m = Math.max(0, Math.min(o.margin, L / 2 - 0.05)), usable = L - 2 * m
  if (usable <= 0) return []
  if (o.mode === 'pitch') {
    const pitch = Math.max(0.1, o.pitch), n = Math.floor(usable / pitch + 1e-6) + 1
    const start = m + (usable - (n - 1) * pitch) / 2
    return Array.from({ length: n }, (_, i) => start + i * pitch)
  }
  const n = Math.max(1, Math.round(o.count))
  if (n === 1) return [L / 2]
  // a ring is closed: spread round the full circumference without doubling the seam
  if (t.piece === 'ring') return Array.from({ length: n }, (_, i) => (i * L) / n)
  return Array.from({ length: n }, (_, i) => m + (usable * i) / (n - 1))
}

/** Lowest two chords, front (−Y side) first, for alternating hangs. */
function frontBack(t: TrussObj) {
  const chords = [...trussChords(t)].sort((a, b) => a.z - b.z || a.y - b.y)
  const low = chords.filter((c) => Math.abs(c.z - chords[0].z) < 0.01)
  return low.length >= 2 ? [low[0].id, low[low.length - 1].id] : [chords[0]?.id]
}

/** Fixtures for each truss, ready to add to the project. Units are numbered on from the last fixture id. */
export function hangAlong(p: Project, trusses: TrussObj[], o: HangOptions): FixtureObj[] {
  const out: FixtureObj[] = []
  const work: Project = { ...p, objects: [...p.objects] }
  for (const t of trusses) {
    const stations = hangStations(t, o)
    const pair = o.alternate ? frontBack(t) : [o.chord ?? defaultChord(t)?.id]
    const existing = p.objects.filter((x) => x.trussMount?.trussId === t.id).map((x) => x.trussMount!.station)
    stations.forEach((station, i) => {
      if (o.avoid && existing.some((s) => Math.abs(s - station) < o.avoid!)) return
      const chord = pair[i % pair.length]
      if (!chord) return
      const mount = { trussId: t.id, chord, station }
      const f = makeFixture(work, o.typeId, { x: 0, y: 0, z: 0 }, { trussMount: mount, position: t.name })
      const pos = chordPosition(t, mount, f)
      if (!pos) return
      f.pos = pos
      work.objects.push(f)
      out.push(f)
    })
  }
  return out
}
