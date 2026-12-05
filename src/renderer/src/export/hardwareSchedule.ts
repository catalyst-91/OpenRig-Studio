import type { HardwareRow } from '../engine/hardwareSchedule'

const perSheet = 9
const escape = (value: string) => value.replace(/[&<>"]/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)

export const hardwareScheduleSheetCount = (rows: HardwareRow[]) => Math.ceil(rows.length / perSheet)

export function hardwareScheduleSheets(rows: HardwareRow[]) {
  return Array.from({ length: hardwareScheduleSheetCount(rows) }, (_, index) => {
    const title = 'Rigging Hardware Schedule' + (rows.length > perSheet ? ' · ' + (index + 1) : '')
    const records = rows.slice(index * perSheet, (index + 1) * perSheet)
    const head = ['Hardware', 'Drawing location', 'Part', 'Source / certificate', 'Review status', 'Notes']
    const body = records.map((row) => '<tr>' + [
      row.description, row.location, row.part || '—', row.reference || '—', row.status, row.notes,
    ].map((cell) => '<td>' + escape(cell) + '</td>').join('') + '</tr>').join('')
    return { title, body: '<table class="rep hardware-schedule"><thead><tr>' +
      head.map((column) => '<th>' + column + '</th>').join('') + '</tr></thead><tbody>' + body +
      '</tbody></table><p>Review status records the project’s hardware documentation check. Confirm assembly compatibility, condition and the load path separately.</p>' }
  })
}
