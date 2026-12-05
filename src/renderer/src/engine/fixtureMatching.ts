import type { FixtureObj, FixtureType, Project } from '../lib/types'

const key = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')

function names(type: FixtureType) {
  const maker = key(type.manufacturer)
  return [type.name, type.shortName ?? ''].map((name) => {
    const model = key(name).replace(/^robin(?=[a-z])/, '')
    return maker && model.startsWith(maker) && model.length > maker.length + 2 ? model.slice(maker.length) : model
  }).filter((name) => name.length >= 4)
}

/** Match equivalent model spellings while retaining suffixes that distinguish variants. */
export function sameFixtureModel(a: FixtureType, b: FixtureType) {
  const maker = (name: string) => key(name).replace(/(?:lighting|professional|lights)$/, '')
  const x = maker(a.manufacturer), y = maker(b.manufacturer)
  if (x && y && x !== y && !['generic', 'unknown'].some((k) => k === x || k === y)) return false
  return names(a).some((name) => names(b).includes(name))
}

export function fixtureReplacementMode(object: FixtureObj, original: FixtureType, replacement: FixtureType) {
  const before = original.modes.find((mode) => mode.name === object.mode)
  const exact = replacement.modes.find((mode) => key(mode.name) === key(object.mode) &&
    (!object.address || before?.footprint === mode.footprint))
  const sameSize = before && replacement.modes.filter((mode) => mode.footprint === before.footprint)
  return exact ?? (sameSize?.length === 1 ? sameSize[0] : undefined) ?? (!object.address ? replacement.modes[0] : undefined)
}

export function planFixtureReplacements(project: Project, candidates: FixtureType[]) {
  return project.objects.flatMap((fixture) => {
    if (fixture.kind !== 'fixture') return []
    const before = project.fixtureTypes[fixture.typeId]
    if (!before) return []
    const matches = candidates.filter((type) => sameFixtureModel(before, type))
    if (matches.length !== 1) return []
    const type = matches[0]
    return [{ fixture, type, mode: fixtureReplacementMode(fixture, before, type) }]
  })
}
