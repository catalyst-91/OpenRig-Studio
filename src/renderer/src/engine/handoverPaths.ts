import type { Project } from '../lib/types'
import { PACKAGE_ASSET } from '../../../shared/projectPackage'

// Resolve only the deliberately limited asset paths written by the handover exporter.
export function resolveHandoverPaths(project: Project, projectFile: string) {
  const folder = projectFile.slice(0, Math.max(projectFile.lastIndexOf('/'), projectFile.lastIndexOf('\\')) + 1)
  const resolve = (path: string) => PACKAGE_ASSET.test(path) ? folder + path : path
  for (const design of [project, ...(project.variants ?? []).map((v) => v.design)]) {
    for (const object of design.objects) {
      if (object.kind === 'box' && object.media?.path) object.media.path = resolve(object.media.path)
    }
    for (const fixture of Object.values(design.fixtureTypes)) {
      if (fixture.gdtfPath) fixture.gdtfPath = resolve(fixture.gdtfPath)
    }
    for (const drawing of design.underlays ?? []) {
      if (drawing.link?.path) drawing.link.path = resolve(drawing.link.path)
    }
  }
}
