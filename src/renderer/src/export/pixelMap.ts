// Pixel maps for content makers: a template per LED wall at its native resolution (panel seams,
// centre, safe areas, rulers, shaped-wall masks), one master raster with every wall laid out as seen
// from the front, what each show camera sees of the walls, and a spec sheet.
import JSZip from 'jszip'
import { toPicture, fov, type ShowCamera } from '../engine/cameras'
import { elecOf, ledBuild } from '../engine/led'
import { ledCanvas } from '../engine/ledCanvas'
import type { BoxObj, Project } from '../lib/types'
import { ledWalls } from './ledReports'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
export function aspect(w: number, h: number) {
  const named: [number, string][] = [[16 / 9, '16:9'], [4 / 3, '4:3'], [21 / 9, '21:9'], [1, '1:1'], [9 / 16, '9:16'], [32 / 9, '32:9'], [2, '2:1'], [3, '3:1']]
  const r = w / h, n = named.find(([v]) => Math.abs(v - r) / v < 0.01)
  if (n) return n[1]
  const g = gcd(w, h)
  return w / g <= 64 ? `${w / g}:${h / g}` : `${r.toFixed(2)}:1`
}

export interface WallMap {
  id: string; name: string; hue: number
  w: number; h: number
  /** panel size in pixels, and which panel cells exist (shaped walls) */
  panelW: number; panelH: number; cols: number; rows: number; cells: Set<number>
  widthM: number; heightM: number; pitchMm: number
  panel: string; fps: number; bitDepth: number
  /** centre in the stage frame, for the front layout and camera views */
  pos: { x: number; y: number; z: number }; rotZ: number
  /** shared processor canvas this wall is part of */
  canvas?: string
  /** place in the master raster */
  mx: number; my: number
}

export function wallMaps(p: Project): WallMap[] {
  const out: WallMap[] = []
  ledWalls(p).forEach((o, i) => {
    const b = ledBuild(o, elecOf(p.power))
    if (!b) return
    const c = ledCanvas(p, o.id)
    out.push({ id: o.id, name: o.name, hue: (i * 67 + 200) % 360, w: b.resW, h: b.resH, panelW: b.panel.pxW, panelH: b.panel.pxH, cols: b.cols, rows: b.rows, cells: new Set(b.cells),
      widthM: b.widthM, heightM: b.heightM, pitchMm: (b.widthM / b.resW) * 1000, panel: b.panel.name, fps: b.fps, bitDepth: b.bitDepth,
      pos: { ...o.pos }, rotZ: o.rot.z, canvas: c ? c.leader.name : undefined, mx: 0, my: 0 })
  })
  return out
}

/** Master raster: every wall at its native resolution, placed left to right and top to bottom as seen from
 * the audience (at the finest wall's pixels per metre), nudged apart where pitches differ and they would overlap. */
export function masterLayout(walls: WallMap[], mode: 'front' | 'row' = 'front', gap = 0): { w: number; h: number } {
  if (!walls.length) return { w: 0, h: 0 }
  if (mode === 'row') {
    let x = 0
    for (const w of [...walls].sort((a, b) => a.pos.x - b.pos.x)) { w.mx = x; w.my = 0; x += w.w + gap }
    return { w: Math.max(1, x - gap), h: Math.max(...walls.map((w) => w.h)) }
  }
  const ppm = Math.max(...walls.map((w) => w.w / w.widthM))
  const left = Math.min(...walls.map((w) => w.pos.x - w.widthM / 2)), top = Math.max(...walls.map((w) => w.pos.z + w.heightM / 2))
  const placed: WallMap[] = []
  for (const w of [...walls].sort((a, b) => a.pos.x - b.pos.x)) {
    w.mx = Math.round((w.pos.x - w.widthM / 2 - left) * ppm)
    w.my = Math.round((top - w.pos.z - w.heightM / 2) * ppm)
    // keep clear of walls already placed
    for (let guard = 0; guard < 50; guard++) {
      const hit = placed.find((q) => w.mx < q.mx + q.w + gap && q.mx < w.mx + w.w + gap && w.my < q.my + q.h && q.my < w.my + w.h)
      if (!hit) break
      w.mx = hit.mx + hit.w + gap
    }
    placed.push(w)
  }
  return { w: Math.max(...walls.map((w) => w.mx + w.w)), h: Math.max(...walls.map((w) => w.my + w.h)) }
}

export interface TemplateOptions { seams: boolean; safe: boolean; rulers: boolean; labels: boolean }
export const TEMPLATE_DEFAULTS: TemplateOptions = { seams: true, safe: true, rulers: true, labels: true }

/** The drawing for one wall, at (0,0) in its own pixel space. */
function wallBody(w: WallMap, o: TemplateOptions): string {
  const W = w.w, H = w.h, s = Math.max(1, Math.min(W, H) / 540)
  const parts: string[] = []
  parts.push(`<defs><linearGradient id="g${w.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${w.hue},55%,22%)"/><stop offset="1" stop-color="hsl(${(w.hue + 40) % 360},55%,12%)"/></linearGradient>
    <pattern id="x${w.id}" width="${12 * s}" height="${12 * s}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${12 * s}" height="${12 * s}" fill="#000"/><line x1="0" y1="0" x2="0" y2="${12 * s}" stroke="#333" stroke-width="${3 * s}"/></pattern></defs>`)
  parts.push(`<rect width="${W}" height="${H}" fill="url(#g${w.id})"/>`)
  // panels that don't exist on a shaped wall: no pixels there
  for (let r = 0; r < w.rows; r++) for (let c = 0; c < w.cols; c++) if (!w.cells.has(r * w.cols + c)) parts.push(`<rect x="${c * w.panelW}" y="${r * w.panelH}" width="${w.panelW}" height="${w.panelH}" fill="url(#x${w.id})"/>`)
  if (o.seams) {
    const lines: string[] = []
    for (let x = w.panelW; x < W; x += w.panelW) lines.push(`M${x} 0V${H}`)
    for (let y = w.panelH; y < H; y += w.panelH) lines.push(`M0 ${y}H${W}`)
    parts.push(`<path d="${lines.join('')}" stroke="hsl(${w.hue},60%,55%)" stroke-opacity=".45" stroke-width="${Math.max(1, s * 0.75)}" fill="none"/>`)
  }
  if (o.safe) {
    for (const [f, label] of [[0.9, 'Action safe 90%'], [0.8, 'Title safe 80%']] as const) {
      const mx = (W * (1 - f)) / 2, my = (H * (1 - f)) / 2
      parts.push(`<rect x="${mx}" y="${my}" width="${W - 2 * mx}" height="${H - 2 * my}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-dasharray="${8 * s} ${6 * s}" stroke-width="${s}"/><text x="${mx + 6 * s}" y="${my + 16 * s}" fill="#fff" fill-opacity=".6" font-size="${12 * s}">${label}</text>`)
    }
  }
  // centre cross and circle
  const r = Math.min(W, H) * 0.18
  parts.push(`<g stroke="#fff" stroke-opacity=".8" stroke-width="${1.5 * s}" fill="none"><path d="M${W / 2} 0V${H}M0 ${H / 2}H${W}" stroke-opacity=".35"/><circle cx="${W / 2}" cy="${H / 2}" r="${r}"/><path d="M${W / 2 - 14 * s} ${H / 2}h${28 * s}M${W / 2} ${H / 2 - 14 * s}v${28 * s}"/></g>`)
  if (o.rulers) {
    const step = W >= 2000 ? 200 : 100, ticks: string[] = [], txt: string[] = []
    for (let x = 0; x <= W; x += step) { ticks.push(`M${x} 0v${(x % (step * 5) ? 8 : 18) * s}M${x} ${H}v${-(x % (step * 5) ? 8 : 18) * s}`); if (x && x % (step * 5) === 0) txt.push(`<text x="${x + 3 * s}" y="${30 * s}" font-size="${11 * s}" fill="#fff" fill-opacity=".7">${x}</text>`) }
    for (let y = 0; y <= H; y += step) { ticks.push(`M0 ${y}h${(y % (step * 5) ? 8 : 18) * s}M${W} ${y}h${-(y % (step * 5) ? 8 : 18) * s}`); if (y && y % (step * 5) === 0) txt.push(`<text x="${22 * s}" y="${y + 4 * s}" font-size="${11 * s}" fill="#fff" fill-opacity=".7">${y}</text>`) }
    parts.push(`<path d="${ticks.join('')}" stroke="#fff" stroke-opacity=".7" stroke-width="${s}"/>${txt.join('')}`)
  }
  if (o.labels) {
    const fs = Math.max(10, Math.min(W / 14, H / 7))
    parts.push(`<g font-family="Inter,Helvetica,Arial,sans-serif" text-anchor="middle" fill="#fff">
      <text x="${W / 2}" y="${H / 2 - r - fs * 0.6}" font-size="${fs}" font-weight="700">${esc(w.name)}</text>
      <text x="${W / 2}" y="${H / 2 + r + fs * 0.9}" font-size="${fs * 0.55}">${W} × ${H} px · ${aspect(W, H)}</text>
      <text x="${W / 2}" y="${H / 2 + r + fs * 1.6}" font-size="${fs * 0.38}" fill-opacity=".75">${w.widthM.toFixed(2)} × ${w.heightM.toFixed(2)} m · ${w.pitchMm.toFixed(1)} mm · ${w.cols} × ${w.rows} panels of ${w.panelW} × ${w.panelH} px</text></g>`)
  }
  parts.push(`<rect x="${s / 2}" y="${s / 2}" width="${W - s}" height="${H - s}" fill="none" stroke="#fff" stroke-width="${s}"/>`)
  return parts.join('')
}

export function wallTemplateSvg(w: WallMap, o: TemplateOptions = TEMPLATE_DEFAULTS): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w.w}" height="${w.h}" viewBox="0 0 ${w.w} ${w.h}"><title>${esc(w.name)} content template</title>${wallBody(w, o)}</svg>`
}

export function masterSvg(walls: WallMap[], size: { w: number; h: number }, o: TemplateOptions = TEMPLATE_DEFAULTS): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="0 0 ${size.w} ${size.h}"><title>Master pixel map</title><rect width="100%" height="100%" fill="#000"/>${walls.map((w) => `<g transform="translate(${w.mx} ${w.my})">${wallBody(w, o)}</g>`).join('')}</svg>`
}

/** What a show camera sees of the walls: each wall's outline projected into the picture. */
export function cameraViewSvg(p: Project, cam: ShowCamera, walls: WallMap[], width = 1920): string {
  const f = fov(cam.sensor, cam.focalMm), height = Math.round(width * Math.tan((f.v * Math.PI) / 360) / Math.tan((f.h * Math.PI) / 360))
  const px = (q: { x: number; y: number; z: number }) => { const t = toPicture(cam, q); return Number.isFinite(t.u) ? { x: ((t.u + 1) / 2) * width, y: ((1 - t.v) / 2) * height, d: t.depth } : null }
  const polys: { d: number; svg: string }[] = []
  const quad = (o: { pos: { x: number; y: number; z: number }; rotZ: number; w: number; h: number; front: number }, fill: string, stroke: string, label?: string, fs = 28) => {
    const c = Math.cos((o.rotZ * Math.PI) / 180), s = Math.sin((o.rotZ * Math.PI) / 180)
    const pt = (u: number, z: number) => ({ x: o.pos.x + u * c + o.front * s, y: o.pos.y + u * s - o.front * c, z: o.pos.z + z })
    const corners = [pt(-o.w / 2, -o.h / 2), pt(o.w / 2, -o.h / 2), pt(o.w / 2, o.h / 2), pt(-o.w / 2, o.h / 2)].map(px)
    if (corners.some((q) => !q)) return
    const qs = corners as { x: number; y: number; d: number }[]
    const cx = qs.reduce((a, q) => a + q.x, 0) / 4, cy = qs.reduce((a, q) => a + q.y, 0) / 4
    polys.push({ d: Math.max(...qs.map((q) => q.d)), svg: `<polygon points="${qs.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>${label ? `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="middle" font-size="${fs}" fill="#fff" font-weight="700">${esc(label)}</text>` : ''}` })
  }
  for (const o of p.objects) if (o.kind === 'box' && o.role === 'deck') {
    const b = o as BoxObj, c = Math.cos((b.rot.z * Math.PI) / 180), sn = Math.sin((b.rot.z * Math.PI) / 180), z = b.pos.z + b.size.z / 2
    const qs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => px({ x: b.pos.x + (i * b.size.x / 2) * c - (j * b.size.y / 2) * sn, y: b.pos.y + (i * b.size.x / 2) * sn + (j * b.size.y / 2) * c, z }))
    if (qs.every(Boolean)) polys.push({ d: Math.max(...qs.map((q) => q!.d)), svg: `<polygon points="${qs.map((q) => `${q!.x.toFixed(1)},${q!.y.toFixed(1)}`).join(' ')}" fill="#2a2d33" stroke="#4a4f58" stroke-width="2"/>` })
  }
  for (const w of walls) quad({ pos: w.pos, rotZ: w.rotZ, w: w.widthM, h: w.heightM, front: 0.06 }, `hsl(${w.hue},55%,30%)`, `hsl(${w.hue},70%,65%)`, w.name)
  polys.sort((a, b) => b.d - a.d)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Inter,Helvetica,Arial,sans-serif"><rect width="100%" height="100%" fill="#0d0f12"/>${polys.map((x) => x.svg).join('')}
    <rect x="${width * 0.05}" y="${height * 0.05}" width="${width * 0.9}" height="${height * 0.9}" fill="none" stroke="#fff" stroke-opacity=".3" stroke-dasharray="10 8"/>
    <text x="20" y="${height - 20}" font-size="22" fill="#fff" fill-opacity=".8">${esc(cam.name)} · ${cam.focalMm} mm · ${f.h.toFixed(1)}° wide</text></svg>`
}

export function specCsv(walls: WallMap[]): string {
  const q = (v: string | number) => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  return [['Wall', 'Width px', 'Height px', 'Aspect', 'Width m', 'Height m', 'Pitch mm', 'Panel', 'Panel px', 'Panels', 'Shaped', 'Frame rate', 'Bit depth', 'Shared canvas', 'Master X', 'Master Y'],
    ...walls.map((w) => [w.name, w.w, w.h, aspect(w.w, w.h), w.widthM.toFixed(2), w.heightM.toFixed(2), w.pitchMm.toFixed(2), w.panel, `${w.panelW}x${w.panelH}`, `${w.cols}x${w.rows}`, w.cells.size < w.cols * w.rows ? 'yes' : 'no', w.fps, w.bitDepth, w.canvas ?? '', w.mx, w.my])]
    .map((r) => r.map(q).join(',')).join('\n') + '\n'
}

/** Rasterise an SVG to PNG bytes in the renderer. */
export async function svgToPng(svg: string, w: number, h: number): Promise<Uint8Array> {
  const scale = Math.min(1, 16384 / Math.max(w, h))
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Could not draw the pixel map.')); img.src = url })
    const c = document.createElement('canvas')
    c.width = Math.round(w * scale); c.height = Math.round(h * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
    if (!blob) throw new Error('Could not encode the PNG.')
    return new Uint8Array(await blob.arrayBuffer())
  } finally { URL.revokeObjectURL(url) }
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'wall'

export async function pixelMapZip(p: Project, opts: TemplateOptions, mode: 'front' | 'row', png = true): Promise<Uint8Array> {
  const walls = wallMaps(p)
  if (!walls.length) throw new Error('Add an LED wall first.')
  const size = masterLayout(walls, mode)
  const zip = new JSZip()
  for (const w of walls) {
    const svg = wallTemplateSvg(w, opts)
    zip.file(`walls/${safeName(w.name)}_${w.w}x${w.h}.svg`, svg)
    if (png) zip.file(`walls/${safeName(w.name)}_${w.w}x${w.h}.png`, await svgToPng(svg, w.w, w.h))
  }
  const master = masterSvg(walls, size, opts)
  zip.file(`master_${size.w}x${size.h}.svg`, master)
  if (png) zip.file(`master_${size.w}x${size.h}.png`, await svgToPng(master, size.w, size.h))
  for (const cam of p.cameras ?? []) {
    const svg = cameraViewSvg(p, cam, walls)
    zip.file(`cameras/${safeName(cam.name)}.svg`, svg)
    if (png) { const m = /width="(\d+)" height="(\d+)"/.exec(svg)!; zip.file(`cameras/${safeName(cam.name)}.png`, await svgToPng(svg, Number(m[1]), Number(m[2]))) }
  }
  zip.file('spec.csv', specCsv(walls))
  zip.file('README.txt', [`Pixel maps for ${p.name}`, '', 'walls/   one template per LED wall at its native resolution: panel seams, centre, action/title safe, rulers every 100 px. Hatched panels do not exist on shaped walls.',
    `master_  every wall in one raster (${mode === 'front' ? 'laid out as seen from the front at the finest pitch' : 'packed left to right'}); positions are in spec.csv.`,
    'cameras/ what each show camera sees of the walls.', '', 'Confirm the final output raster with the LED engineer before rendering: processor mapping can differ from this layout.'].join('\n'))
  return zip.generateAsync({ type: 'uint8array' })
}
