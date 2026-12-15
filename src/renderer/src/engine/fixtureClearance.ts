import type { FixtureObj, Project } from '../lib/types'
import { fixtureControls } from '../library/fixtureControls'

function envelope(project: Project, fixture: FixtureObj) {
  const t = project.fixtureTypes[fixture.typeId]
  const dims = t?.dims ?? { w: .35, d: .35, h: .45 }
  const { pan, tilt } = fixtureControls(t, fixture.mode)
  const moving = pan || tilt
  const radius = moving ? Math.max(dims.h * .53, Math.hypot(dims.w, dims.d) / 2) : Math.hypot(dims.w, dims.d) / 2
  return { fixture, moving, radius, x: fixture.pos.x, y: fixture.pos.y, z: fixture.pos.z - dims.h / 2,
    // A tilt-only bar rotates around its long axis. Its width never sweeps vertically.
    halfHeight: tilt && !pan ? Math.hypot(dims.d, dims.h) / 2 : moving ? radius : dims.h / 2 }
}

function conflict(a: ReturnType<typeof envelope>, b: ReturnType<typeof envelope>) {
  const margin = .025
  return (a.moving || b.moving) && Math.abs(a.z - b.z) < a.halfHeight + b.halfHeight + margin &&
    Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + margin
}

export function blockedFixture(project: Project, candidate: FixtureObj) {
  if (candidate.effectFixtureFor) return undefined
  const next = envelope(project, candidate)
  return project.objects.find((o) => o.kind === 'fixture' && !o.effectFixtureFor && o.id !== candidate.id && conflict(next, envelope(project, o)))
}

export function fixtureConflicts(project: Project) {
  const envelopes = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && !o.effectFixtureFor).map((o) => envelope(project, o))
    .sort((a, b) => a.x - a.radius - (b.x - b.radius))
  const conflicts: [FixtureObj, FixtureObj][] = []
  for (let i = 0; i < envelopes.length; i++) {
    const a = envelopes[i]
    for (let j = i + 1; j < envelopes.length && envelopes[j].x - envelopes[j].radius < a.x + a.radius + .025; j++) {
      const b = envelopes[j]
      if (conflict(a, b)) conflicts.push([a.fixture, b.fixture])
    }
  }
  return conflicts
}
