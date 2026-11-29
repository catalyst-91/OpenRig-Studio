// Import PDF pages and DXF layers as scaled underlays.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import DxfParser from 'dxf-parser'
import type { HouseRigPoint, Underlay } from '../lib/types'
import { uid } from '../lib/store'
import { rigPointLabel, rigPointLayer } from '../engine/houseRigging'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export interface PdfInfo {
  pages: { index: number; widthPt: number; heightPt: number; thumb: string }[]
  doc: pdfjs.PDFDocumentProxy
}

export async function openPdf(data: Uint8Array): Promise<PdfInfo> {
  const doc = await pdfjs.getDocument({ data: data.slice() }).promise
  const pages: PdfInfo['pages'] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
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
  const target = 4096
  const s = Math.min(target / vp1.width, target / vp1.height)
  const vp = page.getViewport({ scale: s })
  const c = document.createElement('canvas')
  c.width = Math.round(vp.width)
  c.height = Math.round(vp.height)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, c.width, c.height)
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise
  const mPerPt = (0.0254 / 72) * scaleDenominator
  const rigPoints: HouseRigPoint[] = []
  const text = await page.getTextContent()
  for (const item of text.items) {
    if (!('str' in item)) continue
    const label = rigPointLabel(item.str)
    if (!label) continue
    const [x, y] = vp1.convertToViewportPoint(item.transform[4], item.transform[5])
    rigPoints.push({ id: uid(), label, x: (x - vp1.width / 2) * mPerPt, y: (vp1.height / 2 - y) * mPerPt, source: 'label' })
  }
  return {
    id: uid(),
    name: `${name} – p${index}`,
    kind: 'pdf',
    image: c.toDataURL('image/jpeg', 0.9),
    rigPoints,
    widthM: vp1.width * mPerPt,
    heightM: vp1.height * mPerPt,
    offset: { x: 0, y: 0 },
    rotation: 0,
    z: 0.002,
    opacity: 0.6,
    visible: true,
    color: '#ffffff'
  }
}

const INSUNITS: Record<number, number> = { 0: 0.001, 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 }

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
