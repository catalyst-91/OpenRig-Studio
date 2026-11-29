import type { Project, SpeakerType } from '../lib/types'
import { analyse } from '../engine/analysis'
import { department } from '../engine/crewPlanning'
import { plotSvg, type PlotOpts } from './plot'

export interface LayerImage { name: string; w: number; h: number; rgb: Uint8Array; alpha: Uint8Array }
const encoder = new TextEncoder()
const bytes = (value: string) => encoder.encode(value)
const literal = (value: string) => '(' + value.replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '\\$&') + ')'

export function makeLayeredPdf(title: string, layers: LayerImage[]) {
  const objects: Uint8Array[][] = []
  const object = (...parts: Uint8Array[]) => objects.push(parts)
  const raw = (content: string) => object(bytes(content))
  const stream = (entries: string, data: Uint8Array) => object(bytes('<< ' + entries + ' /Length ' + data.length + ' >>\nstream\n'), data, bytes('\nendstream'))
  const ref = (i: number) => i + ' 0 R'
  const width = 1190.55, height = 841.89
  const groupIds = layers.slice(1).map((_, index) => 8 + index * 3)
  const groups = groupIds.map(ref).join(' ')
  raw('<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [' + groups + '] /D << /Order [' + groups + '] /BaseState /ON >> >> >>')
  raw('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  const images = layers.map((_, i) => '/L' + i + ' ' + ref(i === 0 ? 7 : groupIds[i - 1] + 2)).join(' ')
  const properties = groupIds.map((id, i) => '/G' + (i + 1) + ' ' + ref(id)).join(' ')
  raw('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /Resources << /XObject << ' + images +
    ' >> /Properties << ' + properties + ' >> /Font << /F 5 0 R >> >> /Contents 4 0 R >>')
  const content = layers.map((_, i) => {
    const draw = 'q 1140 0 0 736 25 42 cm /L' + i + ' Do Q\n'
    return i === 0 ? draw : '/OC /G' + i + ' BDC\n' + draw + 'EMC\n'
  }).join('') + 'BT /F 17 Tf 25 805 Td ' + literal(title) + ' Tj ET\nBT /F 9 Tf 25 22 Td (Toggle departments in the PDF reader Layers panel. For printing use the individual department sheets.) Tj ET'
  stream('', bytes(content))
  raw('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  layers.forEach((layer, index) => {
    if (index) raw('<< /Type /OCG /Name ' + literal(layer.name) + ' >>')
    const maskId = objects.length + 1
    const resources = '/Type /XObject /Subtype /Image /Width ' + layer.w + ' /Height ' + layer.h + ' /BitsPerComponent 8 /Filter /FlateDecode '
    stream(resources + '/ColorSpace /DeviceGray', layer.alpha)
    stream(resources + '/ColorSpace /DeviceRGB /SMask ' + ref(maskId), layer.rgb)
  })
  const parts: Uint8Array[] = [bytes('%PDF-1.5\n')]
  const offsets = [0]
  let offset = parts[0].length
  objects.forEach((body, index) => {
    offsets.push(offset)
    const chunks = [bytes((index + 1) + ' 0 obj\n'), ...body, bytes('\nendobj\n')]
    parts.push(...chunks)
    offset += chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  })
  parts.push(bytes('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n' +
    offsets.slice(1).map((value) => String(value).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n'))
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let cursor = 0
  for (const part of parts) { result.set(part, cursor); cursor += part.length }
  return result
}

async function imageLayer(name: string, svg: string, w: number, h: number): Promise<LayerImage> {
  const uri = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = uri
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not render a PDF drawing layer.')
    context.drawImage(image, 0, 0)
    const rgba = context.getImageData(0, 0, w, h).data
    const rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h)
    for (let i = 0; i < alpha.length; i++) {
      rgb[i * 3] = rgba[i * 4]
      rgb[i * 3 + 1] = rgba[i * 4 + 1]
      rgb[i * 3 + 2] = rgba[i * 4 + 2]
      alpha[i] = rgba[i * 4 + 3]
    }
    const compress = async (data: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(
      new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
    return { name, w, h, rgb: await compress(rgb), alpha: await compress(alpha) }
  } finally { URL.revokeObjectURL(uri) }
}

export async function layeredReview(p: Project, speakers: SpeakerType[]) {
  const width = 1710, height = 1104
  const a = analyse(p, speakers)
  const plot = (project: Project, extra: Partial<PlotOpts> = {}) => plotSvg(project, a, { kind: 'rigging', width, height, labels: true, spl: false, ...extra }, speakers)
  const reference = plot(p, { underlays: true })
  const number = (key: string) => Number(reference.match(new RegExp('data-plot-' + key + '="([^"]+)"'))?.[1])
  const registration = { scale: number('scale'), x0: number('x0'), y0: number('y0') }
  const base = { ...p, objects: [], fieldWork: undefined, preview: undefined, underlays: [] }
  const layers = [await imageLayer('Grid', plot(base, { registration }), width, height)]
  layers.push(await imageLayer('Venue references', plot({ ...base, underlays: p.underlays }, { registration, transparent: true, underlays: true }), width, height))
  for (const group of ['Venue', 'Rigging', 'Audio', 'Video', 'Lighting']) {
    const objects = p.objects.filter((o) => department(o) === group)
    if (objects.length) layers.push(await imageLayer(group, plot({ ...base, objects, fieldWork: group === 'Venue' ? p.fieldWork : undefined }, { registration, transparent: true, kind: group === 'Lighting' ? 'lighting' : group === 'Audio' ? 'audio' : 'rigging' }), width, height))
  }
  return makeLayeredPdf(p.name + ' · Layered review plan', layers)
}
