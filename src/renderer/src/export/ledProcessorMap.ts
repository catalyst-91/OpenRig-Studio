import JSZip from 'jszip'
import { ledCanvas } from '../engine/ledCanvas'
import { elecOf, ledBuild } from '../engine/led'
import type { BoxObj, Project } from '../lib/types'
import { escField as escape } from './fieldReports'

function rotateCell(x: number, y: number, w: number, h: number, width: number, height: number, rotation: number) {
  if (rotation === 90) return { x: height - y - h, y: x, w: h, h: w }
  if (rotation === 180) return { x: width - x - w, y: height - y - h, w, h }
  if (rotation === 270) return { x: y, y: width - x - w, w: h, h: w }
  return { x, y, w, h }
}
const alpha = (row: number) => {
  let result = ''
  for (let n = row + 1; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result
  return result
}

export function buildProcessorMap(project: Project, wall: BoxObj) {
  const canvas = ledCanvas(project, wall.id)
  const lead = canvas?.leader ?? wall
  const timing = lead.led!
  const build = ledBuild(lead, elecOf(project.power))
  if (!build) throw new Error('Build an LED wall before exporting its processor map.')
  const turn = timing.receiverRotation === 90 || timing.receiverRotation === 270
  const regions = canvas?.mapping ?? [{ id: lead.id, name: lead.name, x: timing.receiverOrigin?.x ?? 0, y: timing.receiverOrigin?.y ?? 0,
    w: turn ? build.resH : build.resW, h: turn ? build.resW : build.resH }]
  const plan = canvas?.ports ?? build.portPlan
  const labels = new Map(plan.outputs.map((port) => [port.id, port.label]))
  const cabinetRows = regions.flatMap((region, section) => {
    const object = project.objects.find((o): o is BoxObj => o.kind === 'box' && o.id === region.id) ?? lead
    const config = object.led!
    const led = ledBuild({ ...object, led: { ...config, bitDepth: build.bitDepth, fps: build.fps, processorId: build.proc.id } }, elecOf(project.power))
    if (!led) return []
    const runs = new Map<number, { id: string; name: string; index: number }>()
    for (const { run } of led.dataRuns) run.cells.forEach((cell, index) => {
      if (!runs.has(cell)) runs.set(cell, { id: canvas ? object.id + ':' + run.id : run.id, name: run.name, index: index + 1 })
    })
    const rotation = config.receiverRotation ?? 0
    const cabinetWidth = led.panel.pxW
    const cabinetHeight = led.panel.pxH
    return led.cells.map((cell) => {
      const row = Math.floor(cell / led.cols), col = cell % led.cols
      const placed = rotateCell(col * cabinetWidth, row * cabinetHeight, cabinetWidth, cabinetHeight, led.resW, led.resH, rotation)
      const run = runs.get(cell), route = run && plan.routes[run.id]
      return { id: (section + 1) + '-' + alpha(row) + (col + 1), section: region.name, sectionId: region.id, row: row + 1, column: col + 1,
        x: placed.x + region.x, y: placed.y + region.y, w: placed.w, h: placed.h, rotation, panel: led.panel.name,
        run: run?.name ?? '', sequence: run?.index ?? null, receiverBase: config.receiverAddress ?? '', primary: labels.get(route?.primary ?? '') ?? '',
        secondary: labels.get(route?.secondary ?? '') ?? '' }
    })
  })
  const raster = {
    w: Math.max(1, ...regions.map((r) => r.x + r.w)),
    h: Math.max(1, ...regions.map((r) => r.y + r.h))
  }
  const warnings = [...new Set([...(canvas ? canvas.warnings : build.warnings), ...(cabinetRows.some((row) => !row.primary) ? ['Some cabinets have no assigned primary output.'] : []),
    ...(cabinetRows.some((row) => row.x < 0 || row.y < 0) ? ['Negative cabinet coordinates fall outside the output raster. Adjust the receiver origin.'] : [])])]
  return { name: lead.name, processor: build.proc.name, fps: build.fps, bitDepth: build.bitDepth, raster, regions, cabinets: cabinetRows, gaps: canvas?.gaps ?? [], warnings }
}

type ProcessorMap = ReturnType<typeof buildProcessorMap>
export function processorPattern(map: ProcessorMap) {
  const shades = ['#143351', '#184957', '#20365e', '#254838']
  const parts = map.cabinets.map((c) => {
    const font = Math.max(1, Math.min(c.h * .25, c.w / Math.max(6, c.id.length)))
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2
    const border = Math.max(.5, Math.min(c.w, c.h) / 75)
    return `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${shades[(c.column + c.row) % shades.length]}" stroke="#d5e9ef" stroke-width="${border}"/>
      <path d="M${cx} ${c.y + c.h * .09}l${-c.w * .075} ${c.h * .11}h${c.w * .15}Z" fill="#efcb6c"/>
      <text x="${cx}" y="${cy}" dominant-baseline="middle" text-anchor="middle" fill="white" font-size="${font}" font-weight="700">${escape(c.id)}</text>
      <text x="${cx}" y="${cy + font}" text-anchor="middle" fill="#cadbea" font-size="${font * .56}">${c.rotation}° · ${c.sequence ?? '–'}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${map.raster.w}" height="${map.raster.h}" viewBox="0 0 ${map.raster.w} ${map.raster.h}" font-family="Arial,sans-serif"><title>${escape(map.name)} receiver test pattern</title><rect width="100%" height="100%" fill="black"/>${parts.join('')}</svg>`
}

export async function processorMapZip(map: ProcessorMap) {
  const zip = new JSZip()
  const quote = (v: unknown) => {
    const text = String(v ?? '')
    return '"' + ((typeof v === 'string' && /^[\t\r\n=+@-]/.test(text) ? "'" : '') + text).replaceAll('"', '""') + '"'
  }
  const columns = [['id', 'Cabinet ID'], ['section', 'Section'], ['panel', 'Panel'], ['row', 'Row'], ['column', 'Column'], ['x', 'Raster X px'], ['y', 'Raster Y px'], ['w', 'Width px'], ['h', 'Height px'],
    ['rotation', 'Rotation °'], ['receiverBase', 'Section receiver reference'], ['run', 'Data run'], ['sequence', 'Order on run'], ['primary', 'Primary'], ['secondary', 'Secondary']] as const
  zip.file('Cabinet map.csv', [columns.map(([, title]) => quote(title)).join(','),
    ...map.cabinets.map((row) => columns.map(([key]) => quote(row[key])).join(','))].join('\r\n'))
  zip.file('Processor map.json', JSON.stringify({ format: 'openrig-processor-map', version: 1, ...map }, null, 2))
  const svg = processorPattern(map)
  zip.file('Numbered cabinet pattern.svg', svg)
  let png = false
  if (map.raster.w <= 8192 && map.raster.h <= 8192 && map.raster.w * map.raster.h <= 20_000_000 && typeof document !== 'undefined') {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    try {
      const image = new Image(); image.src = url; await image.decode()
      const canvas = document.createElement('canvas'); canvas.width = map.raster.w; canvas.height = map.raster.h
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(image, 0, 0)
        const imageBytes = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (imageBytes) { zip.file('Numbered cabinet pattern.png', await imageBytes.arrayBuffer()); png = true }
      }
    } catch { /* SVG stays available if the canvas cannot rasterise at native size. */ }
    finally { URL.revokeObjectURL(url) }
  }
  zip.file('Read me.txt', [
    map.name + ' · ' + map.processor + ' · ' + map.raster.w + ' × ' + map.raster.h + ' px',
    'The CSV and JSON are reference data for matching the processor or media-server mapping. Enter and verify the configuration with the controller’s software.',
    'Coordinates use the top-left raster origin. Labels identify the section and physical cabinet row and column. The second line is receiver rotation and sequence on the run.',
    png ? 'The PNG is rendered at output raster size.' : 'Use the scalable SVG to render this raster at its native size.',
    ...map.warnings
  ].join('\n'))
  return zip.generateAsync({ type: 'uint8array' })
}
