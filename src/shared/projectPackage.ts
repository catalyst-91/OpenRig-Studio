import type { Project } from '../renderer/src/lib/types'

export const MAX_DROPBOX_PROJECT_BYTES = 150_000_000
export const PACKAGE_ASSET = /^assets\/[1-9][0-9]*\.[a-z0-9]{1,8}$/i
export const isDropboxPackageName = (name: string) => /\.openrig(?: \([0-9]+\))?\.zip$/i.test(name)
export const isDropboxProjectName = (name: string) => /\.orig$/i.test(name) || isDropboxPackageName(name)

export function projectAssetPaths(project: Project) {
  const paths: string[] = []
  for (const design of [project, ...(project.variants ?? []).map((variant) => variant.design)]) {
    for (const object of design.objects) {
      if (object.kind === 'box' && object.media?.path) paths.push(object.media.path)
    }
    for (const fixture of Object.values(design.fixtureTypes)) {
      if (fixture.gdtfPath) paths.push(fixture.gdtfPath)
    }
    for (const drawing of design.underlays ?? []) {
      if (drawing.link?.path) paths.push(drawing.link.path)
    }
  }
  return paths
}
