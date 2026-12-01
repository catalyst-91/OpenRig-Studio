import { parseVenueEvidence } from '../engine/venueEvidence'
// Import PDF pages and DXF layers as scaled underlays.
import * as pdfjs from 'pdfjs-dist'
import jbig2Url from 'pdfjs-dist/wasm/jbig2.wasm?url&inline'
import jpeg2000Url from 'pdfjs-dist/wasm/openjpeg.wasm?url&inline'
import colourProfileUrl from 'pdfjs-dist/wasm/qcms_bg.wasm?url&inline'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import DxfParser from 'dxf-parser'
import type { HouseRigPoint, Underlay } from '../lib/types'
import { uid } from '../lib/store'
import { inferVenueMarks, type PdfPlanShape, type DrawingPoint, type VenueDrawingMark, type SheetScaleInfo } from '../engine/venueDrawing'
import { detectScale, ocrToSheetText, type SheetText } from '../engine/sheetScale'
import { rigPointLabel, rigPointLayer } from '../engine/houseRigging'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const pdfDecoders: Record<string, string> = {
  'jbig2.wasm': jbig2Url, 'openjpeg.wasm': jpeg2000Url, 'qcms_bg.wasm': colourProfileUrl
}

class PdfDecoderData {
  async fetch({ filename }: { filename: string }) {
    const url = pdfDecoders[filename]
    if (!url) throw new Error('Unsupported PDF decoder: ' + filename)
    return new Uint8Array(await (await fetch(url)).arrayBuffer())
  }
}

export interface PdfInfo {
  pages: { index: number; widthPt: number; heightPt: number; thumb: string }[]
  doc: pdfjs.PDFDocumentProxy
}

export async function openPdf(data: Uint8Array, options: { firstThumbnailOnly?: boolean } = {}): Promise<PdfInfo> {
  const doc = await pdfjs.getDocument({ data: data.slice(), useWorkerFetch: false, BinaryDataFactory: PdfDecoderData }).promise
  const pages: PdfInfo['pages'] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    if (options.firstThumbnailOnly && i > 1) {
      pages.push({ index: i, widthPt: vp.width, heightPt: vp.height, thumb: '' })
      continue
    }
    const s = 160 / vp.width
    const tv = page.getViewport({ scale: s })
    const c = document.createElement('canvas')
    c.width = tv.width
    c.height = tv.height
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: tv }).promise
    pages.push({ index: i, widthPt: vp.width, heightPt: vp.height, thumb: c.toDataURL('image/png') })
  }
  return { pages, doc }
}

/** Render a PDF page to an underlay. scaleDenominator: drawing scale 1:N. */
export async function pdfPageUnderlay(info: PdfInfo, index: number, scaleDenominator: number, name: string): Promise<Underlay> {
  const page = await info.doc.getPage(index)
  const vp1 = page.getViewport({ scale: 1 })
  const text = await page.getTextContent()
  const labels = text.items.flatMap((item) => {
    if (!('str' in item)) return []
    const [x, y] = vp1.convertToViewportPoint(item.transform[4], item.transform[5])
    return [{ text: item.str, x, y }]
  })
  const evidence = parseVenueEvidence(name, text.items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim()) return []
    const [x, y] = vp1.convertToViewportPoint(item.transform[4], item.transform[5])
    const [, b] = item.transform
    const vertical = Math.abs(b) > Math.abs(item.transform[0])
    return [{ text: item.str, x: x / vp1.width, y: (vertical ? y - (b > 0 ? item.width : 0) : y - item.height) / vp1.height,
      w: (vertical ? item.height : item.width) / vp1.width, h: (vertical ? item.width : item.height) / vp1.height }]
  }))
  const target = ['fixture-schedule', 'dmx', 'universe'].includes(evidence.kind) ? 4096 : 2560
  const vp = page.getViewport({ scale: Math.min(target / vp1.width, target / vp1.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(vp.width)
  canvas.height = Math.round(vp.height)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: context, viewport: vp }).promise
  const image = canvas.toDataURL('image/jpeg', 0.93)
  canvas.width = 0
  canvas.height = 0
  const treatAsDrawing = ['plan', 'elevation', 'universe', 'dmx'].includes(evidence.kind)
  const isPlan = ['plan', 'universe', 'dmx'].includes(evidence.kind)
  const shapes = treatAsDrawing ? pdfPlanShapes(await page.getOperatorList(), vp1.transform) : []
  const result = treatAsDrawing ? inferVenueMarks(shapes, labels, vp1.width, vp1.height, uid, evidence.kind === 'elevation') : { marks: [], bar: undefined }
  // ----- automatic scale: dimension lines, scale bars and printed ratios; outlined text is read locally on macOS -----
  const PT = 0.0254 / 72
  let texts = sheetTexts(text.items, vp1)
  let found = isPlan ? detectScale(shapes, texts, vp1.width, vp1.height) : undefined
  let ocr = false
  if (isPlan && found && !found.candidates.some((c) => c.method !== 'ratio') && typeof window !== 'undefined' && window.api?.platform === 'darwin') {
    try {
      const upright = await window.api.recogniseDrawingText(image)
      const turned = await window.api.recogniseDrawingText(await rotateDataUrl(image))
      texts = [...texts, ...ocrToSheetText(upright, vp1.width, vp1.height), ...ocrToSheetText(turned, vp1.width, vp1.height, true)]
      found = detectScale(shapes, texts, vp1.width, vp1.height)
      ocr = true
    } catch { /* text recognition is optional */ }
  }
  const useDetected = !!found?.best && (found.confidence === 'high' || found.confidence === 'medium')
  const mPerPt = useDetected ? found!.best!.mPerPt : PT * scaleDenominator
  const local = (point: DrawingPoint) => ({ x: (point.x - vp1.width / 2) * mPerPt, y: (vp1.height / 2 - point.y) * mPerPt })
  if (isPlan) for (const m of controlMarks(texts, shapes)) result.marks.push(m)
  const scaleInfo: SheetScaleInfo | undefined = found && isPlan ? {
    confidence: found.confidence, ratio: mPerPt / PT, applied: useDetected ? 'detected' : 'entered', entered: scaleDenominator, ocr,
    candidates: found.candidates.map((c) => ({ method: c.method, label: c.label, ratio: c.mPerPt / PT, lengthM: c.lengthM,
      from: c.from && local(c.from), to: c.to && local(c.to), agrees: found!.agreeing.includes(c) }))
  } : undefined
  const bar = result.bar
  page.cleanup()
  return {
    id: uid(),
    name: `${name} – p${index}`,
    kind: 'pdf',
    image,
    venueEvidence: evidence,
    venueDrawing: {
      scale: scaleInfo,
      marks: result.marks.map((mark) => ({ ...mark, ...local(mark), width: mark.width == null ? undefined : mark.width * mPerPt, height: mark.height == null ? undefined : mark.height * mPerPt })),
      bar: bar && { ...bar, from: local(bar.from), to: local(bar.to) }
    },
    widthM: vp1.width * mPerPt,
    heightM: vp1.height * mPerPt,
    offset: { x: 0, y: 0 },
    rotation: 0,
    z: 0.002,
    opacity: 0.6,
    visible: isPlan,
    color: '#ffffff'
  }
}

const INSUNITS: Record<number, number> = { 0: 0.001, 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 }

/** Read painted path bounds in viewport coordinates. Image masks and clips are ignored. */
function pdfPlanShapes(ops: Awaited<ReturnType<pdfjs.PDFPageProxy['getOperatorList']>>, matrix: number[]) {
  const { OPS } = pdfjs
  let state = { matrix, fill: '#000000', stroke: '#000000', dashed: false }
  const stack: typeof state[] = []
  const result: PdfPlanShape[] = []
  const transforms = (next: number[]) => {
    const [a, b, c, d, e, f] = state.matrix
    const [x, y, z, w, u, v] = next
    state.matrix = [a*x+c*y, b*x+d*y, a*z+c*w, b*z+d*w, a*u+c*v+e, b*u+d*v+f]
  }
  const stroked = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  const filled = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]
    const args = ops.argsArray[i]
    if (fn === OPS.save || fn === OPS.paintFormXObjectBegin || fn === OPS.beginGroup) {
      stack.push({ ...state })
      if (fn === OPS.paintFormXObjectBegin && args?.[0]) transforms(args[0])
      if (fn === OPS.beginGroup && args?.[0]?.matrix) transforms(args[0].matrix)
    } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd || fn === OPS.endGroup) {
      state = stack.pop() ?? state
    } else if (fn === OPS.transform && args) transforms(args)
    else if (fn === OPS.setStrokeRGBColor && args) state.stroke = args[0]
    else if (fn === OPS.setFillRGBColor && args) state.fill = args[0]
    else if (fn === OPS.setDash && args) state.dashed = !!args[0]?.length
    else if (fn === OPS.constructPath && args?.[2]) {
      const [operation, paths, bounds] = args
      if (!stroked.has(operation) && !filled.has(operation)) continue
      const [x0, y0, x1, y1] = bounds
      const [a, b, c, d, e, f] = state.matrix
      const corners = [[x0,y0],[x1,y0],[x0,y1],[x1,y1]].map(([x,y]) => [a*x+c*y+e,b*x+d*y+f])
      const xs = corners.map(([x]) => x), ys = corners.map(([,y]) => y)
      const x = Math.min(...xs), y = Math.min(...ys)
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      const path = paths?.[0]
      const dx = path?.length === 6 ? path[4] - path[1] : 0
      const dy = path?.length === 6 ? path[5] - path[2] : 0
      const direction = (a * dx + c * dy) * (b * dx + d * dy)
      const diagonal = direction === 0 ? undefined : direction > 0 ? 1 : -1
      const point = (x: number, y: number) => ({ x: a*x+c*y+e, y: b*x+d*y+f })
      const endpoints: PdfPlanShape['endpoints'] = path?.length === 6 ? [point(path[1], path[2]), point(path[4], path[5])] : undefined
      result.push({ x, y, diagonal, endpoints, w: Math.max(...xs) - x, h: Math.max(...ys) - y,
        stroke: stroked.has(operation) ? state.stroke : undefined, fill: filled.has(operation) ? state.fill : undefined,
        dashed: state.dashed, complexity: paths?.[0]?.length ?? 0 })
    }
  }
  return result
}

export interface DxfInfo {
  layers: { name: string; count: number }[]
  unitScale: number
  unitName: string
  segments: Record<string, number[]>
  segments3D?: Record<string, number[]>
  rigPoints: Omit<HouseRigPoint, 'id'>[]
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export function parseDxf(text: string, keepElevation = false): DxfInfo {
  const parser = new DxfParser()
  const dxf = parser.parseSync(text) as unknown as {
    header?: Record<string, unknown>
    entities: Record<string, unknown>[]
    blocks?: Record<string, { entities?: Record<string, unknown>[]; position?: { x: number; y: number } }>
  }
  const ins = Number(dxf.header?.['$INSUNITS'] ?? 4)
  const unitScale = INSUNITS[ins] ?? 0.001
  const unitName = ({ 0: 'unitless (assumed mm)', 1: 'inches', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm', 14: 'dm' } as Record<number, string>)[ins] ?? 'mm'
  const segs: Record<string, number[]> = {}
  const segments3D: Record<string, number[]> = {}
  const counts: Record<string, number> = {}
  const rigPoints: Omit<HouseRigPoint, 'id'>[] = []
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  const push = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    ;(segs[layer] ??= []).push(x1, y1, x2, y2)
    b.minX = Math.min(b.minX, x1, x2); b.maxX = Math.max(b.maxX, x1, x2)
    b.minY = Math.min(b.minY, y1, y2); b.maxY = Math.max(b.maxY, y1, y2)
  }
  type V = { x: number; y: number; z?: number; bulge?: number }
  const handle = (e: Record<string, unknown>, ox = 0, oy = 0, sx = 1, sy = 1, rot = 0, depth = 0, oz = 0, sz = 1) => {
    const layer = String(e.layer ?? '0')
    counts[layer] = (counts[layer] ?? 0) + 1
    const c = Math.cos(rot), s = Math.sin(rot)
    const T = (p: V) => ({ x: ox + (p.x * sx * c - p.y * sy * s), y: oy + (p.x * sx * s + p.y * sy * c) })
    const line = (p: V, q: V) => {
      const a = T(p), bb = T(q)
      const z1 = oz + (p.z ?? 0) * sz, z2 = oz + (q.z ?? 0) * sz
      if (![a.x, a.y, bb.x, bb.y, z1, z2].every(Number.isFinite)) return
      push(layer, a.x, a.y, bb.x, bb.y)
      if (keepElevation) (segments3D[layer] ??= []).push(a.x, a.y, z1, bb.x, bb.y, z2)
    }
    const candidate = (p: V | undefined, label: string, source: HouseRigPoint['source']) => {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return
      const { x, y } = T(p)
      rigPoints.push({ label, x, y, layer, source })
    }
    if (e.type === 'TEXT' || e.type === 'MTEXT') {
      const label = rigPointLabel(String(e.text ?? '')) ?? (rigPointLayer(layer) ? String(e.text ?? '').trim().match(/^[A-Z]{0,3}[ _-]*\d{1,4}[A-Z]?$/i)?.[0] : undefined)
      if (label) candidate((e.startPoint ?? e.position) as V | undefined, label, 'label')
    }
    if (e.type === 'POINT' && rigPointLayer(layer)) candidate(e.position as V | undefined, '', 'symbol')
    if (e.type === 'CIRCLE' && rigPointLayer(layer) && depth === 0) candidate(e.center as V | undefined, '', 'symbol')
    if (e.type === 'INSERT' && (rigPointLayer(layer) || rigPointLayer(String(e.name ?? '')) || rigPointLabel(String(e.name ?? '')))) {
      candidate(e.position as V | undefined, rigPointLabel(String(e.name ?? '')) ?? '', 'symbol')
    }
    switch (e.type) {
      case 'LINE': {
        const v = e.vertices as V[]
        if (v?.length >= 2) line(v[0], v[1])
        break
      }
      case '3DFACE': {
        const v = (e.vertices as V[] | undefined)?.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)) ?? []
        if (v.length > 2) v.forEach((point, i) => line(point, v[(i + 1) % v.length]))
        break
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const v = (e.vertices as V[]) ?? []
        for (let i = 0; i < v.length - 1; i++) line(v[i], v[i + 1])
        if (e.shape && v.length > 2) line(v[v.length - 1], v[0])
        break
      }
      case 'CIRCLE':
      case 'ARC': {
        const ctr = e.center as V
        const r = Number(e.radius)
        const a0 = e.type === 'ARC' ? Number(e.startAngle) : 0
        let a1 = e.type === 'ARC' ? Number(e.endAngle) : Math.PI * 2
        if (a1 < a0) a1 += Math.PI * 2
        const n = Math.max(8, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 48))
        for (let i = 0; i < n; i++) {
          const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n
          line({ x: ctr.x + r * Math.cos(t0), y: ctr.y + r * Math.sin(t0), z: ctr.z }, { x: ctr.x + r * Math.cos(t1), y: ctr.y + r * Math.sin(t1), z: ctr.z })
        }
        break
      }
      case 'INSERT': {
        if (depth > 4) break
        const blk = dxf.blocks?.[String(e.name)]
        const pos = (e.position as V) ?? { x: 0, y: 0 }
        const p = T(pos)
        const bsx = Number(e.xScale ?? 1), bsy = Number(e.yScale ?? 1)
        const brot = (Number(e.rotation ?? 0) * Math.PI) / 180
        for (const be of blk?.entities ?? []) handle({ ...be, layer: be.layer === '0' ? layer : be.layer }, p.x, p.y, sx * bsx, sy * bsy, rot + brot, depth + 1, oz + (pos.z ?? 0) * sz, sz * Number(e.zScale ?? 1))
        break
      }
    }
  }
  for (const e of dxf.entities ?? []) handle(e)
  if (!Number.isFinite(b.minX)) for (const point of rigPoints) {
    b.minX = Math.min(b.minX, point.x); b.maxX = Math.max(b.maxX, point.x)
    b.minY = Math.min(b.minY, point.y); b.maxY = Math.max(b.maxY, point.y)
  }
  if (!Number.isFinite(b.minX)) Object.assign(b, { minX: 0, minY: 0, maxX: 0, maxY: 0 })
  return {
    layers: [...new Set([...Object.keys(segs), ...rigPoints.map((point) => point.layer ?? '0')])].sort().map((name) => ({ name, count: counts[name] ?? 0 })),
    unitScale,
    unitName,
    segments: segs,
    segments3D: keepElevation ? segments3D : undefined,
    rigPoints,
    bounds: b
  }
}

export function dxfUnderlay(info: DxfInfo, name: string, layers: string[], unitScale: number, centre: boolean): Underlay {
  const segs: Record<string, number[]> = {}
  const cx = centre ? (info.bounds.minX + info.bounds.maxX) / 2 : 0
  const cy = centre ? info.bounds.minY : 0
  for (const l of layers) segs[l] = (info.segments[l] ?? []).map((v, i) => (v - (i % 2 === 0 ? cx : cy)) * unitScale)
  const picked = info.rigPoints.filter((point) => layers.includes(point.layer ?? '0')).map((point) => ({
    ...point, x: (point.x - cx) * unitScale, y: (point.y - cy) * unitScale
  }))
  const symbols = picked.filter((point) => point.source === 'symbol')
  const labels = picked.filter((point) => point.source === 'label')
  const rigPoints = [...symbols, ...labels.filter((label) => !symbols.some((p) => Math.hypot(p.x - label.x, p.y - label.y) < 0.35))]
    .map((point, index) => {
      const nearby = labels.filter((label) => Math.hypot(point.x - label.x, point.y - label.y) < 0.35)
      return { ...point, id: uid(), label: point.label || (nearby.length === 1 ? nearby[0].label : `Point ${index + 1}`) }
    })
  return {
    id: uid(),
    name,
    kind: 'dxf',
    segments: segs,
    segments3D: info.segments3D && Object.fromEntries(layers.map((layer) => [layer,
      (info.segments3D?.[layer] ?? []).map((v, i) => (v - (i % 3 === 0 ? cx : i % 3 === 1 ? cy : 0)) * unitScale)])),
    layersOn: layers,
    rigPoints,
    offset: { x: 0, y: 0 },
    rotation: 0,
    z: 0.002,
    opacity: 0.9,
    visible: true,
    color: '#7f8a99'
  }
}


/** PDF text items as sheet text with reading direction, in viewport points. */
function sheetTexts(items: Awaited<ReturnType<pdfjs.PDFPageProxy['getTextContent']>>['items'], vp: pdfjs.PageViewport): SheetText[] {
  const out: SheetText[] = []
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [a, b, c, d, e, f] = pdfjs.Util.transform(vp.transform, item.transform)
    const len = Math.hypot(a, b) || 1
    const dx = a / len, dy = b / len
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI
    const h = item.height || Math.hypot(c, d)
    const w = item.width
    const upX = dy, upY = -dx // text "up" in a y-down page
    const cx = e + dx * w / 2 + upX * h * 0.35, cy = f + dy * w / 2 + upY * h * 0.35
    const off = Math.abs(((angle % 90) + 90) % 90)
    const aligned = off < 2 || off > 88
    out.push({ text: item.str, cx, cy, w, h, dir: aligned && Math.abs(Math.abs(angle) - 90) < 2 ? 'v' : 'h', source: 'pdf', ...(aligned ? {} : { angle }) })
  }
  return out
}

/** A copy of an image data URL turned 90° clockwise (for reading vertical text). */
async function rotateDataUrl(url: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
  const c = document.createElement('canvas')
  c.width = img.naturalHeight; c.height = img.naturalWidth
  const g = c.getContext('2d')!
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(img, 0, 0)
  const out = c.toDataURL('image/jpeg', 0.92)
  c.width = c.height = 0
  return out
}

const CONTROL = /^(?:[A4]V|A\/V|FOH|audio|sound|lighting|LX|video|tech(?:nical)?|production)?\s*(?:contro[l1i]|desk|mix(?:ing)?\s*position|operations?|ops)\b|^FOH$|^control\s*(?:position|booth)$/i
/** "AV Control" / "FOH" / "Sound desk" labels: the operator position, usually a table for the consoles. Sized from the box drawn around the label when there is one. */
function controlMarks(texts: SheetText[], shapes: PdfPlanShape[]): VenueDrawingMark[] {
  const out: VenueDrawingMark[] = []
  for (const t of texts) {
    const label = t.text.trim()
    if (label.length > 32 || !CONTROL.test(label)) continue
    if (out.some((m) => Math.hypot(m.x - t.cx, m.y - t.cy) < 12)) continue
    const angle = t.angle ?? (t.dir === 'v' ? 90 : 0)
    // the smallest filled box around the label
    const box = shapes.filter((s) => s.fill && s.x <= t.cx && s.x + s.w >= t.cx && s.y <= t.cy && s.y + s.h >= t.cy &&
      s.w >= Math.min(t.w, 6) && s.w < 300 && s.h < 300 && s.complexity <= 20).sort((p, q) => p.w * p.h - q.w * q.h)[0]
    let w = Math.max(t.w * 1.15, 10), d = Math.max(t.h * 2.2, 5), cx = t.cx, cy = t.cy
    if (box) {
      const th = (Math.abs(angle) % 90) * Math.PI / 180, co = Math.cos(th), si = Math.sin(th), c2 = co * co - si * si
      const W = box.w, H = box.h
      if (Math.abs(c2) > 0.3) { const bw = (W * co - H * si) / c2, bh = (H * co - W * si) / c2; if (bw > 0 && bh > 0) { w = bw; d = bh } }
      else { w = W; d = H }
      if (angle && Math.abs(angle) > 45 && Math.abs(angle) < 135) [w, d] = [d, w]
      cx = box.x + box.w / 2; cy = box.y + box.h / 2
    }
    out.push({ id: uid(), kind: 'control', label: label.replace(/^4V/i, 'AV').replace(/contro[i1]$/i, 'Control'), source: t.source === 'pdf' ? 'label' : 'symbol', x: cx, y: cy,
      width: Math.max(w, d), height: Math.min(w, d), angle: -angle })
  }
  return out
}
