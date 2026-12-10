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
import { findLegend, inBox, legendSymbols, type SheetLegend } from '../engine/sheetLegend'
import { pointNotes, readSheetNotes } from '../engine/sheetNotes'
import { classifyHoles, darkInk, furnitureScale, measureSpaces, type FurnitureScale, type Hole, type Space } from '../engine/seatDetect'
import { readPointSchedule } from '../engine/pointSchedule'
import { isSeatingLayout, readTitleBlock, titlePaper, titlePax, titleScale } from '../engine/titleBlock'
import { pointInPolygon } from '../engine/roomOutline'
import { distToOutline as distToPoly } from '../engine/rigChanges'
import { inferVenueMarks, venueMarkKinds, type DrawingOutline, type PdfPlanShape, type DrawingPoint, type VenueDrawingMark, type SheetScaleInfo, type VenueMarkKind } from '../engine/venueDrawing'
import { detectScale, ocrToSheetText, PAPER_MM, titleScaleCandidate, type ScaleCandidate, type SheetText } from '../engine/sheetScale'
import { rigPointLabel, rigPointLayer } from '../engine/houseRigging'
import { findOutlines, maskFromSource } from './roomDetect'
import { areaMarks } from '../engine/venueAreas'
import { doorMarks } from '../engine/venueDoors'
import type { InkMask } from '../engine/roomOutline'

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

/** The text of each page of a PDF, one line per text row (for reading spec sheets and manuals). */
export async function pdfPageTexts(data: Uint8Array, maxPages = 120): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: data.slice(), useWorkerFetch: false, BinaryDataFactory: PdfDecoderData }).promise
  const pages: string[] = []
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const content = await (await doc.getPage(i)).getTextContent()
      let line = '', lastY: number | undefined
      const rows: string[] = []
      for (const item of content.items as { str?: string; transform?: number[]; hasEOL?: boolean }[]) {
        if (typeof item.str !== 'string') continue
        const y = item.transform?.[5]
        if (lastY !== undefined && y !== undefined && Math.abs(y - lastY) > 2) { rows.push(line); line = '' }
        line += (line && !line.endsWith(' ') ? ' ' : '') + item.str
        lastY = y
        if (item.hasEOL) { rows.push(line); line = ''; lastY = undefined }
      }
      if (line) rows.push(line)
      pages.push(rows.map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'))
    }
  } finally { void doc.cleanup() }
  return pages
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
  let mask: InkMask | undefined
  if (['plan', 'universe', 'dmx'].includes(evidence.kind)) try { mask = maskFromSource(canvas, canvas.width, canvas.height) } catch { /* outlines are optional */ }
  canvas.width = 0
  canvas.height = 0
  const treatAsDrawing = ['plan', 'elevation', 'universe', 'dmx'].includes(evidence.kind)
  const isPlan = ['plan', 'universe', 'dmx'].includes(evidence.kind)
  const shapes = treatAsDrawing ? pdfPlanShapes(await page.getOperatorList(), vp1.transform) : []
  const result = treatAsDrawing ? inferVenueMarks(shapes, labels, vp1.width, vp1.height, uid, evidence.kind === 'elevation') : { marks: [], bar: undefined }
  // ----- automatic scale: dimension lines, scale bars and printed ratios; outlined text is read locally on macOS -----
  const PT = 0.0254 / 72
  let texts = sheetTexts(text.items, vp1)
  // the title block's numbers (PAX, job and sheet numbers, dates) are not dimensions
  let titleBlock = readTitleBlock(texts)
  // a rigging point schedule (POINT NAME / X DIM / Y DIM / LOAD) is a table of offsets, not dimension lines
  let schedule = treatAsDrawing ? readPointSchedule(texts) : undefined
  const inSchedule = (t: SheetText) => !!schedule && t.cx >= schedule.box.x0 && t.cx <= schedule.box.x1 && t.cy >= schedule.box.y0 && t.cy <= schedule.box.y1
  const scaleOpts = () => {
    const extra: ScaleCandidate[] = []
    const ts = titleScale(titleBlock)
    if (ts) extra.push(titleScaleCandidate(ts.n, ts.paper ?? titlePaper(titleBlock), `title block "SCALE ${titleBlock!.fields.scale}"`, vp1.width, vp1.height))
    const exclude = new Set<SheetText>(titleBlock?.members as Set<SheetText> | undefined)
    for (const t of texts) if (inSchedule(t)) exclude.add(t)
    return { exclude, extra }
  }
  let found = isPlan ? detectScale(shapes, texts, vp1.width, vp1.height, scaleOpts()) : undefined
  let ocr = false
  // outlined (vector) text is invisible to the PDF text layer: read it when there is no measured evidence or no title block
  if (isPlan && found && (!found.candidates.some((c) => c.method !== 'ratio') || !titleBlock) && typeof window !== 'undefined' && window.api?.platform === 'darwin') {
    try {
      const upright = await window.api.recogniseDrawingText(image)
      const turned = await window.api.recogniseDrawingText(await rotateDataUrl(image))
      texts = [...texts, ...ocrToSheetText(upright, vp1.width, vp1.height), ...ocrToSheetText(turned, vp1.width, vp1.height, true)]
      titleBlock = readTitleBlock(texts) ?? titleBlock
      schedule = schedule ?? readPointSchedule(texts)
      found = detectScale(shapes, texts, vp1.width, vp1.height, scaleOpts())
      ocr = true
    } catch { /* text recognition is optional */ }
  }
  // ----- nothing printed to scale by: repeated furniture (banquet rounds, chair rows) gives the scale -----
  let furniture: FurnitureScale | undefined
  if (isPlan && found && found.confidence !== 'high') try {
    furniture = furnitureScale(await pageSpaces(page))
    // weak furniture readings (rows of squares on a rigging plot) are not evidence at all
    if (furniture && furnitureWeight(furniture, titleBlock) >= 0.8) {
      const fc: ScaleCandidate = { method: 'furniture', label: furniture.label, mPerPt: furniture.mPerUnit, weight: furnitureWeight(furniture, titleBlock) }
      const opts = scaleOpts()
      found = detectScale(shapes, texts, vp1.width, vp1.height, { ...opts, extra: [...opts.extra, fc] })
      // one stray dimension reading that disagrees with the furniture by over 25 % is a misread
      const g = found.agreeing
      if (fc.weight >= 0.8 && !g.includes(fc) && g.length === 1 && Math.abs(g[0].mPerPt / fc.mPerPt - 1) > 0.25)
        found = { ...found, best: fc, agreeing: [fc], confidence: 'medium' }
      else if (g.includes(fc) && g.length >= 2 && found.confidence !== 'high') found = { ...found, confidence: 'high' }
    }
  } catch { /* furniture scale is optional */ }
  const useDetected = !!found?.best && (found.confidence === 'high' || found.confidence === 'medium')
  const mPerPt = useDetected ? found!.best!.mPerPt : PT * scaleDenominator
  const local = (point: DrawingPoint) => ({ x: (point.x - vp1.width / 2) * mPerPt, y: (vp1.height / 2 - point.y) * mPerPt })
  if (isPlan) for (const m of areaMarks(texts, shapes, mPerPt, uid)) {
    // a sized area replaces the plain label marker for the same feature
    result.marks = result.marks.filter((o) => !(o.kind === m.kind && o.source === 'label' && Math.hypot(o.x - m.x, o.y - m.y) < 40))
    result.marks.push(m)
  }
  if (isPlan) result.marks.push(...doorMarks(shapes, mPerPt, uid))
  // ----- seating and tables from the enclosed spaces in the line-work (any drafting style, any scale) -----
  if (isPlan) try {
    for (const hole of await seatingHoles(page, mPerPt)) {
      const kind = hole.kind
      const at = { x: hole.x, y: hole.y }
      const near = (r: number) => result.marks.find((m) => (m.kind === kind || (kind === 'long-table' && m.kind === 'table')) && Math.hypot(m.x - at.x, m.y - at.y) * mPerPt < r)
      const same = near(kind === 'chair' ? 0.3 : 0.8)
      if (same) { if (kind !== 'chair') { same.width = hole.length / mPerPt; same.height = hole.width / mPerPt } continue }
      const count = result.marks.filter((m) => m.kind === kind).length + 1
      result.marks.push({ id: uid(), kind, label: venueMarkLabel(kind) + ' ' + count, source: 'symbol', ...at,
        width: kind === 'chair' ? undefined : hole.length / mPerPt, height: kind !== 'chair' && hole.length - hole.width > 0.1 ? hole.width / mPerPt : undefined,
        angle: kind !== 'chair' && hole.length - hole.width > 0.1 ? -hole.angle : undefined })
    }
  } catch { /* seating is optional */ }
  // the title block's cells are oblong boxes too: nothing in the title strip (or column) is furniture
  if (isPlan && titleBlock) {
    const b = titleBlock.box, pad = 0.02 * Math.min(vp1.width, vp1.height)
    const strip = b.x1 - b.x0 >= b.y1 - b.y0
    // the cells reach a little past the printed labels; furniture beside a corner title block stays
    const reachX = 0.25 * vp1.width, reachY = 0.25 * vp1.height
    const inTitle = (m: DrawingPoint) => strip
      ? b.y0 > vp1.height * 0.5 && m.y >= b.y0 - pad && m.x >= b.x0 - reachX && m.x <= b.x1 + reachX
      : b.x0 > vp1.width * 0.5 && m.x >= b.x0 - pad && m.y >= b.y0 - reachY && m.y <= b.y1 + reachY
    result.marks = result.marks.filter((m) => !(['chair', 'table', 'long-table'].includes(m.kind) && inTitle(m)))
  }
  // ----- legend / symbol key: drop the sample symbols, then find every other copy of each keyed symbol -----
  let legend: SheetLegend | undefined
  if (treatAsDrawing) legend = findLegend(texts.map((t) => ({ text: t.text, x: t.cx, y: t.cy, h: t.h, w: t.dir === 'h' ? t.w : 0 })), true)
  if (legend && isPlan) {
    const sig = (s: PdfPlanShape) => `${Math.round(s.w * 2)}x${Math.round(s.h * 2)}|${s.complexity}|${s.stroke ?? ''}|${s.fill ?? ''}`
    const small = shapes.filter((s) => s.w > 1 && s.h > 1 && s.w < 80 && s.h < 80)
    legendSymbols(legend, small.map((s) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2, key: sig(s) })), (e) => e.x - (e.w ?? 0) / 2)
    const box = legend.box
    result.marks = result.marks.filter((m) => !inBox(box, m))
    for (const e of legend.entries) {
      if (!e.symbol || e.kind === 'ignore' || e.kind === 'door') continue
      const kind = e.kind
      let n = 0
      for (const s of small) {
        if (sig(s) !== e.symbol) continue
        const at = { x: s.x + s.w / 2, y: s.y + s.h / 2 }
        if (inBox(box, at) || result.marks.some((m) => m.kind === kind && Math.hypot(m.x - at.x, m.y - at.y) < Math.max(s.w, s.h) * 0.6)) continue
        if (n++ > 4000) break
        const count = result.marks.filter((m) => m.kind === kind).length + 1
        result.marks.push({ id: uid(), kind, label: venueMarkLabel(kind) + ' ' + count, source: 'symbol', ...at, width: kind === 'table' ? Math.max(s.w, s.h) : undefined })
      }
      e.found = n
    }
  }
  // ----- printed heights, point loads, stage height and screen trim -----
  const rawNotes = treatAsDrawing ? readSheetNotes(texts.filter((t) => !legend || !inBox(legend.box, { x: t.cx, y: t.cy })).map((t) => ({ text: t.text, x: t.cx, y: t.cy }))) : undefined
  const scaleInfo: SheetScaleInfo | undefined = found && isPlan ? {
    confidence: found.confidence, ratio: mPerPt / PT, applied: useDetected ? 'detected' : 'entered', entered: scaleDenominator, ocr,
    candidates: found.candidates.map((c) => ({ method: c.method, label: c.label, ratio: c.mPerPt / PT, lengthM: c.lengthM,
      from: c.from && local(c.from), to: c.to && local(c.to), agrees: found!.agreeing.includes(c) }))
  } : undefined
  const bar = result.bar
  // ----- room walls and a labelled stage, traced from the raster -----
  let outlines: ReturnType<typeof findOutlines> | undefined
  if (mask && isPlan) try {
    const audience = result.marks.filter((m) => m.kind === 'chair' || m.kind === 'table' || m.kind === 'long-table' || m.kind === 'control').map(local)
    // clear each table with its chairs: points over the whole footprint, 0.5 m apart
    const furniture = result.marks.filter((m) => m.kind === 'chair' || m.kind === 'table' || m.kind === 'long-table').flatMap((m) => {
      const c = local(m)
      if (m.kind === 'chair' || !m.width) return [c]
      const pts = [c]
      if (m.kind === 'table') {
        const R = m.width * mPerPt / 2 + 1.2 // chairs and the clearance circle often drawn round each setting
        for (let r = 0.5; r <= R; r += 0.5) for (let k = 0, n = Math.ceil(2 * Math.PI * r / 0.5); k < n; k++) pts.push({ x: c.x + Math.cos(2 * Math.PI * k / n) * r, y: c.y + Math.sin(2 * Math.PI * k / n) * r })
      } else {
        const L = m.width * mPerPt, Wd = (m.height ?? 0.75 / mPerPt) * mPerPt + 1, a = (m.angle ?? 0) * Math.PI / 180
        for (let u = -L / 2; u <= L / 2; u += 0.5) for (let v = -Wd / 2; v <= Wd / 2; v += 0.5) pts.push({ x: c.x + u * Math.cos(a) - v * Math.sin(a), y: c.y + u * Math.sin(a) + v * Math.cos(a) })
      }
      return pts
    })
    outlines = findOutlines(mask, { widthM: vp1.width * mPerPt, heightM: vp1.height * mPerPt }, audience,
      texts.map((t) => ({ text: t.text, ...local({ x: t.cx, y: t.cy }) })), furniture,
      result.marks.filter((m) => m.kind === 'control' && m.width && m.height).map((m) => {
        const c = local(m), w = m.width! * mPerPt / 2, d = m.height! * mPerPt / 2, r = (m.angle ?? 0) * Math.PI / 180
        return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => ({ x: c.x + x * Math.cos(r) - y * Math.sin(r), y: c.y + x * Math.sin(r) + y * Math.cos(r) }))
      }))
  } catch { /* outlines are optional */ }
  page.cleanup()
  // furniture belongs inside the room, on the stage or in a traced side space (title blocks and legends are not)
  if (outlines?.room) {
    const zones = [outlines.room, outlines.stage, ...(outlines.secondary ?? [])].filter((o): o is DrawingOutline => !!o).map((o) => o.outline)
    const inZone = (q: DrawingPoint) => zones.some((z) => pointInPolygon(q, z) || distToPoly(q, z) < 0.5)
    const seats = result.marks.filter((m) => ['chair', 'table', 'long-table'].includes(m.kind))
    const inside = seats.filter((m) => inZone(local(m))).length
    // a traced "room" that holds only a sliver of the furniture is a wrong trace (a lectern, a bar, a side room), not the room
    if (seats.length >= 40 && inside < seats.length * 0.3) { (outlines as { room?: DrawingOutline }).room = undefined }
    else result.marks = result.marks.filter((m) => !['chair', 'table', 'long-table'].includes(m.kind) || inZone(local(m)))
    // long curved risers (choir steps) on or behind the stage read as long tables
    const stageZone = outlines.stage?.outline
    if (stageZone) result.marks = result.marks.filter((m) => !(m.kind === 'long-table' && (m.width ?? 0) * mPerPt > 4.5 && (pointInPolygon(local(m), stageZone) || distToPoly(local(m), stageZone) < 6)))
  }
  const notes = rawNotes && (rawNotes.heights.length || rawNotes.loads.length) ? {
    ...rawNotes, heights: rawNotes.heights.map((h) => ({ ...h, ...local(h) })), loads: rawNotes.loads.map((l) => ({ ...l, ...local(l) }))
  } : undefined
  const localMarks = result.marks.map((mark) => ({ ...mark, ...local(mark), width: mark.width == null ? undefined : mark.width * mPerPt, height: mark.height == null ? undefined : mark.height * mPerPt }))
  if (notes) {
    const points = localMarks.filter((m) => m.kind === 'rig-point')
    pointNotes(points, notes, 2).forEach((n, k) => { points[k].maxKg = n.maxKg; points[k].heightM = n.heightM })
  }
  const localLegend = legend && { ...legend, box: (() => { const a = local({ x: legend.box.x0, y: legend.box.y0 }), b = local({ x: legend.box.x1, y: legend.box.y1 }); return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) } })(),
    entries: legend.entries.map((e) => ({ ...e, ...local(e), h: e.h * mPerPt, w: e.w == null ? undefined : e.w * mPerPt })) }
  return {
    id: uid(),
    name: `${name} – p${index}`,
    kind: 'pdf',
    image,
    pdfSet: { file: name, page: index, widthPt: vp1.width, heightPt: vp1.height },
    venueEvidence: evidence,
    venueDrawing: {
      scale: scaleInfo,
      room: outlines?.room,
      stage: outlines?.stage,
      secondary: outlines?.secondary?.length ? outlines.secondary : undefined,
      marks: localMarks,
      notes,
      legend: localLegend,
      bar: bar && { ...bar, from: local(bar.from), to: local(bar.to) },
      title: titleBlock && { fields: titleBlock.fields, pax: titlePax(titleBlock) },
      schedule: schedule && { points: schedule.points, totalKg: schedule.totalKg, unit: schedule.unit }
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

/**
 * Read text from an image in overlapping tiles, enlarged so small title-block and schedule text is legible
 * (one pass over a whole sheet misses most of it). Rows are returned in 0..1 page coordinates.
 */
export async function recogniseTiled(url: string, cols = 3, rows = 2) {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
  const W = img.naturalWidth, H = img.naturalHeight
  const tw = W / cols, th = H / rows, pad = Math.min(tw, th) * 0.12
  const zoom = Math.max(1, Math.min(3, 1800 / Math.max(tw + 2 * pad, th + 2 * pad)))
  const out: { text: string; x: number; y: number; w: number; h: number }[] = []
  const c = document.createElement('canvas'), g = c.getContext('2d')!
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = Math.max(0, i * tw - pad), y0 = Math.max(0, j * th - pad), x1 = Math.min(W, (i + 1) * tw + pad), y1 = Math.min(H, (j + 1) * th + pad)
    c.width = Math.round((x1 - x0) * zoom); c.height = Math.round((y1 - y0) * zoom)
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height)
    const found = await window.api.recogniseDrawingText(c.toDataURL('image/jpeg', 0.92), true)
    for (const r of found) {
      const q = { text: r.text, x: (x0 + r.x * (x1 - x0)) / W, y: (y0 + r.y * (y1 - y0)) / H, w: r.w * (x1 - x0) / W, h: r.h * (y1 - y0) / H }
      // the same words read again in a tile overlap
      if (out.some((o) => o.text === q.text && Math.abs(o.x - q.x) < q.w * 0.5 + 0.002 && Math.abs(o.y - q.y) < q.h + 0.002)) continue
      out.push(q)
    }
  }
  c.width = c.height = 0
  return { rows: out, width: W, height: H }
}

/**
 * A venue or rigging sheet supplied as an image (JPG, PNG, a photo of a print): text is read locally on macOS,
 * then the title block, printed scale, scale bars, point schedule, notes, legend and furniture are read as for a PDF.
 * The page size comes from the title block ("SCALE@ A3", "ARCH D"), else A3 is assumed and the scale must be confirmed.
 */
export async function imageSheetUnderlay(url: string, name: string, scaleDenominator: number): Promise<Underlay> {
  const { rows, width: W, height: H } = await recogniseTiled(url)
  // first in pixel units, to find the paper size
  let texts = ocrToSheetText(rows, W, H)
  let titleBlock = readTitleBlock(texts)
  const paper = titlePaper(titleBlock)
  const longMM = (paper && PAPER_MM[paper]) || 420
  const ptPerPx = longMM / Math.max(W, H) * 72 / 25.4
  const wPt = W * ptPerPx, hPt = H * ptPerPx
  texts = ocrToSheetText(rows, wPt, hPt)
  titleBlock = readTitleBlock(texts)
  const schedule = readPointSchedule(texts)
  const inSchedule = (t: SheetText) => !!schedule && t.cx >= schedule.box.x0 && t.cx <= schedule.box.x1 && t.cy >= schedule.box.y0 && t.cy <= schedule.box.y1
  const exclude = new Set<SheetText>(titleBlock?.members as Set<SheetText> | undefined)
  for (const t of texts) if (inSchedule(t)) exclude.add(t)
  const extra: ScaleCandidate[] = []
  const ts = titleScale(titleBlock)
  if (ts) extra.push(titleScaleCandidate(ts.n, ts.paper ?? paper, `title block "SCALE ${titleBlock!.fields.scale}"`, wPt, hPt))
  // pixels: ink for furniture
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0)
  const ink = darkInk(g.getImageData(0, 0, W, H).data, W, H)
  c.width = c.height = 0
  let furniture: FurnitureScale | undefined
  try {
    const spaces = measureSpaces(ink, W, H, 20, W * H / 20).map((s) => ({ ...s, x: s.x * ptPerPx, y: s.y * ptPerPx, L: s.L * ptPerPx, W: s.W * ptPerPx, area: s.area * ptPerPx * ptPerPx, bw: s.bw * ptPerPx, bh: s.bh * ptPerPx, ea: s.ea * ptPerPx, eb: s.eb * ptPerPx }))
    furniture = furnitureScale(spaces)
    if (furniture && furnitureWeight(furniture, titleBlock) >= 0.8) extra.push({ method: 'furniture', label: furniture.label, mPerPt: furniture.mPerUnit, weight: furnitureWeight(furniture, titleBlock) })
  } catch { /* furniture is optional */ }
  const found = detectScale([], texts, wPt, hPt, { exclude, extra })
  const PT = 0.0254 / 72
  // a printed ratio on an image is only as good as the assumed paper size: without a named paper, a lone ratio is a hint
  const useDetected = !!found.best && (found.confidence === 'high' || found.confidence === 'medium')
  const mPerPt = useDetected ? found.best!.mPerPt : PT * (ts && paper ? ts.n : scaleDenominator)
  const local = (point: DrawingPoint) => ({ x: (point.x - wPt / 2) * mPerPt, y: (hPt / 2 - point.y) * mPerPt })
  const marks: VenueDrawingMark[] = []
  const ppm = 1 / (ptPerPx * mPerPt)
  // seats only on a seating layout (rounds with chairs, or the title says so): fixtures and motor symbols on a rigging plot are not chairs
  const seating = isSeatingLayout(titleBlock) || !!furniture?.seatsPerTable
  if (seating && ppm >= 12) for (const h of classifyHoles(ink, W, H, ppm)) {
    const at = { x: h.x * ptPerPx, y: h.y * ptPerPx }
    if (titleBlock && at.x >= titleBlock.box.x0 && at.x <= titleBlock.box.x1 && at.y >= titleBlock.box.y0 && at.y <= titleBlock.box.y1) continue
    const count = marks.filter((m) => m.kind === h.kind).length + 1
    marks.push({ id: uid(), kind: h.kind, label: venueMarkLabel(h.kind) + ' ' + count, source: 'symbol', ...local(at),
      width: h.kind === 'chair' ? undefined : h.length, height: h.kind !== 'chair' && h.length - h.width > 0.1 ? h.width : undefined,
      angle: h.kind !== 'chair' && h.length - h.width > 0.1 ? -h.angle : undefined })
  }
  const rawNotes = readSheetNotes(texts.filter((t) => !exclude.has(t)).map((t) => ({ text: t.text, x: t.cx, y: t.cy })))
  const notes = rawNotes.heights.length || rawNotes.loads.length ? { ...rawNotes, heights: rawNotes.heights.map((h) => ({ ...h, ...local(h) })), loads: rawNotes.loads.map((l) => ({ ...l, ...local(l) })) } : undefined
  const legend = findLegend(texts.map((t) => ({ text: t.text, x: t.cx, y: t.cy, h: t.h, w: t.dir === 'h' ? t.w : 0 })), true)
  const localLegend = legend && { ...legend, box: (() => { const a = local({ x: legend.box.x0, y: legend.box.y0 }), b = local({ x: legend.box.x1, y: legend.box.y1 }); return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) } })(),
    entries: legend.entries.map((e) => ({ ...e, ...local(e), h: e.h * mPerPt, w: e.w == null ? undefined : e.w * mPerPt })) }
  const evidence = parseVenueEvidence(name, rows, true)
  return {
    id: uid(), name, kind: 'image', image: url,
    venueEvidence: evidence,
    venueDrawing: {
      scale: { confidence: found.confidence, ratio: mPerPt / PT, applied: useDetected ? 'detected' : 'entered', entered: scaleDenominator, ocr: true,
        candidates: found.candidates.map((cd) => ({ method: cd.method, label: cd.label, ratio: cd.mPerPt / PT, lengthM: cd.lengthM, from: cd.from && local(cd.from), to: cd.to && local(cd.to), agrees: found.agreeing.includes(cd) })) },
      marks, notes, legend: localLegend,
      title: titleBlock && { fields: titleBlock.fields, pax: titlePax(titleBlock) },
      schedule: schedule && { points: schedule.points, totalKg: schedule.totalKg, unit: schedule.unit }
    },
    widthM: wPt * mPerPt, heightM: hPt * mPerPt,
    offset: { x: 0, y: 0 }, rotation: 0, z: 0.002, opacity: 0.6, visible: true, color: '#ffffff'
  }
}

const venueMarkLabel = (k: VenueMarkKind) => venueMarkKinds[k]

/** Rounds set with a full ring of chairs are good evidence; rows of seat-sized squares only on a sheet titled as a seating layout. */
function furnitureWeight(f: FurnitureScale, tb: ReturnType<typeof readTitleBlock>) {
  if (!f.strong) return 0.5
  return f.seatsPerTable || isSeatingLayout(tb) ? 0.8 : 0.5
}

/** Chairs and tables found in the enclosed spaces of the plan, rendered in overlapping tiles at ~40 px/m (positions in page points). */
/** Every enclosed space on the page, measured in page points (for the furniture scale). */
export async function pageSpaces(page: pdfjs.PDFPageProxy): Promise<Space[]> {
  const vp1 = page.getViewport({ scale: 1 })
  const pxPerPt = Math.min(4, 9000 / Math.max(vp1.width, vp1.height))
  const W = Math.ceil(vp1.width * pxPerPt), H = Math.ceil(vp1.height * pxPerPt)
  const T = 2600, overlap = 400
  const out: Space[] = []
  const seen = new Set<string>() // spaces in the tile overlaps are measured twice
  const canvas = document.createElement('canvas')
  canvas.width = T; canvas.height = T
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  for (let ty = 0; ty < H; ty += T - overlap) for (let tx = 0; tx < W; tx += T - overlap) {
    const tw = Math.min(T, W - tx), th = Math.min(T, H - ty)
    if (tw < overlap / 2 || th < overlap / 2) continue
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, T, T)
    await page.render({ canvas, canvasContext: g, viewport: page.getViewport({ scale: pxPerPt, offsetX: -tx, offsetY: -ty }) }).promise
    for (const s of measureSpaces(darkInk(g.getImageData(0, 0, tw, th).data, tw, th), tw, th, 40, 250000)) {
      const k = 1 / pxPerPt
      const p = { ...s, x: (s.x + tx) * k, y: (s.y + ty) * k, L: s.L * k, W: s.W * k, area: s.area * k * k, bw: s.bw * k, bh: s.bh * k, ea: s.ea * k, eb: s.eb * k }
      const key = `${Math.round(p.x / 2)},${Math.round(p.y / 2)},${Math.round(p.area)}`
      if (seen.has(key)) continue
      seen.add(key); out.push(p)
    }
    if (out.length > 30000) break
  }
  canvas.width = canvas.height = 0
  return out
}

export async function seatingHoles(page: pdfjs.PDFPageProxy, mPerPt: number) {
  const vp1 = page.getViewport({ scale: 1 })
  const pxPerPt = Math.min(40 * mPerPt, 9000 / Math.max(vp1.width, vp1.height))
  const ppm = pxPerPt / mPerPt
  if (ppm < 16) return []
  const W = Math.ceil(vp1.width * pxPerPt), H = Math.ceil(vp1.height * pxPerPt)
  const T = 2600, overlap = Math.min(T / 3, Math.round(12 * ppm))
  const found: (Hole & { x: number; y: number })[] = []
  const canvas = document.createElement('canvas')
  canvas.width = T; canvas.height = T
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  for (let ty = 0; ty < H; ty += T - overlap) for (let tx = 0; tx < W; tx += T - overlap) {
    const tw = Math.min(T, W - tx), th = Math.min(T, H - ty)
    if (tw < overlap / 2 || th < overlap / 2) continue
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, T, T)
    const viewport = page.getViewport({ scale: pxPerPt, offsetX: -tx, offsetY: -ty })
    await page.render({ canvas, canvasContext: g, viewport }).promise
    const data = g.getImageData(0, 0, tw, th).data
    for (const h of classifyHoles(darkInk(data, tw, th), tw, th, ppm)) {
      const x = (h.x + tx) / pxPerPt, y = (h.y + ty) / pxPerPt
      if (found.some((f) => f.kind === h.kind && Math.hypot(f.x - x, f.y - y) * mPerPt < 0.15)) continue
      found.push({ ...h, x, y })
    }
    if (found.length > 20000) break
  }
  canvas.width = canvas.height = 0
  return found
}
const INSUNITS: Record<number, number> = { 0: 0.001, 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 }

/** Read painted path bounds in viewport coordinates. Image masks and clips are ignored. */
export function pdfPlanShapes(ops: Awaited<ReturnType<pdfjs.PDFPageProxy['getOperatorList']>>, matrix: number[]) {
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
      // on-curve points of short open paths (door swings, arcs drawn as curves or polylines)
      let points: PdfPlanShape['points']
      let curved = false
      if (path && path.length > 6 && path.length <= 160 && stroked.has(operation)) {
        points = []
        let cx = 0, cy = 0
        for (let k = 0; k < path.length;) {
          const op = path[k++]
          if (op === 0 || op === 1) { cx = path[k++]; cy = path[k++]; points.push(point(cx, cy)) }
          else if (op === 2) {
            const [x1, y1, x2, y2, x3, y3] = [path[k], path[k + 1], path[k + 2], path[k + 3], path[k + 4], path[k + 5]]; k += 6
            for (const t of [0.25, 0.5, 0.75, 1]) {
              const u = 1 - t
              points.push(point(u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3))
            }
            cx = x3; cy = y3; curved = true
          } else if (op === 3) {
            const [x1, y1, x2, y2] = [path[k], path[k + 1], path[k + 2], path[k + 3]]; k += 4
            for (const t of [0.5, 1]) { const u = 1 - t; points.push(point(u * u * cx + 2 * u * t * x1 + t * t * x2, u * u * cy + 2 * u * t * y1 + t * t * y2)) }
            cx = x2; cy = y2; curved = true
          } else if (op === 4) { /* close */ } else break
        }
      }
      result.push({ x, y, diagonal, endpoints, points, curved: curved || undefined, w: Math.max(...xs) - x, h: Math.max(...ys) - y,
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
  /** sheet text (drawing units): notes, labels, legend entries */
  texts?: DxfText[]
  /** top-level and first-level block references */
  inserts?: DxfInsert[]
  /** arcs as sampled points [x,y,...], for door swings */
  arcs?: { layer: string; block?: string; points: number[] }[]
  /** closed polylines [x,y,...] (stage outlines) */
  closed?: { layer: string; points: number[] }[]
}
export interface DxfText { text: string; x: number; y: number; h: number; layer: string }
export interface DxfInsert { name: string; layer: string; x: number; y: number; rot: number; size: number }

/** MTEXT formatting removed: paragraph breaks, font and colour codes, braces. */
export const plainDxfText = (t: string) => t.replace(/\\[A-OQ-Za-oq-z][^;\\]*;/g, '').replace(/\\P/g, ' ').replace(/\\~/g, ' ').replace(/[{}]/g, '').replace(/%%[cdp]/gi, '').replace(/\s+/g, ' ').trim()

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
  const texts: DxfText[] = [], inserts: DxfInsert[] = [], arcs: NonNullable<DxfInfo['arcs']> = [], closed: NonNullable<DxfInfo['closed']> = []
  const blockSize = new Map<string, number>()
  const sizeOf = (name: string) => {
    if (blockSize.has(name)) return blockSize.get(name)!
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const add = (x: number, y: number) => { if (Number.isFinite(x) && Number.isFinite(y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } }
    for (const be of dxf.blocks?.[name]?.entities ?? []) {
      for (const v of (be.vertices as { x: number; y: number }[] | undefined) ?? []) add(v.x, v.y)
      const c = be.center as { x: number; y: number } | undefined, r = Number(be.radius)
      if (c && Number.isFinite(r)) {
        const a0 = be.type === 'ARC' ? Number(be.startAngle) : 0
        let a1 = be.type === 'ARC' ? Number(be.endAngle) : Math.PI * 2
        if (a1 < a0) a1 += Math.PI * 2
        for (let k = 0; k <= 8; k++) { const t = a0 + ((a1 - a0) * k) / 8; add(c.x + r * Math.cos(t), c.y + r * Math.sin(t)) }
      }
    }
    const size = Number.isFinite(x0) ? Math.max(x1 - x0, y1 - y0) : 0
    blockSize.set(name, size)
    return size
  }
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  const push = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    ;(segs[layer] ??= []).push(x1, y1, x2, y2)
    b.minX = Math.min(b.minX, x1, x2); b.maxX = Math.max(b.maxX, x1, x2)
    b.minY = Math.min(b.minY, y1, y2); b.maxY = Math.max(b.maxY, y1, y2)
  }
  type V = { x: number; y: number; z?: number; bulge?: number }
  const handle = (e: Record<string, unknown>, ox = 0, oy = 0, sx = 1, sy = 1, rot = 0, depth = 0, oz = 0, sz = 1, block?: string) => {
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
    if ((e.type === 'TEXT' || e.type === 'MTEXT') && depth <= 2 && texts.length < 20000) {
      const at = (e.startPoint ?? e.position) as V | undefined, str = plainDxfText(String(e.text ?? ''))
      if (at && str && Number.isFinite(at.x) && Number.isFinite(at.y)) { const q = T(at); texts.push({ text: str, x: q.x, y: q.y, h: Number(e.textHeight ?? e.height ?? 0) * Math.abs(sy), layer }) }
    }
    if (e.type === 'TEXT' || e.type === 'MTEXT') {
      const label = rigPointLabel(String(e.text ?? '')) ?? (rigPointLayer(layer) && !/^(?:swl|wll|max|cap|h|el|rl)\b|\d\s*(?:kg|t|kn|m|mm)$/i.test(String(e.text ?? '').trim()) ? String(e.text ?? '').trim().match(/^[A-Z]{0,3}[ _-]*\d{1,4}[A-Z]?$/i)?.[0] : undefined)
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
        const shut = v.length > 2 && (e.shape || Math.hypot(v[0].x - v[v.length - 1].x, v[0].y - v[v.length - 1].y) < 1e-6)
        if (shut && depth === 0 && closed.length < 5000) closed.push({ layer, points: v.flatMap((q) => { const t = T(q); return [t.x, t.y] }) })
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
        if (e.type === 'ARC' && arcs.length < 20000) {
          const pts: number[] = []
          for (let i = 0; i <= 8; i++) { const t = a0 + ((a1 - a0) * i) / 8, q = T({ x: ctr.x + r * Math.cos(t), y: ctr.y + r * Math.sin(t) }); pts.push(q.x, q.y) }
          arcs.push({ layer, block, points: pts })
        }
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
        if (depth <= 1 && inserts.length < 50000) inserts.push({ name: String(e.name), layer, x: p.x, y: p.y, rot: ((rot + brot) * 180) / Math.PI, size: sizeOf(String(e.name)) * Math.abs(sx * bsx) })
        for (const be of blk?.entities ?? []) handle({ ...be, layer: be.layer === '0' ? layer : be.layer }, p.x, p.y, sx * bsx, sy * bsy, rot + brot, depth + 1, oz + (pos.z ?? 0) * sz, sz * Number(e.zScale ?? 1), block ?? String(e.name))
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
    bounds: b,
    texts, inserts, arcs, closed
  }
}

export function dxfUnderlay(info: DxfInfo, name: string, layers: string[], unitScale: number, centre: boolean | { x: number; y: number }): Underlay {
  const segs: Record<string, number[]> = {}
  const { x: cx, y: cy } = typeof centre === 'object' ? centre : centre ? { x: (info.bounds.minX + info.bounds.maxX) / 2, y: info.bounds.minY } : { x: 0, y: 0 }
  for (const l of layers) segs[l] = (info.segments[l] ?? []).map((v, i) => (v - (i % 2 === 0 ? cx : cy)) * unitScale)
  const picked = info.rigPoints.filter((point) => layers.includes(point.layer ?? '0')).map((point) => ({
    ...point, x: (point.x - cx) * unitScale, y: (point.y - cy) * unitScale
  }))
  const symbols = picked.filter((point) => point.source === 'symbol')
  const labels = picked.filter((point) => point.source === 'label')
  const rigPoints = [...symbols, ...labels.filter((label) => !symbols.some((p) => Math.hypot(p.x - label.x, p.y - label.y) < 0.6))]
    .map((point, index) => {
      const nearby = labels.filter((label) => Math.hypot(point.x - label.x, point.y - label.y) < 0.6)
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
export function sheetTexts(items: Awaited<ReturnType<pdfjs.PDFPageProxy['getTextContent']>>['items'], vp: pdfjs.PageViewport): SheetText[] {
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

