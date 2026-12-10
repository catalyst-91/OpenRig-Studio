import type { Project } from '../lib/types'

export function hiddenPaperworkObjects(project: Project) {
  const hidden = new Set(project.objects.filter((o) => o.hideFromPaperwork).map((o) => o.id))
  for (const object of project.objects) {
    if (object.kind === 'fixture' && object.effectFixtureFor && hidden.has(object.effectFixtureFor)) hidden.add(object.id)
  }
  return hidden
}

export function paperworkProject(project: Project, hidden = hiddenPaperworkObjects(project)): Project {
  if (!hidden.size) return project
  return {
    ...project,
    objects: project.objects.filter((o) => !hidden.has(o.id)),
    trussCouplers: project.trussCouplers?.filter((joint) => !hidden.has(joint.a.trussId) && !hidden.has(joint.b?.trussId ?? '')),
    // labels and dimensions on an omitted object leave with it
    drafting: project.drafting && {
      ...project.drafting,
      sheets: project.drafting.sheets?.map((sheet) => ({ ...sheet, items: sheet.items
        .filter((item) => item.kind !== 'dimension' || (!hidden.has(item.from ?? '') && !hidden.has(item.to ?? '')))
        .map((item) => item.marks ? { ...item, marks: item.marks.filter((m) => !hidden.has(m.from.objectId ?? '') && !hidden.has(m.to?.objectId ?? '')) } : item) }))
    },
    layoutLinks: project.layoutLinks?.filter((link) => !hidden.has(link.anchor) && !hidden.has(link.target)),
    preview: project.preview && {
      ...project.preview,
      signals: project.preview.signals?.filter((link) => !hidden.has(link.from) && !hidden.has(link.to)),
      schematics: project.preview.schematics?.map((sheet) => ({ ...sheet, nodes: sheet.nodes.filter((node) => !hidden.has(node.objectId)) }))
    },
    production: project.production && {
      ...project.production,
      routes: project.production.routes?.filter((route) => !hidden.has(route.from) && !hidden.has(route.to) &&
        route.points.every((point) => !hidden.has(point.objectId ?? '')))
    }
  }
}
