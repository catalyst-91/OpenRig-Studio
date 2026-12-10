import { syncChordMounts } from './trussChords'
import { projectionPlan } from './projection'
import { PROJECTORS } from '../library/db/projectors'
import type { Project, SpeakerType, Underlay, Vec3 } from '../lib/types'
import { bumpersFor, findSpeaker, SPEAKER_TYPES } from '../library/builtin'
import { LED_PANELS } from '../library/power'
import { analyse, arrayGeometry, balancedPickOffset } from './analysis'
import { ledBuild, elecOf } from './led'
import { circuitNames, objectWatts, planPower } from './power'
import { checkPatch, footprintOf } from './patchcheck'
import { fixtureConflicts } from './fixtureClearance'

export interface IssueRecord { revision: string; at: string; file: string; signatures: Record<string, string>; snapshot?: import('./revisions').ShowRevision; departments?: Partial<Record<import('./showDay').Department, string>> }

export async function issueSignatures(p: Project, speakers: SpeakerType[]) {
  const { issues, revisions, showDay, ...content } = p
  const common = { ...content.titleBlock, values: { ...content.titleBlock.values, revision: undefined } }
  const data = {
    Drawings: { ...content, titleBlock: common, speakers },
    Console: [p.objects, p.fixtureTypes, speakers],
    'Crew paperwork': { ...content, titleBlock: common, speakers, revisions }
  }
  return Object.fromEntries(await Promise.all(Object.entries(data).map(async ([name, input]) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)))
    return [name, Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')]
  })))
}

export interface Point2 { x: number; y: number }
export interface AlignmentPair { source: Point2; target: Point2 }
export function fitAlignment(pairs: AlignmentPair[], scaleDrawing: boolean) {
  if (pairs.length !== 3 || pairs.some(({ source, target }) => ![source.x, source.y, target.x, target.y].every(Number.isFinite))) throw new Error('Enter three finite point pairs.')
  const centre = (points: Point2[]) => ({ x: points.reduce((n, p) => n + p.x, 0) / points.length, y: points.reduce((n, p) => n + p.y, 0) / points.length })
  const source = centre(pairs.map((p) => p.source)), target = centre(pairs.map((p) => p.target))
  const terms = pairs.map((p) => ({ x: p.source.x - source.x, y: p.source.y - source.y, u: p.target.x - target.x, v: p.target.y - target.y }))
  const sum = (fn: (t: typeof terms[number]) => number) => terms.reduce((n, t) => n + fn(t), 0)
  const dot = sum((t) => t.x * t.u + t.y * t.v), cross = sum((t) => t.x * t.v - t.y * t.u)
  const spread = sum((t) => t.x ** 2 + t.y ** 2)
  if (spread < 1e-8 || Math.hypot(dot, cross) < 1e-8) throw new Error('Use well-separated reference points on both drawings.')
  const angle = Math.atan2(cross, dot), scale = scaleDrawing ? Math.hypot(dot, cross) / spread : 1
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale
  const offset = { x: target.x - source.x * c + source.y * s, y: target.y - source.x * s - source.y * c }
  const errors = pairs.map(({ source, target }) => Math.hypot(source.x * c - source.y * s + offset.x - target.x, source.x * s + source.y * c + offset.y - target.y))
  return { rotation: angle * 180 / Math.PI, scale, offset, errors, rms: Math.hypot(...errors) / Math.sqrt(errors.length) }
}

export function alignedUnderlay(u: Underlay, alignment: ReturnType<typeof fitAlignment>): Underlay {
  const { scale, rotation, offset } = alignment
  const scaleLayers = (layers?: Record<string, number[]>) => layers && Object.fromEntries(Object.entries(layers).map(([name, values]) => [name, values.map((n) => n * scale)]))
  return { ...u, rotation, offset, widthM: u.widthM && u.widthM * scale, heightM: u.heightM && u.heightM * scale,
    scanPoints: scale === 1 ? u.scanPoints : u.scanPoints?.map((n) => n * scale),
    segments: scaleLayers(u.segments), segments3D: scaleLayers(u.segments3D),
    link: u.link?.dxf ? { ...u.link, dxf: { ...u.link.dxf, scale: u.link.dxf.scale * scale } } : u.link,
    revision: u.revision && { ...u.revision, added: u.revision.added.map((n) => n * scale), removed: u.revision.removed.map((n) => n * scale) },
    venueDrawing: u.venueDrawing && { ...u.venueDrawing,
      marks: u.venueDrawing.marks.map((mark) => ({ ...mark, x: mark.x * scale, y: mark.y * scale,
        width: mark.width == null ? undefined : mark.width * scale, height: mark.height == null ? undefined : mark.height * scale })),
      bar: u.venueDrawing.bar && { ...u.venueDrawing.bar,
        from: { x: u.venueDrawing.bar.from.x * scale, y: u.venueDrawing.bar.from.y * scale },
        to: { x: u.venueDrawing.bar.to.x * scale, y: u.venueDrawing.bar.to.y * scale } } },
    rigPoints: u.rigPoints?.map((p) => ({ ...p, x: p.x * scale, y: p.y * scale })) }
}

export interface ProjectorSubstitution { weightKg?: number; powerW?: number; size?: Partial<Vec3> }

export function substituteEquipment(p: Project, id: string, replacement: string, mode: string, user: SpeakerType[], physical?: ProjectorSubstitution) {
  const next = structuredClone(p)
  const o = next.objects.find((o) => o.id === id)
  if (!o || o.locked) throw new Error('Select an unlocked fixture, speaker or LED wall.')
  const projectionErrors: string[] = []
  let metrics: (project: Project) => string[] = () => []
  if (o.kind === 'fixture') {
    const type = next.fixtureTypes[replacement]
    if (!type?.modes.some((m) => m.name === mode)) throw new Error('Select a model and compatible DMX mode.')
    o.typeId = replacement; o.mode = mode
    metrics = (project) => {
      const f = project.objects.find((t) => t.id === id)
      if (f?.kind !== 'fixture') return []
      return [footprintOf(project, f) + ' DMX slots', (project.fixtureTypes[f.typeId]?.weightKg ?? 0) + f.clampKg + ' kg including clamp', (objectWatts(project, f) ?? 0) + ' W']
    }
  } else if (o.kind === 'speaker') {
    const type = [...user, ...SPEAKER_TYPES].find((t) => t.id === replacement && t.kind !== 'bumper')
    if (!type) throw new Error('Select a speaker model.')
    if (o.count > 1 && type.kind !== findSpeaker(o.typeId, user).kind) throw new Error('Choose a speaker of the same kind for a multi-box array.')
    o.typeId = replacement
    const frame = bumpersFor(type, user)[0]
    o.bumperId = frame?.id; o.bumperKg = frame?.weightKg ?? 0
    o.bumperExt = false; o.framePickHoles = undefined; o.acousticBands = undefined
    o.pickMode = 'single'; o.pickSpacing = frame?.rig?.pickSpanM ?? 0
    o.pickOffset = balancedPickOffset(o, user)
    metrics = (project) => {
      const a = project.objects.find((t) => t.id === id)
      if (a?.kind !== 'speaker') return []
      const g = arrayGeometry(a, user)
      return [g.totalKg.toFixed(1) + ' kg including frame', (objectWatts(project, a) ?? 0) + ' W', findSpeaker(a.typeId, user).model]
    }
  } else if (o.kind === 'box' && o.projection) {
    const model = PROJECTORS.find((item) => item.id === replacement)
    if (!model?.lenses.some((lens) => lens.name === mode)) throw new Error('Choose a projector and a compatible lens.')
    o.projection = { ...o.projection, model: model.id, lens: mode }
    if ([physical?.weightKg, physical?.powerW].some((value) => value != null && (!Number.isFinite(value) || value < 0)))
      throw new Error('Enter finite, non-negative installed weight and maximum draw.')
    if (Object.values(physical?.size ?? {}).some((value) => !Number.isFinite(value) || value <= 0))
      throw new Error('Enter positive projector dimensions.')
    for (const unit of next.objects) {
      if (unit.kind !== 'box' || unit.projectorSource?.id !== id || !physical) continue
      if (physical.weightKg == null && physical.powerW == null && !Object.keys(physical.size ?? {}).length) continue
      if (unit.locked) throw new Error('Unlock placed projectors before changing their physical properties.')
      if (physical.weightKg != null) unit.weightKg = physical.weightKg
      if (physical.powerW != null) unit.powerW = physical.powerW
      if (physical.size) unit.size = { ...unit.size, ...physical.size }
    }
    const build = projectionPlan(o.size.x, o.projection.surface === 'top' ? o.size.y : o.size.z, o.projection)
    if (!build?.fits) projectionErrors.push('The selected lens cannot cover the target at its current throw distance.')
    metrics = (project) => {
      const surface = project.objects.find((item) => item.id === id)
      if (surface?.kind !== 'box' || !surface.projection) return []
      const cfg = surface.projection
      const plan = projectionPlan(surface.size.x, cfg.surface === 'top' ? surface.size.y : surface.size.z, cfg)
      const analyseMounts = analyse(project, user).attached
      const units = project.objects.filter((item) => item.kind === 'box' && item.projectorSource?.id === id)
      return plan ? [plan.name + ' · ' + plan.selected.name, cfg.distanceM.toFixed(2) + ' m throw (' + plan.near.toFixed(2) + '–' + plan.far.toFixed(2) + ' m lens range)',
        plan.rasterWidth + ' × ' + plan.rasterHeight + ' px', plan.blendPxX + ' × ' + plan.blendPxY + ' px blend',
        units.length + ' placed projectors · ' + units.reduce((sum, item) => sum + (item.kind === 'box' ? item.weightKg : 0), 0).toFixed(1) + ' kg · ' + units.reduce((sum, item) => sum + (item.powerW ?? 0), 0) + ' W entered',
        ...units.map((unit) => unit.name + ' · ' + (project.objects.find((item) => item.id === analyseMounts[unit.id])?.name ?? 'no modelled support'))] : []
    }
  } else if (o.kind === 'box' && o.led && LED_PANELS.some((panel) => panel.id === replacement)) {
    if (o.led.canvasLeader || next.objects.some((other) => other.kind === 'box' && other.led?.canvasLeader === o.id)) throw new Error('Detach this wall from its shared LED canvas before changing panel type.')
    o.led = { ...o.led, panelId: replacement, bendDeg: undefined, panelW: undefined, panelH: undefined, maxW: undefined, avgW: undefined, kg: undefined,
      rigId: undefined, dataRuns: undefined, powerRuns: undefined, hidden: undefined, portRoutes: undefined, canvasPortRoutes: undefined, dataLimit: undefined, powerLimit: undefined }
    metrics = (project) => {
      const wall = project.objects.find((t) => t.id === id)
      const led = wall?.kind === 'box' && ledBuild(wall, elecOf(project.power))
      return led ? [led.n + ' panels · ' + led.resW + ' × ' + led.resH + ' px', led.totalKg.toFixed(1) + ' kg', led.maxW + ' W maximum', led.dataRuns.length + ' data / ' + led.powerRuns.length + ' power runs'] : []
    }
  } else throw new Error('Choose a compatible replacement.')
  syncChordMounts(next)
  const old = new Set(analyse(p, user).warnings.map((w) => w.id + ':' + w.text))
  const findings = analyse(next, user).warnings.filter((w) => !old.has(w.id + ':' + w.text) && w.level !== 'info')
  const warnings = findings.filter((w) => w.level !== 'error').map((w) => w.text)
  if (o.kind === 'box' && o.projection) warnings.push('Compare the new body and mounting hardware against the physical installation. Blank physical inputs keep the values on the placed projectors.')
  const priorPatch = new Set(checkPatch(p).issues.filter((w) => w.level === 'error').map((w) => w.text))
  const errors = [...projectionErrors, ...findings.filter((w) => w.level === 'error').map((w) => w.text), ...checkPatch(next).issues.filter((w) => w.level === 'error' && !priorPatch.has(w.text)).map((w) => w.text)]
  const pairKey = (pair: { id: string }[]) => pair.map((f) => f.id).sort().join('/')
  const conflicts = new Set(fixtureConflicts(p).map(pairKey))
  if (fixtureConflicts(next).some((pair) => !conflicts.has(pairKey(pair)))) errors.push('The replacement creates a pan/tilt clearance conflict.')
  const previousPower = planPower(p)
  const nextPower = planPower(next)
  const powerWarnings = new Set(previousPower.warnings)
  warnings.push(...nextPower.warnings.filter((w) => !powerWarnings.has(w)))
  const circuits = (project: Project, plan: typeof previousPower) => {
    const names = circuitNames(plan)
    if (o.kind === 'box' && o.projection) return project.objects.flatMap((unit) =>
      unit.kind === 'box' && unit.projectorSource?.id === id ? [unit.name + ' power · ' + (names[unit.id] ?? 'unassigned')] : [])
    return ['Power circuit: ' + (names[id] ?? 'unassigned')]
  }
  return { next, before: [...metrics(p), ...circuits(p, previousPower)], after: [...metrics(next), ...circuits(next, nextPower)], warnings, errors }
}
