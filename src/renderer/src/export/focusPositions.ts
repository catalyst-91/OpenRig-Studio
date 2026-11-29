import type { FixtureObj, FocusObj, Project } from '../lib/types'

function assignedFocus(project: Project) {
  const fixtures = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const counts = new Map<number, number>()
  for (const fixture of fixtures) counts.set(fixture.fid, (counts.get(fixture.fid) ?? 0) + 1)
  return project.objects.filter((o): o is FocusObj => o.kind === 'focus').map((target) => ({
    target, fixtures: fixtures.filter((o) => o.focusId === target.id).sort((a, b) => a.fid - b.fid), counts
  }))
}

function quote(value: string | number) {
  const raw = String(value)
  const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function focusPositionsCsv(project: Project) {
  return [['Focus point', 'X (m)', 'Y (m)', 'Z (m)', 'Fixture IDs'], ...assignedFocus(project).map(({ target, fixtures }) =>
    [target.name, target.pos.x, target.pos.y, target.pos.z, fixtures.map((f) => f.fid).join(' ')]
  )].map((row) => row.map(quote).join(',')).join('\r\n')
}

export function ma3FocusCommands(project: Project, start: number) {
  const notes = [
    'OpenRig Studio · grandMA3 XYZ Position presets',
    'Use a copy of the show first. Confirm fixture IDs, XYZ mode, stage coordinates and the MArker space.',
    'Choose empty slots in Position preset pool 2. These commands clear the programmer. Enter one block at a time.',
    'Only fixtures linked to a focus point and with unique fixture IDs are listed. Verify position in 3D before storing.',
    ''
  ]
  let slot = Math.max(1, Math.round(start) || 1)
  let count = 0
  for (const { target, fixtures, counts } of assignedFocus(project)) {
    const name = target.name.replace(/[^\p{L}\p{N} ._()\-]/gu, ' ').trim().slice(0, 64) || 'Focus'
    const ids = fixtures.filter((f) => Number.isSafeInteger(f.fid) && f.fid > 0 && counts.get(f.fid) === 1).map((f) => f.fid)
    if (!ids.length || !Object.values(target.pos).every(Number.isFinite)) {
      notes.push('Skipped ' + name + ' · no uniquely identified fixtures or invalid coordinates.', '')
      continue
    }
    notes.push('FOCUS ' + name, 'ClearAll', 'Fixture ' + ids.join(' + '),
      ...(['x', 'y', 'z'] as const).map((axis) => 'Attribute "' + axis.toUpperCase() + '" At Absolute Physical ' + target.pos[axis].toFixed(3)),
      'Store Preset 2.' + slot + ' /Selective', 'Label Preset 2.' + slot + ' "' + name + '"', 'ClearAll', '')
    count++
    slot++
  }
  return { text: notes.join('\r\n'), count }
}
