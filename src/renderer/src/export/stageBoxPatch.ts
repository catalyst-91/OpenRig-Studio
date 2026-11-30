import type { Project } from '../lib/types'
import { ampChannelName, amplifiers, audioOutputCount, audioSources, rackChannels } from '../engine/autoCable'
import { cableRun } from '../engine/production'
import { stageBoxFor } from '../library/db/stageBoxes'
import { escField, table } from './fieldReports'

export function stagePatchRows(project: Project, sourceId?: string) {
  const racks = new Map(amplifiers(project).map((o) => [o.id, o]))
  const routes = new Map((project.production?.routes ?? []).flatMap((route) => route.autoCable?.audioOutput ? [[route.autoCable.audioOutput, route] as const] : []))
  return audioSources(project).filter((o) => !sourceId || o.id === sourceId).map((source) => {
    const assigned = (project.production?.audioOuts ?? []).filter((row) => row.sourceId === source.id)
    const ceiling = audioOutputCount(source)
    const outputs = [...new Set([...Array.from({ length: ceiling }, (_, i) => i + 1), ...assigned.map((row) => row.out)])].sort((a, b) => a - b)
    const rows = outputs.map((out) => {
      const entry = assigned.find((row) => row.out === out)
      const rack = entry && racks.get(entry.rackId)
      const route = routes.get(JSON.stringify([source.id, out]))
      const run = route && cableRun(project, route)
      const channel = entry && rack ? ampChannelName(rack, entry.channel) : '—'
      const rackName = rack?.name ?? (entry ? 'Missing rack' : 'Spare')
      const labels = rack && entry ? (project.fieldWork?.audio ?? {}) : {}
      const speakers = rack && entry ? project.objects.filter((o) => {
        const audio = labels[o.id]
        return o.kind === 'speaker' && audio?.rack.trim().toLowerCase() === rack.name.trim().toLowerCase() &&
          [String(entry.channel), channel.toLowerCase()].includes(audio.amp.trim().toLowerCase())
      }).map((o) => o.name) : []
      const status = !entry ? 'Spare' : out < 1 || out > ceiling ? 'Output out of range' : !rack ? 'Missing rack'
        : entry.channel < 1 || entry.channel > rackChannels(rack) ? 'Amp input out of range'
          : !route ? 'Route pending' : !run?.stockM || run.lostAnchor || run.overLimit ? 'Check cable' : 'Routed'
      return { out, rack: rackName, channel, label: entry?.label ?? '', speakers: speakers.join(', '), cable: route?.name ?? '—',
        length: run?.stockM == null ? '—' : run.stockM + ' m', status }
    })
    return { source, model: stageBoxFor(source.stageIo!.modelId), rows }
  })
}

export function stageBoxPages(project: Project) {
  return stagePatchRows(project).flatMap(({ source, model, rows }) => {
    const pages = []
    const sourceInfo = [model?.name, model?.transport, audioOutputCount(source) + ' analogue outputs'].filter(Boolean).join(' · ')
    for (let i = 0; i < Math.max(1, rows.length); i += 20) {
      pages.push({ title: 'Stagebox Patch Outs · ' + source.name + (rows.length > 20 ? ' · ' + (i + 1) + '–' + Math.min(i + 20, rows.length) : ''),
        body: '<p>' + escField(sourceInfo) + '</p>' + table(['Out', 'Signal', 'Destination', 'Amp input', 'Feeds', 'Cable', 'Pull', 'Status'],
          rows.slice(i, i + 20).map((row) => [row.out, row.label, row.rack, row.channel, row.speakers, row.cable, row.length, row.status])) })
    }
    return pages
  })
}

export function stageBoxCsv(project: Project) {
  const output = [['Device', 'Output', 'Signal', 'Destination', 'Amp input', 'Feeds', 'Cable', 'Pull', 'Status']]
  for (const { source, rows } of stagePatchRows(project)) for (const row of rows) output.push([
    source.name, String(row.out), row.label, row.rack, row.channel, row.speakers, row.cable, row.length, row.status
  ])
  return output.map((row) => row.map((cell) => '"' + (/^[\t\r\n=+@-]/.test(cell) ? "'" : '') + cell.replaceAll('"', '""') + '"').join(',')).join('\r\n')
}
