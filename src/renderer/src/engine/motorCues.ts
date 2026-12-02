// Motor control cues: lifts grouped as cues (trusses to new trims at a speed), checked through the move.
// Motors on one structure never run perfectly together: one starts a moment late and speeds differ by a
// few per cent. Each cue is sampled through its travel with that lead/lag applied and the frame solved, so
// overloads and slack chains show before the button is pressed. Trims are checked against the chain fitted
// and the clearance to the stage below.
import type { Analysis } from './analysis'
import { liftSample } from './frame3d'
import { rigStack, defaultRig } from '../library/hardware'
import { findHoist } from '../library/builtin'
import type { HoistObj, Project, TrussObj } from '../lib/types'

export interface CueMove { trussId: string; toZ: number }
export interface MotorCue { id: string; name: string; moves: CueMove[]; speedMpm: number; /** moves during the show, over performers or audience */ inShow?: boolean }
export interface MotorCueSettings { cues: MotorCue[]; skewS: number; speedTolPct: number; clearanceM: number }
export const defaultMotorCues = (): MotorCueSettings => ({ cues: [], skewS: 0.5, speedTolPct: 5, clearanceM: 0.5 })

export interface CueStep { t: number; worstHoist?: string; hoistUtil: number; worstMember?: string; memberUtil: number; slack: string[] }
export interface CueResult {
  cue: MotorCue; durationS: number
  motors: { hoistId: string; name: string; truss: string; fromZ: number; toZ: number; travelM: number; timeS: number }[]
  steps: CueStep[]; worstHoistUtil: number; worstMemberUtil: number
  issues: { level: 'error' | 'warn'; text: string }[]
}

/** Motors carrying each truss, from the analysis. */
export function motorsOf(p: Project, a: Analysis, trussId: string): HoistObj[] {
  return p.objects.filter((o): o is HoistObj => o.kind === 'hoist' && a.attached[o.id] === trussId)
}

/** Positions at the end of a cue (which later cues start from). */
export function applyCue(p: Project, a: Analysis, cue: MotorCue): Project {
  const q: Project = { ...p, objects: p.objects.map((o) => ({ ...o, pos: { ...o.pos } })) as Project['objects'] }
  for (const mv of cue.moves) {
    const t = q.objects.find((o) => o.id === mv.trussId) as TrussObj | undefined
    if (!t) continue
    const d = mv.toZ - t.pos.z
    for (const o of q.objects) {
      if (o.id === t.id || (o.kind === 'hoist' && a.attached[o.id] === t.id) || (o.kind !== 'hoist' && a.attached[o.id] === t.id)) o.pos.z += d
    }
  }
  return q
}

function lowestBelow(p: Project, t: TrussObj, a: Analysis) {
  // highest thing standing under the truss footprint: decks, set, risers (not what hangs from this truss)
  const c = Math.cos((t.rot.z * Math.PI) / 180), s = Math.sin((t.rot.z * Math.PI) / 180)
  let top = 0, what = 'the floor'
  for (const o of p.objects) {
    if (o.kind !== 'box' || a.attached[o.id] === t.id || o.pos.z - o.size.z / 2 > t.pos.z) continue
    const along = (o.pos.x - t.pos.x) * c + (o.pos.y - t.pos.y) * s
    const off = Math.abs(-(o.pos.x - t.pos.x) * s + (o.pos.y - t.pos.y) * c)
    const r = Math.hypot(o.size.x, o.size.y) / 2
    if (along > -r && along < t.length + r && off < r + 0.3 && o.pos.z + o.size.z / 2 > top) { top = o.pos.z + o.size.z / 2; what = o.name }
  }
  return { top, what }
}

export function checkCue(p: Project, a: Analysis, cue: MotorCue, s: MotorCueSettings = defaultMotorCues(), samples = 10): CueResult {
  const issues: CueResult['issues'] = []
  const motors: CueResult['motors'] = []
  const v = Math.max(0.1, cue.speedMpm) / 60
  for (const mv of cue.moves) {
    const t = p.objects.find((o) => o.id === mv.trussId) as TrussObj | undefined
    if (!t) { issues.push({ level: 'error', text: 'A move points at a truss that no longer exists.' }); continue }
    const hs = motorsOf(p, a, t.id)
    if (!hs.length) issues.push({ level: 'error', text: `${t.name} has no motors carrying it: it can't be flown in a cue.` })
    const d = mv.toZ - t.pos.z
    for (const h of hs) motors.push({ hoistId: h.id, name: h.name, truss: t.name, fromZ: h.pos.z, toZ: h.pos.z + d, travelM: d, timeS: Math.abs(d) / v })
    // speed and standard: fixed-speed motors run at their one speed; only C1 / automation hoists move over people
    for (const h of hs) {
      const ht = findHoist(h.typeId)
      if (ht.manual || h.typeId === 'deadhang' || h.typeId === 'tower-gs') { issues.push({ level: 'error', text: `${h.name} is a ${ht.name}: it can't run in a motor cue.` }); continue }
      if (ht.maxSpeedMpm ? cue.speedMpm > ht.maxSpeedMpm : Math.abs(cue.speedMpm - (ht.speedMpm ?? 4)) > 0.01) issues.push({ level: 'error', text: ht.maxSpeedMpm ? `${h.name} runs up to ${ht.maxSpeedMpm} m/min; the cue asks for ${cue.speedMpm}.` : `${h.name} is a fixed-speed motor (${ht.speedMpm ?? 4} m/min): the cue can't run at ${cue.speedMpm} m/min.` })
      if (cue.inShow && ht.standard !== 'BGV-C1') issues.push({ level: 'error', text: `${h.name} is ${ht.standard}: moving a load over performers or audience in the show needs BGV-C1 (or equivalent) hoists with load monitoring and a control system.` })
    }
    // trims: chain fitted, stack length, clearance below
    for (const h of hs) {
      const st = rigStack({ ...h, pos: { ...h.pos, z: h.pos.z + d }, rig: h.rig ?? defaultRig(h) })
      for (const w of st?.warnings ?? []) if (!/Less than 300/.test(w)) issues.push({ level: 'error', text: `${h.name} at ${(h.pos.z + d).toFixed(2)} m: ${w}` })
    }
    const below = lowestBelow(p, t, a)
    const hang = Math.max(0, ...p.objects.filter((o) => a.attached[o.id] === t.id && o.kind !== 'hoist').map((o) => t.pos.z - (o.pos.z - (o.kind === 'box' ? o.size.z / 2 : 0.6))))
    const bottom = mv.toZ - 0.3 - hang
    if (bottom - below.top < s.clearanceM) issues.push({ level: bottom < below.top ? 'error' : 'warn', text: `${t.name} at ${mv.toZ.toFixed(2)} m leaves ${(bottom - below.top).toFixed(2)} m over ${below.what} (want ${s.clearanceM} m).` })
  }
  const durationS = Math.max(0, ...motors.map((m) => m.timeS))
  // lead/lag: alternate motors along each truss run early-fast and late-slow
  const sign = new Map<string, number>()
  for (const mv of cue.moves) motorsOf(p, a, mv.trussId).sort((x, y) => x.pos.x - y.pos.x || x.pos.y - y.pos.y).forEach((h, i) => sign.set(h.id, i % 2 ? -1 : 1))
  const steps: CueStep[] = []
  if (motors.length && durationS > 0) {
    for (let k = 1; k <= samples; k++) {
      const t = (durationS * k) / samples
      const offsets: Record<string, number> = {}
      for (const m of motors) {
        const dir = Math.sign(m.travelM), err = sign.get(m.hoistId) ?? 1
        const lead = err > 0 ? v * (1 + s.speedTolPct / 100) * t : v * (1 - s.speedTolPct / 100) * Math.max(0, t - s.skewS)
        offsets[m.hoistId] = dir * Math.min(Math.abs(m.travelM), lead)
      }
      const r = liftSample(p, a, offsets)
      if (!r) continue
      steps.push({ t, worstHoist: r.worstHoist?.name, hoistUtil: r.worstHoist?.util ?? 0, worstMember: r.worstMember?.name, memberUtil: r.worstMember?.util ?? 0, slack: r.slack })
    }
  }
  const worstHoistUtil = Math.max(0, ...steps.map((x) => x.hoistUtil))
  const worstMemberUtil = Math.max(0, ...steps.map((x) => x.memberUtil))
  const wh = steps.find((x) => x.hoistUtil === worstHoistUtil), wm = steps.find((x) => x.memberUtil === worstMemberUtil)
  if (worstHoistUtil > 1 && wh) issues.push({ level: 'error', text: `${wh.worstHoist} reaches ${Math.round(worstHoistUtil * 100)} % of its rating ${wh.t.toFixed(0)} s into the cue, with motors out of step. Slow the cue, or run the trusses in separate cues.` })
  if (worstMemberUtil > 1 && wm) issues.push({ level: 'error', text: `${wm.worstMember} reaches ${Math.round(worstMemberUtil * 100)} % bending ${wm.t.toFixed(0)} s into the cue.` })
  const slack = [...new Set(steps.flatMap((x) => x.slack))]
  if (slack.length) issues.push({ level: 'warn', text: `Chain goes slack during the move on ${slack.slice(0, 6).join(', ')}.` })
  return { cue, durationS, motors, steps, worstHoistUtil, worstMemberUtil, issues }
}

/** Every cue in order, each starting where the last one finished. */
export function checkCues(p: Project, a: Analysis, analyseAt: (q: Project) => Analysis): CueResult[] {
  const s = { ...defaultMotorCues(), ...(p.motorCues ?? {}) }
  const out: CueResult[] = []
  let q = p, qa = a
  for (const cue of s.cues) {
    out.push(checkCue(q, qa, cue, s))
    q = applyCue(q, qa, cue)
    qa = analyseAt(q)
  }
  return out
}

export function cueSheetCsv(results: CueResult[]) {
  const rows = [['Cue', 'Name', 'Motor', 'Truss', 'From (m)', 'To (m)', 'Travel (m)', 'Direction', 'Speed (m/min)', 'Time (s)']]
  results.forEach((r, i) => r.motors.forEach((m) => rows.push([String(i + 1), r.cue.name, m.name, m.truss, m.fromZ.toFixed(3), m.toZ.toFixed(3), Math.abs(m.travelM).toFixed(3), m.travelM > 0 ? 'Up' : m.travelM < 0 ? 'Down' : '—', String(r.cue.speedMpm), m.timeS.toFixed(1)])))
  return rows.map((r) => r.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
}
