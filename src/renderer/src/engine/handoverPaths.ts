import type { Project } from '../lib/types'

// Resolve only the deliberately limited asset paths written by the handover exporter.
export function resolveHandoverPaths(project: Project, projectFile: string) {
  const folder = projectFile.slice(0, Math.max(projectFile.lastIndexOf('/'), projectFile.lastIndexOf('\\')) + 1)
  const resolve = (path: string) => /^assets\/[0-9]+\.[a-z0-9]{1,8}$/i.test(path) ? folder + path : path
  for (const design of [project, ...(project.variants ?? []).map((v) => v.design)]) {
    for (const object of design.objects) {
      if (object.kind === 'box' && object.media?.path) object.media.path = resolve(object.media.path)
    }
    for (const fixture of Object.values(design.fixtureTypes)) {
      if (fixture.gdtfPath) fixture.gdtfPath = resolve(fixture.gdtfPath)
    }
  }
}
