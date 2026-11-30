import type { Project } from '../lib/types'
import { escField } from './fieldReports'

export interface ProblemSnapshot {
  id: string; title: string; note: string; objectIds: string[]; labels: string[]; image: string
}

export function problemSnapshotsHtml(project: Project) {
  const rows = project.problemSnapshots ?? []
  if (!rows.length) return ''
  const cards = rows.map((row) => {
    const image = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(row.image) ? row.image : ''
    return `<article><h3>${escField(row.title)}</h3><p>${escField(row.note)}</p><ul>${row.labels.map((name, i) => '<li>' + escField(name) + (row.objectIds[i] ? ' <button type="button" data-snapshot-object="' +
      escField(row.objectIds[i]) + '">Comment on object</button>' : '') + '</li>').join('')}</ul>${image ? '<img style="max-width:100%;height:auto" src="' + image + '" alt="Issue snapshot">' : ''}</article>`
  })
  return '<section><h2>Problem snapshots</h2>' + cards.join('') + '</section>'
}

export async function rasterSnapshot(svg: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not create an image for the drawing.')
    context.drawImage(image, 0, 0)
    return canvas.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}
