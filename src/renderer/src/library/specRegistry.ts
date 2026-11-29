import type { FixtureType, SpeakerType, TrussType } from '../lib/types'
import type { LedPanel, LedRigItem } from './db/led'

export type EquipmentSnapshot =
  | { kind: 'truss'; truss: TrussType }
  | { kind: 'speaker'; speaker: SpeakerType; frames: SpeakerType[] }
  | { kind: 'led'; panel: LedPanel; hardware: LedRigItem[] }

export function specValue(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(specValue).join(',') + ']'
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    return '{' + Object.keys(object).sort().filter((key) => object[key] !== undefined)
      .map((key) => JSON.stringify(key) + ':' + specValue(object[key])).join(',') + '}'
  }
  return JSON.stringify(value) ?? 'null'
}

export function snapshotId(id: string, value: unknown) {
  let a = 2166136261, b = 5381
  const encoded = specValue(value)
  for (let i = 0; i < encoded.length; i++) {
    const c = encoded.charCodeAt(i)
    a = Math.imul(a ^ c, 16777619)
    b = Math.imul(b, 33) ^ c
  }
  return 'spec:' + id + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

export const trussSpecs = new Map<string, TrussType>()
export const speakerSpecs = new Map<string, SpeakerType>()
export const ledSpecs = new Map<string, LedPanel>()
export const ledRigSpecs = new Map<string, LedRigItem>()
export const equipmentSnapshots = new Map<string, EquipmentSnapshot>()
export const originalSpecIds = new Map<string, string>()
const installed = new WeakMap<EquipmentSnapshot, string>()

export function originalSpecId(id: string) {
  return originalSpecIds.get(id) ?? id
}

export function registerSnapshot(spec: EquipmentSnapshot) {
  const known = installed.get(spec)
  if (known) return known
  const type = spec.kind === 'truss' ? spec.truss : spec.kind === 'speaker' ? spec.speaker : spec.panel
  const alias = snapshotId(type.id, spec)
  installed.set(spec, alias)
  if (equipmentSnapshots.has(alias)) return alias
  originalSpecIds.set(alias, type.id)
  equipmentSnapshots.set(alias, spec)
  if (spec.kind === 'truss') trussSpecs.set(alias, { ...spec.truss, id: alias })
  else if (spec.kind === 'speaker') {
    const frames = new Map(spec.frames.map((frame) => {
      const id = snapshotId(frame.id, frame)
      originalSpecIds.set(id, frame.id)
      speakerSpecs.set(id, { ...frame, id })
      return [frame.id, id]
    }))
    speakerSpecs.set(alias, { ...spec.speaker, id: alias, bumperId: spec.speaker.bumperId && (frames.get(spec.speaker.bumperId) ?? spec.speaker.bumperId),
      bumperIds: spec.speaker.bumperIds?.map((id) => frames.get(id) ?? id) })
  } else {
    const hardware = new Map(spec.hardware.map((item) => {
      const id = snapshotId(item.id, item)
      originalSpecIds.set(id, item.id)
      ledRigSpecs.set(id, { ...item, id })
      return [item.id, id]
    }))
    ledSpecs.set(alias, { ...spec.panel, id: alias, rig: spec.panel.rig?.map((id) => hardware.get(id) ?? id) })
  }
  return alias
}

export function fixtureSpecFields(fixture: FixtureType) {
  const { id, catalogueId, gdtfPath, gdtfRid, ...spec } = fixture
  return spec
}

export function fixtureForProject(types: ProjectFixtures, fixture: FixtureType): FixtureType {
  const current = types[fixture.id]
  if (!current || specValue(fixtureSpecFields(current)) === specValue(fixtureSpecFields(fixture))) return fixture
  const base = fixture.catalogueId ?? fixture.id
  return { ...fixture, id: snapshotId(base, fixtureSpecFields(fixture)), catalogueId: base }
}
type ProjectFixtures = Record<string, FixtureType>
