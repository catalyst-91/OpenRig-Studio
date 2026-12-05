import type { BoxObj, FixtureObj, FixtureType, Project } from '../lib/types'

export function effectProfile(box: BoxObj): FixtureType {
  return {
    id: 'effect:' + box.id, name: box.name, manufacturer: 'Custom FX',
    source: 'generic', cls: 'other', weightKg: box.weightKg,
    dims: { w: box.size.x, d: box.size.y, h: box.size.z },
    modes: [{ name: 'Custom', footprint: 1, channels: ['Channel 1'] }]
  }
}

/** The fixture record carries console patch data. Its parent box carries the physical unit. */
export function syncEffectFixtures(project: Project) {
  const boxes = new Map(project.objects.filter((object): object is BoxObj => object.kind === 'box').map((box) => [box.id, box]))
  project.objects = project.objects.filter((object) => object.kind !== 'fixture' || !object.effectFixtureFor || boxes.has(object.effectFixtureFor))
  for (const fixture of project.objects) {
    if (fixture.kind !== 'fixture' || !fixture.effectFixtureFor) continue
    const box = boxes.get(fixture.effectFixtureFor)!
    fixture.name = box.name
    fixture.pos = { ...box.pos }
    fixture.rot = { ...box.rot }
    fixture.layer = box.layer
    fixture.cls = box.cls
  }
}

export function effectFixture(project: Project, id: string): FixtureObj | undefined {
  return project.objects.find((object): object is FixtureObj => object.kind === 'fixture' && object.effectFixtureFor === id)
}

export function effectChannels(text: string, footprint: number) {
  const names = text.split(/\r?\n/).map((line) => line.trim())
  return Array.from({ length: footprint }, (_, i) => names[i] || 'Channel ' + (i + 1))
}
