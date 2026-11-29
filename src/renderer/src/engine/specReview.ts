import type { FixtureType, Project, SceneObj, SpeakerType } from '../lib/types'
import { GENERIC_FIXTURES, SPEAKER_TYPES, TRUSS_TYPES, findSpeaker } from '../library/builtin'
import { DB_FIXTURES } from '../library/db/fixtures'
import { LED_PANELS } from '../library/power'
import { LED_RIG } from '../library/db/led'
import { equipmentSnapshots, fixtureForProject, fixtureSpecFields, ledRigSpecs, ledSpecs, originalSpecId, registerSnapshot, snapshotId, speakerSpecs, specValue, type EquipmentSnapshot } from '../library/specRegistry'
import { analyse } from './analysis'
import { fixtureConflicts } from './fixtureClearance'
import { checkPatch } from './patchcheck'
import { syncChordMounts } from './trussChords'
import { planPower } from './power'

export interface SpecDecision { at: string; label: string; from: string; to: string; objects: string[] }
type FixtureSnapshot = { kind: 'fixture'; fixture: FixtureType }
type Spec = EquipmentSnapshot | FixtureSnapshot
const fixtureId = (f: FixtureType) => f.catalogueId ?? f.id

export function catalogueSnapshot(o: SceneObj, speakers: SpeakerType[]): EquipmentSnapshot | undefined {
  if (o.kind === 'truss') {
    const truss = TRUSS_TYPES.find((t) => t.id === originalSpecId(o.typeId))
    return truss && { kind: 'truss', truss }
  }
  if (o.kind === 'speaker') {
    const all = [...speakers, ...SPEAKER_TYPES]
    const speaker = all.find((t) => t.id === originalSpecId(o.typeId))
    if (!speaker || speaker.kind === 'bumper') return undefined
    const ids = new Set([speaker.bumperId, ...(speaker.bumperIds ?? []), o.bumperId && originalSpecId(o.bumperId)])
    return { kind: 'speaker', speaker, frames: [...ids].flatMap((id) => {
      const frame = all.find((t) => t.id === id && t.kind === 'bumper')
      return frame ? [frame] : []
    }) }
  }
  if (o.kind === 'box' && o.led) {
    const panel = LED_PANELS.find((t) => t.id === originalSpecId(o.led!.panelId))
    if (!panel) return undefined
    const ids = new Set([...(panel.rig ?? []), o.led.rigId && originalSpecId(o.led.rigId)])
    return { kind: 'led', panel, hardware: [...ids].flatMap((id) => {
      const item = LED_RIG.find((t) => t.id === id)
      return item ? [item] : []
    }) }
  }
}

const primaryId = (spec: EquipmentSnapshot) => spec.kind === 'speaker' ? spec.speaker.id : spec.kind === 'truss' ? spec.truss.id : spec.panel.id
const pinnedFrame = (spec: Extract<EquipmentSnapshot, { kind: 'speaker' }>, id: string) => {
  const frame = spec.frames.find((item) => item.id === originalSpecId(id))
  return frame ? snapshotId(frame.id, frame) : id
}
const pinnedHardware = (spec: Extract<EquipmentSnapshot, { kind: 'led' }>, id: string) => {
  const rig = spec.hardware.find((item) => item.id === originalSpecId(id))
  return rig ? snapshotId(rig.id, rig) : id
}

function pinObject(o: SceneObj, speakers: SpeakerType[]) {
  const ref = o.kind === 'truss' || o.kind === 'speaker' ? o.typeId : o.kind === 'box' ? o.led?.panelId : undefined
  if (!ref) return
  const stored = o.equipmentSpec
  if (stored && equipmentSnapshots.has(ref)) {
    const storedPrimary = primaryId(stored)
    const known = equipmentSnapshots.get(ref)!
    if (primaryId(known) === storedPrimary) {
      const missingFrame = o.kind === 'speaker' && stored.kind === 'speaker' && o.bumperId &&
        !stored.frames.some((frame) => frame.id === originalSpecId(o.bumperId!))
      const missingRig = o.kind === 'box' && stored.kind === 'led' && o.led?.rigId && o.led.rigId !== o.led.customRig?.id &&
        !stored.hardware.some((item) => item.id === originalSpecId(o.led!.rigId!))
      const rawFrame = o.kind === 'speaker' && o.bumperId && !speakerSpecs.has(o.bumperId)
      const rawRig = o.kind === 'box' && o.led?.rigId && o.led.rigId !== o.led.customRig?.id && !ledRigSpecs.has(o.led.rigId)
      if (!missingFrame && !missingRig && !rawFrame && !rawRig) return
    }
  }
  const ready = !!stored && (primaryId(stored) === originalSpecId(ref) || registerSnapshot(stored) === ref)
  let spec = ready ? stored : equipmentSnapshots.get(ref) ?? catalogueSnapshot(o, speakers)
  if (!spec) return
  if (o.kind === 'speaker' && spec.kind === 'speaker' && o.bumperId && !spec.frames.some((frame) => frame.id === originalSpecId(o.bumperId!))) {
    const frame = [...speakers, ...SPEAKER_TYPES].find((item) => item.id === originalSpecId(o.bumperId!))
    if (frame?.kind === 'bumper') spec = { ...spec, frames: [...spec.frames, frame] }
  }
  if (o.kind === 'box' && spec.kind === 'led' && o.led?.rigId && o.led.rigId !== o.led.customRig?.id &&
    !spec.hardware.some((item) => item.id === originalSpecId(o.led!.rigId!))) {
    const hardware = LED_RIG.find((item) => item.id === originalSpecId(o.led!.rigId!))
    if (hardware) spec = { ...spec, hardware: [...spec.hardware, hardware] }
  }
  o.equipmentSpec = ready && stored === spec ? spec : structuredClone(spec)
  const alias = registerSnapshot(o.equipmentSpec)
  if (o.kind === 'truss' && spec.kind === 'truss') o.typeId = alias
  if (o.kind === 'speaker' && spec.kind === 'speaker') {
    o.typeId = alias
    if (o.bumperId) o.bumperId = pinnedFrame(spec, o.bumperId)
  }
  if (o.kind === 'box' && o.led && spec.kind === 'led') {
    o.led.panelId = alias
    if (o.led.rigId && o.led.rigId !== o.led.customRig?.id) o.led.rigId = pinnedHardware(spec, o.led.rigId)
  }
}

export function pinEquipment(p: Pick<Project, 'objects' | 'variants' | 'crewPlanning'>, speakers: SpeakerType[] = [], deep = false) {
  p.objects.forEach((o) => pinObject(o, speakers))
  if (deep) for (const v of p.variants ?? []) pinEquipment(v.design, speakers, false)
  for (const state of p.crewPlanning?.workStates ?? []) Object.values(state.overrides).forEach((o) => pinObject(o, speakers))
}

export function specLabel(spec: Spec) {
  switch (spec.kind) {
    case 'fixture': return spec.fixture.manufacturer + ' ' + spec.fixture.name
    case 'speaker': return spec.speaker.maker + ' ' + spec.speaker.model
    case 'truss': return spec.truss.maker + ' ' + spec.truss.model
    case 'led': return spec.panel.maker + ' ' + spec.panel.name
  }
}

function sameFixture(a: FixtureType, b: FixtureType) {
  const x = a.gdtfGuid?.replace(/-/g, '').toLowerCase(), y = b.gdtfGuid?.replace(/-/g, '').toLowerCase()
  return x && y ? x === y : fixtureId(a) === fixtureId(b)
}
function comparable(spec: Spec) {
  return spec.kind === 'fixture' ? fixtureSpecFields(spec.fixture) : spec
}
const fingerprint = (spec: Spec) => snapshotId(spec.kind, comparable(spec))

export interface SpecReviewRow { key: string; current: Spec; proposed?: Spec; ids: string[]; sourceCopy: string }
export function specReviewRows(p: Project, speakers: SpeakerType[], fixtures: FixtureType[], revisedFile?: FixtureType) {
  const rows = new Map<string, SpecReviewRow>()
  for (const o of p.objects) {
    let current: Spec | undefined = o.equipmentSpec
    let proposed: Spec | undefined = catalogueSnapshot(o, speakers)
    let sourceCopy = 'Project snapshot'
    if (o.kind === 'fixture') {
      const fixture = p.fixtureTypes[o.typeId]
      if (!fixture) continue
      const library = fixture.source === 'generic' ? GENERIC_FIXTURES : fixture.source === 'database' && !fixture.gdtfPath ? DB_FIXTURES : fixtures
      const replacement = revisedFile && sameFixture(fixture, revisedFile) ? revisedFile
        : [...library].reverse().find((item) => sameFixture(fixture, item))
      current = { kind: 'fixture', fixture }
      proposed = replacement && { kind: 'fixture', fixture: replacement }
      sourceCopy = fixture.gdtfPath ? 'Project GDTF profile' : 'Project fixture definition'
    }
    if (!current) continue
    const key = fingerprint(current) + '/' + (proposed ? fingerprint(proposed) : '-')
    const existing = rows.get(key)
    if (existing) existing.ids.push(o.id)
    else rows.set(key, { key, current, proposed, ids: [o.id], sourceCopy })
  }
  return [...rows.values()].sort((a, b) => Number(hasSpecUpdate(b)) - Number(hasSpecUpdate(a)) || specLabel(a.current).localeCompare(specLabel(b.current)))
}
export const hasSpecUpdate = (row: SpecReviewRow) => !!row.proposed && fingerprint(row.current) !== fingerprint(row.proposed)

const fieldLabels: Record<string, string> = {
  weightKg: 'Weight (kg)', powerW: 'Power (W)', weightPerM: 'Weight (kg/m)', allowMoment: 'Bending limit (kNm)', allowShear: 'Shear limit (kN)',
  dims: 'Dimensions (m)', depth: 'Depth (m)', width: 'Width (m)', chordD: 'Chord diameter (m)', chordT: 'Chord wall (m)', chordSpacing: 'Chord spacing (m)',
  kg: 'Panel or hardware weight (kg)', maxW: 'Maximum power (W)', avgW: 'Typical power (W)', w: 'Width (m)', h: 'Height (m)', pitch: 'Pixel pitch (mm)',
  maxHigh: 'Maximum rows', wllKg: 'Working load limit (kg)', maxBoxes: 'Maximum boxes', modes: 'DMX modes and footprints', rig: 'Rigging specification',
  rigging: 'Rigging notes', layoutOnly: 'Layout only', maxFlownElements: 'Max flown elements', maxSplay: 'Max splay (°)'
}
export function specDifferences(row: SpecReviewRow) {
  if (!row.proposed) return []
  const entries = (spec: Spec): [string, unknown][] => {
    if (spec.kind === 'fixture') return [['Fixture', fixtureSpecFields(spec.fixture)]]
    if (spec.kind === 'truss') return [['Truss', spec.truss]]
    if (spec.kind === 'speaker') return [['Cabinet', spec.speaker], ...spec.frames.map((frame): [string, unknown] => [frame.model, frame])]
    return [['Panel', spec.panel], ...spec.hardware.map((item): [string, unknown] => [item.name, item])]
  }
  const unfold = (sections: [string, unknown][]) => new Map(sections.flatMap(([section, definition]) =>
    Object.entries(definition as Record<string, unknown>).filter(([key]) => key !== 'id').map(([key, value]) => [section + ' · ' + (fieldLabels[key] ?? key), value] as const)))
  const prior = unfold(entries(row.current)), next = unfold(entries(row.proposed))
  const value = (v: unknown) => v === undefined ? '—' : typeof v === 'string' ? v : specValue(v)
  return [...new Set([...prior.keys(), ...next.keys()])].filter((key) => specValue(prior.get(key)) !== specValue(next.get(key)))
    .map((field) => ({ field, before: value(prior.get(field)), after: value(next.get(field)) }))
}

export function previewSpecUpdate(p: Project, row: SpecReviewRow, speakers: SpeakerType[]) {
  const next = structuredClone(p)
  const proposed = row.proposed
  const errors: string[] = []
  const notes: string[] = []
  if (!proposed || !hasSpecUpdate(row)) return undefined
  for (const o of next.objects.filter((object) => row.ids.includes(object.id))) {
    if (o.locked) { errors.push(o.name + ': unlock before accepting the update.'); continue }
    if (o.kind === 'fixture' && proposed.kind === 'fixture') {
      const current = next.fixtureTypes[o.typeId]
      if (!proposed.fixture.modes.some((mode) => mode.name === o.mode)) { errors.push(o.name + ': the current DMX mode is absent from this revision.'); continue }
      const incoming = { ...proposed.fixture, id: fixtureId(current), catalogueId: fixtureId(current), gdtfPath: proposed.fixture.gdtfPath ?? current.gdtfPath }
      const type = fixtureForProject(next.fixtureTypes, incoming)
      next.fixtureTypes[type.id] = type
      o.typeId = type.id
      continue
    }
    if (proposed.kind === 'fixture') continue
    const previous = o.equipmentSpec
    const alias = registerSnapshot(proposed)
    if (o.kind === 'truss' && proposed.kind === 'truss') o.typeId = alias
    if (o.kind === 'speaker' && proposed.kind === 'speaker') {
      const before = findSpeaker(o.typeId, speakers)
      const frameId = o.bumperId ?? before.bumperId ?? before.bumperIds?.[0]
      const frameBefore = frameId && findSpeaker(frameId, speakers)
      const spec = speakerSpecs.get(alias)!
      const frameAfterId = o.bumperId ? pinnedFrame(proposed, o.bumperId) : spec.bumperId ?? spec.bumperIds?.[0]
      const frameAfter = frameAfterId && findSpeaker(frameAfterId, speakers)
      if (frameBefore && frameAfter) {
        const oldKg = frameBefore.weightKg + (o.bumperExt ? frameBefore.rig?.extKg ?? 0 : 0)
        if (Math.abs(o.bumperKg - oldKg) < .001) o.bumperKg = frameAfter.weightKg + (o.bumperExt ? frameAfter.rig?.extKg ?? 0 : 0)
        else notes.push(o.name + ': the manually entered frame weight is retained.')
      }
      o.typeId = alias
      if (o.bumperId) o.bumperId = frameAfterId
    }
    if (o.kind === 'box' && o.led && proposed.kind === 'led') {
      const previousPanel = previous?.kind === 'led' ? previous.panel : undefined
      const panel = ledSpecs.get(alias)!
      const dimensionalChange = previousPanel && (previousPanel.w !== panel.w || previousPanel.h !== panel.h)
      if (dimensionalChange && (o.led.dataRuns?.length || o.led.powerRuns?.length || o.led.hidden?.length)) {
        errors.push(o.name + ': panel dimensions changed. Clear custom panel placement and cabling before applying.')
      }
      if ([o.led.kg, o.led.maxW, o.led.avgW, o.led.panelW, o.led.panelH].some((v) => v !== undefined)) notes.push(o.name + ': object-level panel overrides are retained.')
      o.led.panelId = alias
      if (o.led.rigId && o.led.rigId !== o.led.customRig?.id) o.led.rigId = pinnedHardware(proposed, o.led.rigId)
    }
    o.equipmentSpec = structuredClone(proposed)
  }
  syncChordMounts(next)
  const oldPatch = new Set(checkPatch(p).issues.filter((issue) => issue.level === 'error').map((issue) => issue.text))
  errors.push(...checkPatch(next).issues.filter((issue) => issue.level === 'error' && !oldPatch.has(issue.text)).map((issue) => issue.text))
  const pairKey = (pair: SceneObj[]) => pair.map((o) => o.id).sort().join('/')
  const priorConflicts = new Set(fixtureConflicts(p).map(pairKey))
  if (fixtureConflicts(next).some((pair) => !priorConflicts.has(pairKey(pair)))) errors.push('The update introduces a fixture movement clearance conflict.')
  const before = analyse(p, speakers), after = analyse(next, speakers)
  const known = new Set(before.warnings.map((w) => w.text))
  const warnings = after.warnings.filter((w) => !known.has(w.text)).map((w) => w.text)
  return { next, errors, notes, warnings, before: { weight: before.totals.flownKg, watts: planPower(p).totals.watts },
    after: { weight: after.totals.flownKg, watts: planPower(next).totals.watts }, history: {
      at: new Date().toISOString(), label: specLabel(proposed), from: fingerprint(row.current), to: fingerprint(proposed), objects: row.ids
    } satisfies SpecDecision }
}
