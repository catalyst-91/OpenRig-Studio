import { Euler, Quaternion, Vector3 } from 'three'
import { findTruss } from '../library/builtin'
import type { Project, SceneObj, TrussObj, TrussType, Vec3 } from '../lib/types'

export interface TrussMount {
  trussId: string; chord: string; station: number
  /** how the unit is fixed to the chord: a rated clamp, cable ties (units without a clamp, such as pixel tubes) or magnets */
  fixing?: 'clamp' | 'zip-ties' | 'magnet'
  /** number of cable ties along the unit */
  ties?: number
  side?: 'top' | 'under'
  followAngle?: boolean
}
/** Units usually supplied without a clamp: fixed to truss with ties or brackets. */
export const CLAMPLESS = /pixel\s*(tube|bar|stick)|led\s*(tube|stick|strip)|\btube\b|astera|titan|helios|neon\s*flex|batten\s*tube/i
interface Chord { id: string; label: string; y: number; z: number }

export function sectionChords(type: TrussType, ring = false): Chord[] {
  const s = type.chordSpacing / 2
  const w = type.width === undefined ? s : (type.width - type.chordD) / 2
  const chord = (id: string, label: string, y: number, z: number) => ({ id, label, y, z })
  const near = ring ? 'inner' : '−Y'
  const far = ring ? 'outer' : '+Y'
  if (type.shape === 'pole') return [chord('pole', 'Pole', 0, 0)]
  if (type.shape === 'ladder') return [chord('bottom', 'Bottom', 0, -s), chord('top', 'Top', 0, s)]
  if (type.shape === 'tri') return ring ? [
    chord('top-near', 'Top ' + near, -s, s), chord('top-far', 'Top ' + far, s, s), chord('bottom', 'Bottom centre', 0, -s)
  ] : [
    chord('bottom-near', 'Bottom ' + near, -s, -s * .577), chord('bottom-far', 'Bottom ' + far, s, -s * .577),
    chord('top', 'Top centre', 0, s * 1.155)
  ]
  return [
    chord('bottom-near', 'Bottom ' + near, -w, -s), chord('bottom-far', 'Bottom ' + far, w, -s),
    chord('top-far', 'Top ' + far, w, s), chord('top-near', 'Top ' + near, -w, s),
    ...(type.fifthChord ? [chord('bottom-centre', 'Fifth · bottom centre', 0, -s)] : [])
  ]
}

export const trussChords = (t: TrussObj) => t.piece === 'cube' ? [] : sectionChords(findTruss(t.typeId), t.piece === 'ring')
export const chordLength = (t: TrussObj) => t.piece === 'ring' ? Math.PI * (t.ringDiameter ?? 4) : t.length
const clampStation = (t: TrussObj, value: number) => Math.max(0, Math.min(chordLength(t), Number.isFinite(value) ? value : 0))
const euler = (t: Pick<SceneObj, 'rot'>) => new Euler(t.rot.x * Math.PI / 180, t.rot.y * Math.PI / 180, t.rot.z * Math.PI / 180)
const round = (n: number) => Math.round(n * 1000) / 1000

/** Set the triangle’s apex relative to world vertical without changing the span axis. */
export function triangleRoll(t: TrussObj, apexUp: boolean): Vec3 | undefined {
  const q = new Quaternion().setFromEuler(euler(t))
  const up = new Vector3(0, 0, apexUp ? 1 : -1).applyQuaternion(q.clone().invert())
  if (Math.hypot(up.y, up.z) < .001) return undefined
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.atan2(-up.y, up.z)))
  const rot = new Euler().setFromQuaternion(q)
  return { x: rot.x * 180 / Math.PI, y: rot.y * 180 / Math.PI, z: rot.z * 180 / Math.PI }
}

export function mountingChords(t: TrussObj, side: 'top' | 'under') {
  const rotation = new Quaternion().setFromEuler(euler(t))
  const heights = trussChords(t).map((chord) => ({ chord, z: new Vector3(0, chord.y, chord.z).applyQuaternion(rotation).z }))
  const edge = side === 'top' ? Math.max(...heights.map(({ z }) => z)) : Math.min(...heights.map(({ z }) => z))
  return heights.filter(({ z }) => Math.abs(z - edge) < .002).map(({ chord }) => chord)
}

export function nearestBottomChord(t: TrussObj, station: number, position: Vec3) {
  const bottom = mountingChords(t, 'under')
  if (bottom.length < 2) return bottom[0]
  let best = bottom[0], distance = Infinity
  for (const chord of bottom) {
    const at = chordPosition(t, { trussId: t.id, chord: chord.id, station })
    if (!at) continue
    const gap = Math.hypot(at.x - position.x, at.y - position.y, at.z - position.z)
    if (gap < distance) { distance = gap; best = chord }
  }
  return best
}

export function defaultChord(t: TrussObj) {
  const chords = mountingChords(t, 'under')
  return chords.find((c) => c.id === 'bottom-centre') ?? chords[0]
}

export function fixtureMountRotation(t: TrussObj, m: TrussMount): Vec3 {
  const orient = new Quaternion().setFromEuler(euler(t))
  if (t.piece === 'ring') orient.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), m.station / ((t.ringDiameter ?? 4) / 2) + Math.PI / 2))
  const up = new Vector3(0, 0, 1).applyQuaternion(orient.clone().invert())
  if (Math.hypot(up.y, up.z) >= .001) orient.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.atan2(-up.y, up.z)))
  if (m.side === 'top') orient.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI))
  const rot = new Euler().setFromQuaternion(orient)
  return { x: round(rot.x * 180 / Math.PI), y: round(rot.y * 180 / Math.PI), z: round(rot.z * 180 / Math.PI) }
}

export function hasRingFrameData(truss: TrussObj) {
  const spec = truss.structural
  return !!(truss.piece === 'ring' && spec?.reference.trim() &&
    [spec.momentKNm, spec.shearKN, spec.strongEIkNm2, spec.weakEIkNm2].every((value) =>
      value !== undefined && Number.isFinite(value) && value > 0))
}

export function ringCentreline(truss: TrussObj, station: number) {
  const radius = (truss.ringDiameter ?? 4) / 2
  const angle = station / radius
  return new Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0).applyEuler(euler(truss)).add(truss.pos)
}

export function mountStation(t: TrussObj, pos: Vec3) {
  const q = new Vector3(pos.x - t.pos.x, pos.y - t.pos.y, pos.z - t.pos.z)
    .applyQuaternion(new Quaternion().setFromEuler(euler(t)).invert())
  if (t.piece !== 'ring') return clampStation(t, q.x)
  const angle = Math.atan2(q.y, q.x)
  return ((angle + 2 * Math.PI) % (2 * Math.PI)) * (t.ringDiameter ?? 4) / 2
}

export function chordPosition(t: TrussObj, mount: TrussMount, object?: SceneObj): Vec3 | undefined {
  const chord = trussChords(t).find((c) => c.id === mount.chord)
  if (!chord) return undefined
  const s = clampStation(t, mount.station)
  const type = findTruss(t.typeId)
  const local = new Vector3(s, chord.y, chord.z)
  const top = mount.side === 'top'
  if (t.piece === 'ring') {
    const r = (t.ringDiameter ?? 4) / 2
    const angle = s / r
    local.set((r + chord.y) * Math.cos(angle), (r + chord.y) * Math.sin(angle), local.z)
  }
  const rotation = euler(t)
  const w = local.applyEuler(rotation)
  const axis = (t.piece === 'ring' ? new Vector3(-Math.sin(s / ((t.ringDiameter ?? 4) / 2)), Math.cos(s / ((t.ringDiameter ?? 4) / 2)), 0)
    : new Vector3(1, 0, 0)).applyEuler(rotation)
  const up = new Vector3(0, 0, 1).addScaledVector(axis, -axis.z)
  if (up.lengthSq() < 1e-6) up.set(0, 0, 1).applyEuler(rotation)
  w.addScaledVector(up.normalize(), (top ? 1 : -1) * type.chordD / 2)
  if (object?.kind === 'box') w.sub(new Vector3(0, 0, object.size.z / 2).applyEuler(euler(object)))
  return { x: round(t.pos.x + w.x), y: round(t.pos.y + w.y), z: round(t.pos.z + w.z) }
}

export function syncChordMounts(project: Project) {
  const mounts = project.objects.filter((o) => o.trussMount)
  if (!mounts.length) return
  const trusses = new Map(project.objects.filter((o): o is TrussObj => o.kind === 'truss').map((t) => [t.id, t]))
  for (const o of mounts) {
    const mount = o.trussMount!
    const t = trusses.get(mount.trussId)
    if (!t) continue
    const position = chordPosition(t, mount, o)
    if (position) {
      mount.station = clampStation(t, mount.station)
      o.pos = position
      if (o.kind === 'fixture') {
        if (mount.followAngle) o.rot = fixtureMountRotation(t, mount)
        if (mount.fixing === 'magnet' || mount.fixing === 'zip-ties') continue
        const type = project.fixtureTypes[o.typeId]
        if (!o.clampType && !CLAMPLESS.test((type?.name ?? '') + ' ' + o.name))
          o.clampType = mount.side === 'top' || (type?.weightKg ?? 0) >= 15 ? 'half-coupler' :
            type?.cls === 'moving' ? 'trigger' : 'hook'
      }
    }
  }
}

export function chordDescription(project: Project, object: SceneObj) {
  const mount = object.trussMount
  if (!mount) return ''
  const t = project.objects.find((o): o is TrussObj => o.kind === 'truss' && o.id === mount.trussId)
  const chord = t && trussChords(t).find((c) => c.id === mount.chord)
  return t && chord ? t.name + ' · ' + chord.label + ' · ' + Math.round(mount.station * 1000) + ' mm' : 'Missing chord attachment'
}
