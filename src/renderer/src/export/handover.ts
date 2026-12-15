import { exportCrewView } from './crewView'
import { attachmentPages } from '../lib/paperwork'
import { collectProjectAssets } from './projectPackage'
import { pickList } from '../engine/production'
import { crewSheets, crewTargets, pickListCsv, routeScheduleCsv } from './productionReports'
import { analyse } from '../engine/analysis'
import { preflight } from '../engine/preflight'
import { compareRevision } from '../engine/revisions'
import type { Project, SpeakerType } from '../lib/types'
import { buildPdfHtml, type PageId } from './pdf'
import { hasLedData } from './ledReports'
import { projectionScreens } from './projectionReport'

export async function makeHandover(project: Project, userSpeakers: SpeakerType[]) {
  const { copy, zip, missing, missingProfiles } = await collectProjectAssets(project, (path) => window.api.readFile(path))
  const pages: PageId[] = ['lighting', 'rigging', 'audio', 'front', 'schedule', 'hoists', 'truss', 'speakers', 'patch', 'power']
  if (project.settings.audio?.showSpl && project.objects.some((o) => o.kind === 'speaker')) pages.push('audio-spl')
  if (hasLedData(project)) pages.push('led-build', 'led-data', 'led-power')
  if (projectionScreens(project).length) pages.push('projection')
  const pdf = await window.api.renderPdf(buildPdfHtml(project, analyse(project, userSpeakers), pages, {}, userSpeakers, attachmentPages(project.paperwork)))
  const findings = preflight(project, userSpeakers, missing)
  zip.file('Offline crew view.html', exportCrewView(project, userSpeakers))
  zip.file('Show.orig', JSON.stringify(copy, null, 2))
  zip.file('Show paperwork.pdf', pdf)
  const picks = pickList(project, userSpeakers)
  if (picks.length) zip.file('Equipment pick list.csv', pickListCsv(picks, false))
  if (picks.some((line) => line.shortage)) zip.file('Hire shortages.csv', pickListCsv(picks, true))
  if (project.production?.routes?.length) zip.file('Cable routes.csv', routeScheduleCsv(project))
  const crew = crewTargets(project)
  if (crew.length) zip.file('Crew installation sheets.pdf', await window.api.renderPdf(crewSheets(project, userSpeakers, crew.map((o) => o.id))))
  zip.file('Preflight.txt', [
    ...findings.map((f) => f.level.toUpperCase() + ' — ' + f.text),
    ...[...missingProfiles].map((name) => 'WARN — Could not package GDTF for ' + name)
  ].join('\n') || 'No findings.')
  const revision = project.revisions?.at(-1)
  if (revision) {
    const changes = compareRevision(revision, project)
    zip.file('Revision changes.txt', 'Compared with ' + revision.name + '\n\n' +
      (changes.map((c) => c.name + ' — ' + c.changes.join('; ')).join('\n') || 'No layout or patch changes.'))
  }
  if (userSpeakers.length) zip.file('Speaker library.json', JSON.stringify(userSpeakers, null, 2))
  zip.file('README.txt', 'Extract the entire archive, then open Show.orig in OpenRig Studio. Keep the assets folder beside it.\n' +
    'Show paperwork.pdf contains plans and equipment schedules. Review Preflight.txt before using the package.\n' +
    'Reconnect any live media sources at the venue. If included, import Speaker library.json into the Audio library.\n')
  return zip.generateAsync({ type: 'uint8array' })
}
