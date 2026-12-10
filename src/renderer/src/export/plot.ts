import { placedShapes } from '../engine/symbols'
import { Euler, Vector3 } from 'three'
import { triangularCornerLines } from '../engine/joints'
import { inspectCoupler } from '../engine/rigHardwareSelection'
import { ledArcPoint, ledBend, ledGrid } from '../engine/led'
import { classVisible } from '../engine/classes'
import { previewSolid } from '../engine/showPreview'
import { splColor, splGrid } from '../engine/acoustics'
// SVG drawings in stage coordinates, used both on screen and in the PDF set.
import type { FixtureObj, Project, SceneObj, SpeakerType, TrussObj } from '../lib/types'
import { findSpeaker, findTruss } from '../library/builtin'
import { arrayGeometry, ratingText, rotZ, trussEnds, type Analysis } from '../engine/analysis'

export type PlotKind = 'lighting' | 'rigging' | 'front' | 'side' | 'audio' | 'camera'

export interface PlotOpts {
  kind: PlotKind
  width: number // px
  height: number
  labels?: boolean
  route?: import('../lib/types').Vec3[]
  marks?: { name: string; id?: string; pos: import('../lib/types').Vec3; from?: import('../lib/types').Vec3; state?: 'added' | 'removed' | 'changed' }[]
  legend?: boolean
  underlays?: boolean
  registration?: { scale: number; x0: number; y0: number }
  transparent?: boolean
  spl?: boolean
  dark?: boolean
  /** sheet viewport: model point at the middle, px per metre, and mirrored for a view from the other side */
  view?: { cx: number; cy: number; scale: number; flip?: boolean }
  /** labels from a legend; undefined keeps the standard ones */
  objectLabels?: (o: SceneObj) => import('../engine/worksheets').PlacedLabel[] | undefined
  scaleDenominator?: number // for PDF (1:N at 96dpi) – undefined = fit
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const mmS = (m: number) => Math.round(m * 1000).toLocaleString('en-GB')

export function bounds(p: Project, kind: PlotKind) {
  let minX = -6, maxX = 6, minY = -4, maxY = 6
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  for (const o of p.objects) {
    const pts: { x: number; y: number; z: number }[] = [o.pos]
    if (o.kind === 'truss' && o.piece === 'ring') {
      const radius = ((o.ringDiameter ?? 4) + findTruss(o.typeId).depth) / 2
      pts.push({ x: o.pos.x - radius, y: o.pos.y - radius, z: o.pos.z }, { x: o.pos.x + radius, y: o.pos.y + radius, z: o.pos.z })
    } else if (o.kind === 'truss') pts.push(...trussEnds(o))
    if (o.kind === 'box') {
      const angle = o.rot.z * Math.PI / 180
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
      const x = (o.size.x * c + o.size.y * s) / 2, y = (o.size.x * s + o.size.y * c) / 2
      pts.push({ x: o.pos.x - x, y: o.pos.y - y, z: o.pos.z - o.size.z / 2 },
        { x: o.pos.x + x, y: o.pos.y + y, z: o.pos.z + o.size.z / 2 })
    }
    if (o.kind === 'hoist' && o.hookHeight) pts.push({ ...o.pos, z: o.hookHeight })
    for (const q of pts) {
      if (kind === 'front') add(q.x, q.z)
      else if (kind === 'side') add(q.y, q.z)
      else add(q.x, q.y)
    }
  }
  for (const zone of p.fieldWork?.zones ?? []) {
    const horizontal = kind === 'side' ? zone.pos.y : zone.pos.x
    const vertical = kind === 'front' || kind === 'side' ? zone.pos.z : zone.pos.y
    const halfWidth = (kind === 'side' ? zone.size.y : zone.size.x) / 2
    const halfHeight = (kind === 'front' || kind === 'side' ? zone.size.z : zone.size.y) / 2
    add(horizontal - halfWidth, vertical - halfHeight)
    add(horizontal + halfWidth, vertical + halfHeight)
  }
  if (kind === 'camera') for (const shot of p.preview?.shots ?? []) {
    add(shot.eye.x, shot.eye.y); add(shot.target.x, shot.target.y)
  }
  if (kind === 'audio') for (const reading of p.preview?.readings ?? []) add(reading.pos.x, reading.pos.y)
  if (kind === 'front' || kind === 'side') minY = Math.min(minY, 0)
  const pad = 1.5
  return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad }
}

export function fixtureSymbol(cls: string, size: number, fill: string, stroke: string) {
  const s = size
  switch (cls) {
    case 'moving':
      return `<rect x="${-s * 0.45}" y="${-s * 0.35}" width="${s * 0.9}" height="${s * 0.7}" rx="${s * 0.1}" fill="${fill}" stroke="${stroke}"/><circle r="${s * 0.28}" fill="none" stroke="${stroke}"/>`
    case 'profile':
      return `<path d="M${-s * 0.25} ${-s * 0.6} L${s * 0.25} ${-s * 0.6} L${s * 0.35} ${s * 0.5} L${-s * 0.35} ${s * 0.5} Z" fill="${fill}" stroke="${stroke}"/>`
    case 'par':
      return `<rect x="${-s * 0.3}" y="${-s * 0.4}" width="${s * 0.6}" height="${s * 0.8}" rx="${s * 0.3}" fill="${fill}" stroke="${stroke}"/>`
    case 'fresnel':
      return `<rect x="${-s * 0.35}" y="${-s * 0.4}" width="${s * 0.7}" height="${s * 0.8}" fill="${fill}" stroke="${stroke}"/><line x1="${-s * 0.35}" y1="${s * 0.25}" x2="${s * 0.35}" y2="${s * 0.25}" stroke="${stroke}"/>`
    case 'bar':
      return `<rect x="${-s * 0.9}" y="${-s * 0.15}" width="${s * 1.8}" height="${s * 0.3}" fill="${fill}" stroke="${stroke}"/>`
    case 'blinder':
      return `<rect x="${-s * 0.5}" y="${-s * 0.5}" width="${s}" height="${s}" fill="${fill}" stroke="${stroke}"/><circle cx="${-s * 0.22}" cy="${-s * 0.22}" r="${s * 0.15}" fill="none" stroke="${stroke}"/><circle cx="${s * 0.22}" cy="${-s * 0.22}" r="${s * 0.15}" fill="none" stroke="${stroke}"/><circle cx="${-s * 0.22}" cy="${s * 0.22}" r="${s * 0.15}" fill="none" stroke="${stroke}"/><circle cx="${s * 0.22}" cy="${s * 0.22}" r="${s * 0.15}" fill="none" stroke="${stroke}"/>`
    case 'strobe':
      return `<rect x="${-s * 0.6}" y="${-s * 0.25}" width="${s * 1.2}" height="${s * 0.5}" fill="${fill}" stroke="${stroke}"/><path d="M${-s * 0.1} ${-s * 0.2} L${s * 0.05} 0 L${-s * 0.05} 0 L${s * 0.1} ${s * 0.2}" fill="none" stroke="${stroke}"/>`
    default:
      return `<circle r="${s * 0.4}" fill="${fill}" stroke="${stroke}"/>`
  }
}

/** Grow a plan's bounds to take in its reference drawings. */
export function referenceBounds(b: ReturnType<typeof bounds>, references: Project['underlays']) {
  for (const u of references) {
    const angle = u.rotation * Math.PI / 180
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const include = (x: number, y: number) => {
      const wx = u.offset.x + x * cos - y * sin, wy = u.offset.y + x * sin + y * cos
      b.minX = Math.min(b.minX, wx - 1); b.maxX = Math.max(b.maxX, wx + 1)
      b.minY = Math.min(b.minY, wy - 1); b.maxY = Math.max(b.maxY, wy + 1)
    }
    if (u.widthM && u.heightM) for (const x of [-u.widthM / 2, u.widthM / 2]) for (const y of [-u.heightM / 2, u.heightM / 2]) include(x, y)
    for (const layer of u.layersOn ?? Object.keys(u.segments ?? {})) {
      const values = u.segments?.[layer] ?? []
      for (let i = 0; i < values.length; i += 2) include(values[i], values[i + 1])
    }
  }
}

export function plotSvg(p: Project, a: Analysis, o: PlotOpts, userSpeakers: SpeakerType[] = []): string {
  const b = bounds(p, o.kind)
  for (const pos of [...(o.route ?? []), ...(o.marks ?? []).flatMap((mark) => mark.from ? [mark.pos, mark.from] : [mark.pos])]) {
    const x = o.kind === 'side' ? pos.y : pos.x
    const y = o.kind === 'front' || o.kind === 'side' ? pos.z : pos.y
    b.minX = Math.min(b.minX, x - 1.5); b.maxX = Math.max(b.maxX, x + 1.5)
    b.minY = Math.min(b.minY, y - 1.5); b.maxY = Math.max(b.maxY, y + 1.5)
  }
  const references = o.underlays && o.kind !== 'front' && o.kind !== 'side' ? p.underlays.filter((u) => u.visible) : []
  referenceBounds(b, references)
  const heat = o.kind === 'audio' && (o.spl ?? p.settings.audio?.showSpl) ? splGrid(p, userSpeakers, 1) : undefined
  if (heat) {
    b.minX = Math.min(b.minX, heat.x0 - 1.5)
    b.maxX = Math.max(b.maxX, heat.x1 + 1.5)
    b.minY = Math.min(b.minY, heat.y0 - 1.5)
    b.maxY = Math.max(b.maxY, heat.y1 + 1.5)
  }
  const ink = o.dark ? '#d6d9de' : '#111'
  const faint = o.dark ? '#3a3f47' : '#d8d8d8'
  const faint2 = o.dark ? '#2a2e34' : '#eeeeee'
  const paper = o.dark ? '#16191d' : '#ffffff'
  const legendW = o.legend ? 210 : 0
  const W = o.width - legendW, H = o.height
  let scale = Math.min(W / (b.maxX - b.minX), H / (b.maxY - b.minY))
  if (o.scaleDenominator) scale = (96 / 0.0254) / o.scaleDenominator
  if (o.view) {
    scale = o.view.scale
    Object.assign(b, { minX: o.view.cx - W / 2 / scale, maxX: o.view.cx + W / 2 / scale, minY: o.view.cy - H / 2 / scale, maxY: o.view.cy + H / 2 / scale })
  }
  const dir = o.view?.flip ? -1 : 1
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2
  if (o.registration) scale = o.registration.scale
  const X = (x: number) => (o.registration?.x0 ?? W / 2 - dir * cx * scale) + dir * x * scale
  const Y = (y: number) => (o.registration?.y0 ?? H / 2 + cy * scale) - y * scale // stage +Y (upstage) / +Z up is drawn up the page
  const px = (m: number) => m * scale
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}" data-plot-scale="${scale}" data-plot-x0="${X(0)}" data-plot-y0="${Y(0)}" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">`)
  if (!o.transparent) out.push(`<rect width="${o.width}" height="${o.height}" fill="${paper}"/>`)
  for (const u of references) {
    out.push(`<g transform="translate(${X(u.offset.x)} ${Y(u.offset.y)}) rotate(${-u.rotation}) scale(${scale})" opacity="${Math.max(0, Math.min(.65, u.opacity))}">`)
    // a linked DXF shows its live lines; its sheet picture is only for review
    const picture = u.revision?.show && u.revision.image ? u.revision.image : u.link?.dxf ? undefined : u.image
    if (u.widthM && u.heightM && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(picture ?? ''))
      out.push(`<image href="${picture}" x="${-u.widthM / 2}" y="${-u.heightM / 2}" width="${u.widthM}" height="${u.heightM}" />`)
    for (const layer of u.layersOn ?? Object.keys(u.segments ?? {})) {
      const values = u.segments?.[layer] ?? []
      const path: string[] = []
      for (let i = 0; i + 3 < values.length; i += 4) path.push(`M${values[i]} ${-values[i + 1]}L${values[i + 2]} ${-values[i + 3]}`)
      out.push(`<path d="${path.join('')}" fill="none" stroke="#667988" vector-effect="non-scaling-stroke" stroke-width=".85"/>`)
    }
    if (u.revision?.show) for (const [name, values, style] of [['removed', u.revision.removed, 'stroke="#c8322b" stroke-dasharray="5 3"'], ['added', u.revision.added, 'stroke="#12813f"']] as const) {
      let path = ''
      for (let i = 0; i + 3 < values.length; i += 4) path += `M${values[i]} ${-values[i + 1]}L${values[i + 2]} ${-values[i + 3]}`
      if (path) out.push(`<path data-revision="${name}" d="${path}" fill="none" ${style} vector-effect="non-scaling-stroke" stroke-width="2"/>`)
    }
    out.push('</g>')
  }
  // grid (1 m, 5 m)
  const g: string[] = []
  const gridStep = Math.max(1, Math.ceil(Math.max(b.maxX - b.minX, b.maxY - b.minY) / 250))
  for (let x = Math.ceil(b.minX / gridStep) * gridStep; x <= b.maxX; x += gridStep) g.push(`<line x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}" stroke="${x % 5 === 0 ? faint : faint2}" stroke-width="${x === 0 ? 1.2 : 0.6}"/>`)
  for (let y = Math.ceil(b.minY / gridStep) * gridStep; y <= b.maxY; y += gridStep) g.push(`<line x1="0" y1="${Y(y)}" x2="${W}" y2="${Y(y)}" stroke="${y % 5 === 0 ? faint : faint2}" stroke-width="${y === 0 ? 1.2 : 0.6}"/>`)
  if (!o.transparent) out.push(`<g>${g.join('')}</g>`)
  if (heat && Number.isFinite(heat.max) && heat.dx > 0 && heat.dy > 0) {
    const colors = new Map<number, string[]>()
    for (let row = 0; row < heat.ny; row++) {
      for (let col = 0; col < heat.nx; col++) {
        const db = Math.max(0, Math.min(24, Math.round(heat.reference - heat.data[row * heat.nx + col])))
        const cells = colors.get(db) ?? []
        const x = heat.x0 + col * heat.dx
        const y = heat.y0 + row * heat.dy
        const left = X(Math.max(heat.x0, x - heat.dx / 2))
        const top = Y(Math.min(heat.y1, y + heat.dy / 2))
        const w = X(Math.min(heat.x1, x + heat.dx / 2)) - left
        const h = Y(Math.max(heat.y0, y - heat.dy / 2)) - top
        cells.push(`M${left.toFixed(2)} ${top.toFixed(2)}h${w.toFixed(2)}v${h.toFixed(2)}h-${w.toFixed(2)}z`)
        if (!colors.has(db)) colors.set(db, cells)
      }
    }
    out.push('<g opacity="0.72" aria-label="Audience SPL heat map">' +
      [...colors].map(([db, cells]) => `<path fill="rgb(${splColor(heat.reference - db, heat.reference).join(',')})" d="${cells.join(' ')}"/>`).join('') + '</g>')
  }
  // centre line / datum labels
  if (!o.transparent && (o.kind === 'lighting' || o.kind === 'rigging' || o.kind === 'audio')) {
    out.push(`<text x="${X(0) + 3}" y="12" font-size="9" fill="${ink}">CL</text><text x="4" y="${Y(0) - 3}" font-size="9" fill="${ink}">DS edge (Y=0)</text>`)
  } else if (!o.transparent) out.push(`<text x="4" y="${Y(0) - 3}" font-size="9" fill="${ink}">Stage floor (Z=0)</text>`)

  const lyr = Object.fromEntries(p.layers.map((l) => [l.name, l.visible]))
  const vis = (s: SceneObj) => lyr[s.layer] !== false && classVisible(p, s)
  const elevPt = (q: { x: number; y: number; z: number }) => (o.kind === 'front' ? [X(q.x), Y(q.z)] : o.kind === 'side' ? [X(q.y), Y(q.z)] : [X(q.x), Y(q.y)])

  const zones = p.fieldWork?.zones ?? []
  if (o.kind !== 'front' && o.kind !== 'side') for (const zone of zones) {
    const [x, y] = elevPt(zone.pos)
    out.push(`<rect x="${x - px(zone.size.x) / 2}" y="${y - px(zone.size.y) / 2}" width="${px(zone.size.x)}" height="${px(zone.size.y)}" fill="none" stroke="#be6a18" stroke-dasharray="5 3"/><text x="${x}" y="${y}" fill="#a44e13" font-size="10">${esc(zone.name)}</text>`)
  }
  if (o.kind === 'side') for (const zone of zones.filter((z) => z.kind === 'audience')) {
    const [x, y] = elevPt(zone.pos)
    const [tx, ty] = elevPt(p.fieldWork?.datum ?? { x: 0, y: 0, z: 0 })
    out.push(`<path d="M${x} ${y}L${tx} ${ty}" stroke="#ae6735" stroke-dasharray="6 4"/><text x="${x}" y="${y - 4}" fill="#a44e13" font-size="10">${esc(zone.name)} sightline</text>`)
  }
  // boxes (stage, set)
  for (const s of p.objects) {
    if (s.kind !== 'box' || !vis(s)) continue
    // elevations show a turned box at the width it presents to the viewer
    const turned = (o.kind === 'front' || o.kind === 'side') && (s.rot.x || s.rot.y || s.rot.z) ? previewSolid({ ...s, furnitureParts: undefined })[0] : undefined
    const span = (k: 'x' | 'y' | 'z') => { const v = turned!.map((q) => q[k]); return Math.max(...v) - Math.min(...v) }
    const [w, h] = turned ? [span(o.kind === 'front' ? 'x' : 'y'), span('z')] : o.kind === 'front' ? [s.size.x, s.size.z] : o.kind === 'side' ? [s.size.y, s.size.z] : [s.size.x, s.size.y]
    const [x, y] = elevPt(s.pos)
    const rect = (rx: number, ry: number, rw: number, rh: number, transform = '') =>
      `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${o.dark ? '#262a30' : '#f2f2f2'}" stroke="${ink}" stroke-width="0.8" transform="${transform}"/>`
    const plan = o.kind === 'lighting' || o.kind === 'rigging' || o.kind === 'audio'
    const bend = s.led?.bendDeg ? ledBend(s) : 0
    const furniture = s.venueMarker?.kind
    const drawn = placedShapes(p, s, o.kind === 'front' || o.kind === 'side' ? o.kind : 'plan')
    if (drawn) {
      const at = (q: [number, number]) => { const [u, v] = drawn.map(q); return [X(u), Y(v)] }
      out.push(`<g data-symbol="${esc(s.symbol!.id)}" fill="none" stroke="${ink}" stroke-width="0.8">` + drawn.shapes.map((h) => {
        if (h.kind === 'line') return `<${h.closed ? 'polygon' : 'polyline'} points="${h.points.map((q) => at(q).map((v) => v.toFixed(2)).join(',')).join(' ')}"${h.fill && h.closed ? ` fill="${o.dark ? '#262a30' : '#e6e6e6'}"` : ''}/>`
        const [cx, cy] = at([h.x, h.y]).map((v) => v.toFixed(2))
        return h.kind === 'circle' ? `<circle cx="${cx}" cy="${cy}" r="${px(h.r * drawn.scale).toFixed(2)}"/>` : `<text x="${cx}" y="${cy}" font-size="${px(h.h * drawn.scale).toFixed(2)}" text-anchor="middle" fill="${ink}" stroke="none">${esc(h.text)}</text>`
      }).join('') + '</g>')
    } else if (plan && s.shape === 'outline' && s.outline && s.outline.length > 2) {
      const pts = s.outline.map((q) => `${x + px(q.x * s.size.x)},${y - px(q.y * s.size.y)}`).join(' ')
      out.push(`<polygon points="${pts}" fill="${o.dark ? '#262a30' : '#f2f2f2'}" stroke="${ink}" stroke-width="0.8" transform="rotate(${-s.rot.z} ${x} ${y})"/>`)
    } else if (plan && furniture === 'table') {
      out.push(`<ellipse cx="${x}" cy="${y}" rx="${px(w) / 2}" ry="${px(h) / 2}" fill="none" stroke="${ink}"/>`)
    } else if (plan && furniture === 'chair') {
      const halfW = px(w) / 2, halfH = px(h) / 2
      out.push(`<g transform="translate(${x} ${y}) rotate(${-s.rot.z})"><rect x="${-halfW}" y="${-halfH}" width="${halfW * 2}" height="${halfH * 2}" rx="1" fill="none" stroke="${ink}"/><path d="M${-halfW} ${-halfH * .6}H${halfW}" stroke="${ink}"/></g>`)
    } else if (plan && bend) {
      const { cols } = ledGrid(s)
      const segments = Math.max(8, cols * 4)
      const edge = (depth: number) => Array.from({ length: segments + 1 }, (_, i) => {
        const [along, offset] = ledArcPoint(w * (i / segments - .5), depth, w, bend * cols)
        return `${x + px(along)},${y - px(offset)}`
      })
      const points = [...edge(-s.size.y / 2), ...edge(s.size.y / 2).reverse()]
      out.push(`<polygon points="${points.join(' ')}" fill="${o.dark ? '#262a30' : '#f2f2f2'}" stroke="${ink}" transform="rotate(${-s.rot.z} ${x} ${y})"/>`)
    } else if (o.kind === 'front' && s.led?.hidden?.length) {
      const { cols, rows } = ledGrid(s)
      const hidden = new Set(s.led.hidden)
      const cellW = px(w) / cols, cellH = px(h) / rows
      for (let i = 0; i < cols * rows; i++) {
        if (!hidden.has(i)) out.push(rect(x - px(w) / 2 + (i % cols) * cellW, y - px(h) / 2 + Math.floor(i / cols) * cellH, cellW, cellH))
      }
    } else {
      out.push(rect(x - px(w) / 2, y - px(h) / 2, px(w), px(h), plan ? `rotate(${-s.rot.z} ${x} ${y})` : ''))
    }
    if (o.labels && furniture !== 'chair') {
      // name in the box's lower-left corner so it doesn't sit under trusses and fixtures crossing the middle
      if (plan && !bend && !s.rot.z && px(w) > 60 && px(h) > 24) out.push(`<text x="${x - px(w) / 2 + 5}" y="${y + px(h) / 2 - 5}" font-size="9" fill="${ink}" opacity="0.75">${esc(s.name)}</text>`)
      else out.push(`<text x="${x}" y="${y + 3}" font-size="9" text-anchor="middle" fill="${ink}">${esc(s.name)}</text>`)
    }
  }
  // trusses (their labels are drawn last, over speakers and set pieces)
  const trussLabels: string[] = []
  const own = (obj: SceneObj) => o.labels ? o.objectLabels?.(obj) : undefined
  /** legend labels stacked outwards from a symbol of the given half size */
  const placeLabels = (x: number, y: number, hw: number, hh: number, labels: import('../engine/worksheets').PlacedLabel[]) => {
    const rows = { above: 0, below: 0, left: 0, right: 0 }, side = (place: string) => labels.filter((l) => l.place === place).length
    for (const l of labels) {
      const i = rows[l.place]++, across = l.place === 'left' || l.place === 'right'
      const w = l.text.length * 4.6 + 7, step = 14
      const cy = across ? y + (i - (side(l.place) - 1) / 2) * 10 : l.place === 'above' ? y - hh - 8 - i * step : y + hh + 8 + i * step
      const cx = l.place === 'left' ? x - hw - 3 - w / 2 : l.place === 'right' ? x + hw + 3 + w / 2 : x
      if (l.shape !== 'none') trussLabels.push(`<rect x="${cx - Math.max(w, 13) / 2}" y="${cy - 6.5}" width="${Math.max(w, 13)}" height="13" rx="${l.shape === 'circle' ? 6.5 : 0}" fill="${paper}" stroke="${ink}" stroke-width="0.8"/>`)
      trussLabels.push(`<text x="${cx}" y="${cy + 3}" font-size="8" text-anchor="middle" fill="${ink}" stroke="${paper}" stroke-width="${l.shape === 'none' ? 2.5 : 0}" paint-order="stroke"${l.shape === 'none' ? '' : ' font-weight="600"'}>${esc(l.text)}</text>`)
    }
  }
  for (const t of p.objects) {
    if (t.kind !== 'truss' || !vis(t)) continue
    const tt = findTruss(t.typeId)
    if (t.triCorner) {
      const rotation = new Euler(...[t.rot.x, t.rot.y, t.rot.z].map((angle) => angle * Math.PI / 180) as [number, number, number])
      const lines = triangularCornerLines(t).map((line) => line.map(({ x, y, z }) => {
        const point = new Vector3(x, y, z).applyEuler(rotation)
        return elevPt({ x: point.x + t.pos.x, y: point.y + t.pos.y, z: point.z + t.pos.z }).join(',')
      }).join(' '))
      out.push(`<g><title>${esc(t.name)}</title>${lines.map((points) => `<polyline points="${points}" fill="none" stroke="${ink}"/>`).join('')}</g>`)
      continue
    }
    if (t.piece === 'ring') {
      const [x, y] = elevPt(t.pos)
      const radius = px((t.ringDiameter ?? 4) / 2)
      const depth = px(tt.depth)
      if (o.kind === 'front' || o.kind === 'side') out.push(`<rect x="${x - radius - depth / 2}" y="${y - depth / 2}" width="${radius * 2 + depth}" height="${depth}" fill="none" stroke="${ink}"/>`)
      else for (const r of [radius - depth / 2, radius + depth / 2]) {
        out.push(`<circle cx="${x}" cy="${y}" r="${Math.max(0, r)}" fill="none" stroke="${ink}"/>`)
      }
      const custom = own(t)
      if (custom) placeLabels(x, y, radius, depth / 2, custom)
      else if (o.labels) trussLabels.push(`<text x="${x}" y="${y - depth / 2 - 5}" text-anchor="middle" font-size="10" fill="${ink}">${esc(t.name)} · Ø ${mmS(t.ringDiameter ?? 4)} mm</text>`)
      continue
    }
    const [e0, e1] = trussEnds(t)
    const custom = own(t)
    if (custom) { const [x0, y0] = elevPt(e0), [x1, y1] = elevPt(e1); placeLabels((x0 + x1) / 2, (y0 + y1) / 2, Math.max(Math.abs(x1 - x0), px(tt.depth)) / 2, Math.max(Math.abs(y1 - y0), px(tt.depth)) / 2, custom) }
    const r = a.trusses[t.id]
    const col = o.kind === 'rigging' && r ? (r.beam.ok ? (r.util > 1 ? '#c62828' : r.util > 0.85 ? '#d48a00' : ink) : '#c62828') : ink
    if (o.kind === 'front' || o.kind === 'side') {
      const [x0, y0] = elevPt(e0), [x1, y1] = elevPt(e1)
      const d = px(tt.depth)
      let [ax, bx, ay, by] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)]
      const thinX = bx - ax < 1, thinY = by - ay < 1
      if (!thinX && !thinY) {
        // a raked truss: its own depth along its own slope
        const angle = Math.atan2(y1 - y0, x1 - x0)
        out.push(`<rect y="${-d / 2}" width="${Math.hypot(x1 - x0, y1 - y0)}" height="${d}" fill="none" stroke="${col}" transform="translate(${x0} ${y0}) rotate(${angle * 180 / Math.PI})"/>`)
        continue
      }
      if (thinX) [ax, bx] = [ax - d / 2, bx + d / 2]
      if (thinY) [ay, by] = [ay - d / 2, by + d / 2]
      out.push(`<rect x="${ax}" y="${ay}" width="${bx - ax}" height="${by - ay}" fill="none" stroke="${col}"/>`)
      if ((thinX && thinY) || t.piece === 'cube') out.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${col}" stroke-width="0.6"/><line x1="${bx}" y1="${ay}" x2="${ax}" y2="${by}" stroke="${col}" stroke-width="0.6"/>`)
      continue
    }
    if (Math.hypot(e1.x - e0.x, e1.y - e0.y) < 0.01 || t.piece === 'cube') {
      // upright or corner cube seen from above: a square with a cross
      const cx = X((e0.x + e1.x) / 2), cy = Y((e0.y + e1.y) / 2), d = px(tt.depth)
      out.push(`<g transform="translate(${cx} ${cy}) rotate(${-t.rot.z})"><rect x="${-d / 2}" y="${-d / 2}" width="${d}" height="${d}" fill="${o.dark ? '#262a30' : '#fff'}" stroke="${col}" stroke-width="1.2"/><line x1="${-d / 2}" y1="${-d / 2}" x2="${d / 2}" y2="${d / 2}" stroke="${col}" stroke-width="0.6"/><line x1="${d / 2}" y1="${-d / 2}" x2="${-d / 2}" y2="${d / 2}" stroke="${col}" stroke-width="0.6"/></g>`)
      continue
    }
    const ang = (Math.atan2(e1.y - e0.y, e1.x - e0.x) * 180) / Math.PI
    const x0 = X(e0.x), y0 = Y(e0.y), Lp = px(t.length), d = px(tt.depth)
    const ticks: string[] = []
    const bays = Math.max(1, Math.round(t.length / 0.5))
    for (let i = 0; i < bays; i++) {
      const xa = (Lp * i) / bays, xb = (Lp * (i + 1)) / bays
      ticks.push(`<line x1="${xa}" y1="${i % 2 ? -d / 2 : d / 2}" x2="${xb}" y2="${i % 2 ? d / 2 : -d / 2}" stroke="${col}" stroke-width="0.5"/>`)
    }
    out.push(`<g transform="translate(${x0} ${y0}) rotate(${-ang})"><rect x="0" y="${-d / 2}" width="${Lp}" height="${d}" fill="none" stroke="${col}" stroke-width="${o.kind === 'rigging' ? 1.6 : 1}"/>${ticks.join('')}</g>`)
    if (o.labels && !custom) {
      // label at the truss's left-hand end, clear of the hoists and fixture numbers along its middle
      const flip = Math.abs(ang) > 90
      const ex = flip ? e1 : e0, rot = flip ? ang + 180 : ang
      const lx = X(ex.x), ly = Y(ex.y)
      const txt = o.kind === 'rigging'
        ? `${esc(t.name)} · ${tt.model} · ${mmS(t.length)} mm · trim ${mmS(t.pos.z)} mm${r?.beam.ok ? ` · ${ratingText(r)}` : ' · UNSTABLE'}`
        : `${esc(t.name)}  +${(t.pos.z).toFixed(2)} m`
      const estW = txt.length * 5.6
      if (o.kind !== 'rigging' && Math.abs(rot) < 30 && lx - estW - 8 > 4) {
        // short lighting labels sit just outside the left end
        trussLabels.push(`<text x="${lx - 8}" y="${ly + 3.5}" font-size="10" font-weight="600" text-anchor="end" fill="${col}" stroke="${paper}" stroke-width="3" paint-order="stroke" transform="rotate(${-rot} ${lx} ${ly})">${txt}</text>`)
      } else {
        // otherwise below the truss, starting from its left end
        trussLabels.push(`<text stroke="${paper}" stroke-width="3" paint-order="stroke" x="${lx + 4}" y="${ly + d / 2 + 11}" font-size="${o.kind === 'rigging' ? 9 : 10}" font-weight="600" fill="${col}" transform="rotate(${-rot} ${lx} ${ly})">${txt}</text>`)
      }
    }
  }
  // speaker arrays
  for (const s of p.objects) {
    if (s.kind !== 'speaker' || !vis(s)) continue
    const g2 = arrayGeometry(s, userSpeakers)
    const t = findSpeaker(s.typeId, userSpeakers)
    if (o.kind === 'front' || o.kind === 'side') {
      const pts = g2.els.map((e) => {
        const loc = rotZ({ x: 0, y: e.top.y, z: 0 }, s.rot.z)
        return { x: s.pos.x + loc.x, y: s.pos.y + loc.y, z: s.pos.z + (s.stack ? -e.top.z : e.top.z) }
      })
      const top = pts[0], bottomZ = s.pos.z + (s.stack ? -g2.bottomZ : g2.bottomZ)
      const w = o.kind === 'front' ? t.dims.w : t.dims.d
      const [x, y0] = elevPt(top)
      const y1 = Y(bottomZ)
      out.push(`<rect x="${x - px(w) / 2}" y="${Math.min(y0, y1)}" width="${px(w)}" height="${Math.abs(y1 - y0)}" fill="${o.dark ? '#22262b' : '#e6e6e6'}" stroke="${ink}"/>`)
      if (o.labels) out.push(`<text x="${x}" y="${Math.max(y0, y1) + 11}" font-size="9" text-anchor="middle" fill="${ink}">${esc(s.name)} · trim ${mmS(bottomZ)} mm</text>`)
      continue
    }
    const x = X(s.pos.x), y = Y(s.pos.y)
    out.push(`<g transform="translate(${x} ${y}) rotate(${-s.rot.z})"><rect x="${-px(t.dims.w) / 2}" y="${-px(t.dims.d) / 2}" width="${px(t.dims.w)}" height="${px(t.dims.d)}" fill="${o.dark ? '#22262b' : '#e6e6e6'}" stroke="${ink}"/><line x1="${-px(t.dims.w) / 2}" y1="${px(t.dims.d) / 2}" x2="${px(t.dims.w) / 2}" y2="${px(t.dims.d) / 2}" stroke="${ink}" stroke-width="2"/></g>`)
    if (o.labels) out.push(`<text x="${x}" y="${y + px(t.dims.d) / 2 + 12}" font-size="9" text-anchor="middle" fill="${ink}">${esc(s.name)} · ${s.count}× ${esc(t.model)} · ${g2.totalKg.toFixed(0)} kg</text>`)
  }
  // fixtures
  if (o.kind !== 'audio') {
    const bubbles: [number, number][] = []
    const clear = (bx: number, by: number) => bubbles.every(([qx, qy]) => Math.hypot(qx - bx, qy - by) >= 15)
    for (const f of p.objects) {
      if (f.kind !== 'fixture' || !vis(f)) continue
      const ft = p.fixtureTypes[f.typeId]
      const [x, y] = elevPt(f.pos)
      const size = Math.max(12, Math.min(26, px(Math.max(ft?.dims.w ?? 0.35, 0.3))))
      const sym = fixtureSymbol(ft?.cls ?? 'other', size, o.kind === 'rigging' ? (o.dark ? '#2a2e34' : '#f4f4f4') : f.beamColor === '#ffffff' ? paper : f.beamColor, ink)
      out.push(`<g transform="translate(${x} ${y})">${sym}</g>`)
      const custom = own(f)
      if (custom) placeLabels(x, y, size * .55, size * .55, custom)
      else if (o.labels && (o.kind === 'lighting' || o.kind === 'front')) {
        // number bubble above the symbol; if another bubble is already there, step it out sideways/upwards with a leader
        const by0 = y - size * 0.75 - 7
        const tries: [number, number][] = [[0, 0], [0, -15], [-15, -6], [15, -6], [-15, -20], [15, -20], [0, -30], [-28, -12], [28, -12]]
        const [dx, dy] = tries.find(([tx, ty]) => clear(x + tx, by0 + ty)) ?? [0, 0]
        const bx = x + dx, by = by0 + dy
        bubbles.push([bx, by])
        if (dx || dy) out.push(`<line x1="${x}" y1="${y - size * 0.4}" x2="${bx}" y2="${by + 7}" stroke="${ink}" stroke-width="0.5"/>`)
        out.push(`<circle cx="${bx}" cy="${by}" r="7" fill="${paper}" stroke="${ink}" stroke-width="0.8"/><text x="${bx}" y="${by + 3}" font-size="8" text-anchor="middle" fill="${ink}" font-weight="600">${f.fid}</text>`)
        if (f.address) out.push(`<text x="${x}" y="${y + size * 0.55 + 9}" font-size="7.5" text-anchor="middle" fill="${ink}">${f.universe}.${String(f.address).padStart(3, '0')}</text>`)
        if (f.color) out.push(`<text x="${x + size * 0.55 + 2}" y="${y + 3}" font-size="7.5" fill="${ink}">${esc(f.color)}</text>`)
      }
    }
  }
  // hoists
  for (const h of p.objects) {
    if (h.kind !== 'hoist' || !vis(h)) continue
    const [x, y] = elevPt(h.pos)
    const r = a.hoists[h.id]
    const over = r && r.util > 1
    const custom = own(h)
    if (custom) placeLabels(x, y, 7, 7, custom)
    const col = over ? '#c62828' : ink
    if (o.kind === 'front' || o.kind === 'side') {
      const [, yt] = elevPt({ ...h.pos, z: h.hookHeight ?? h.pos.z + 1 })
      out.push(`<line x1="${x}" y1="${y}" x2="${x}" y2="${yt}" stroke="${col}" stroke-dasharray="3 2"/><rect x="${x - 5}" y="${yt}" width="10" height="12" fill="${paper}" stroke="${col}"/>`)
      continue
    }
    if (h.suspension === 'ground') out.push(`<rect x="${x - 7}" y="${y - 7}" width="14" height="14" fill="none" stroke="${col}" stroke-width="1.4"/><line x1="${x - 7}" y1="${y - 7}" x2="${x + 7}" y2="${y + 7}" stroke="${col}"/><line x1="${x + 7}" y1="${y - 7}" x2="${x - 7}" y2="${y + 7}" stroke="${col}"/>`)
    else out.push(`<circle cx="${x}" cy="${y}" r="7" fill="${paper}" stroke="${col}" stroke-width="1.4"/><line x1="${x - 5}" y1="${y - 5}" x2="${x + 5}" y2="${y + 5}" stroke="${col}"/><line x1="${x + 5}" y1="${y - 5}" x2="${x - 5}" y2="${y + 5}" stroke="${col}"/>`)
    if (h.suspension === 'bridle2') {
      for (const l of h.legs) out.push(`<line x1="${x}" y1="${y}" x2="${X(l.anchor.x)}" y2="${Y(l.anchor.y)}" stroke="#b07a10" stroke-width="0.9" stroke-dasharray="5 3"/><circle cx="${X(l.anchor.x)}" cy="${Y(l.anchor.y)}" r="3" fill="#b07a10"/>`)
    }
    if (o.labels && !custom && (o.kind === 'rigging' || o.kind === 'lighting' || o.kind === 'audio')) {
      out.push(`<text x="${x + 10}" y="${y - 6}" font-size="9" font-weight="600" fill="${col}">${esc(h.name)}</text>`)
      if (o.kind === 'rigging') {
        out.push(`<text x="${x + 10}" y="${y + 4}" font-size="8" fill="${col}">${r ? `${r.loadKg.toFixed(0)} kg / ${r.capacityKg} kg` : ''}</text>`)
        out.push(`<text x="${x + 10}" y="${y + 13}" font-size="7.5" fill="${ink}">X ${mmS(h.pos.x)}  Y ${mmS(h.pos.y)}</text>`)
      }
    }
  }
  // focus points
  for (const f of p.objects) {
    if (f.kind !== 'focus' || !vis(f) || o.kind === 'rigging') continue
    const [x, y] = elevPt(f.pos)
    out.push(`<path d="M${x - 5} ${y} L${x + 5} ${y} M${x} ${y - 5} L${x} ${y + 5}" stroke="#c62828"/><text x="${x + 6}" y="${y - 4}" font-size="8" fill="#c62828">${esc(f.name)}</text>`)
  }
  if (o.kind === 'rigging' || o.kind === 'front' || o.kind === 'side') {
    for (const joint of p.trussCouplers ?? []) {
      const check = inspectCoupler(p, joint)
      if (!check.a || !check.first || !vis(check.first) || (check.second && !vis(check.second))) continue
      const [x, y] = elevPt(check.b ? check.a.clone().lerp(check.b, .5) : check.a)
      const diamond = joint.kind === 'swivel'
      out.push(`<g><title>${esc(check.model.name)}</title><rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${paper}" stroke="${ink}" transform="rotate(${diamond ? 45 : 0} ${x} ${y})"/><circle cx="${x}" cy="${y}" r="1.2" fill="${ink}"/></g>`)
    }
  }
  out.push(...trussLabels)
  // scale bar
  const sb = [5, 2, 1, .5].find((m) => px(m) < W * .6) ?? .2
  if (!o.transparent) out.push(`<g transform="translate(14 ${H - 16})"><rect width="${px(sb)}" height="4" fill="${ink}"/><rect x="${px(sb / 5)}" width="${px(sb / 5)}" height="4" fill="${paper}"/><rect x="${px(sb * .6)}" width="${px(sb / 5)}" height="4" fill="${paper}"/><text y="-3" font-size="8" fill="${ink}">0</text><text x="${px(sb)}" y="-3" font-size="8" text-anchor="end" fill="${ink}">${sb} m</text></g>`)
  // legend
  if (o.legend) {
    const lx = W + 10
    out.push(`<line x1="${W}" y1="0" x2="${W}" y2="${H}" stroke="${faint}"/>`)
    out.push(`<text x="${lx}" y="20" font-size="11" font-weight="700" fill="${ink}">${o.kind === 'rigging' ? 'RIGGING KEY' : o.kind === 'audio' ? 'AUDIO KEY' : 'INSTRUMENT KEY'}</text>`)
    let ly = 40
    if (heat) {
      out.push(`<text x="${lx}" y="43" font-size="11" fill="${ink}">${esc(heat.band)} · direct SPL</text>`)
      if (Number.isFinite(heat.max)) {
        out.push(`<text x="${lx}" y="59" font-size="9" fill="${ink}">${heat.min.toFixed(1)} – ${heat.max.toFixed(1)} dB at ${heat.z.toFixed(2)} m</text>`)
        for (const [i, step] of [0, 6, 12, 18, 24].entries()) {
          const y = 71 + 16 * i, level = heat.reference - step
          out.push(`<rect x="${lx}" y="${y}" width="17" height="11" fill="rgb(${splColor(level, heat.reference).join(',')})"/><text x="${lx + 22}" y="${y + 10}" font-size="9" fill="${ink}">${level.toFixed(0)} dB</text>`)
        }
        out.push(`<text x="${lx}" y="166" font-size="8.5" fill="${ink}">Cabinets with band data: ${heat.supplied}</text><text x="${lx}" y="180" font-size="8.5" fill="${ink}">Estimated: ${heat.estimated} · no room reflections</text>`)
      } else out.push(`<text x="${lx}" y="59" font-size="9" fill="${ink}">No qualifying speaker data</text>`)
    }
    if (o.kind === 'lighting' || o.kind === 'front' || o.kind === 'side') {
      const counts = new Map<string, number>()
      p.objects.forEach((f) => f.kind === 'fixture' && counts.set(f.typeId, (counts.get(f.typeId) ?? 0) + 1))
      for (const [id, n] of counts) {
        const ft = p.fixtureTypes[id]
        out.push(`<g transform="translate(${lx + 12} ${ly})">${fixtureSymbol(ft?.cls ?? 'other', 16, paper, ink)}</g><text x="${lx + 28}" y="${ly - 2}" font-size="8.5" fill="${ink}">${n}× ${esc(ft?.manufacturer)} ${esc(ft?.shortName || ft?.name)}</text><text x="${lx + 28}" y="${ly + 8}" font-size="7.5" fill="${ink}">${ft ? `${ft.weightKg} kg` : ''}</text>`)
        ly += 26
      }
    } else if (o.kind === 'rigging') {
      out.push(`<circle cx="${lx + 10}" cy="${ly}" r="6" fill="${paper}" stroke="${ink}"/><text x="${lx + 24}" y="${ly + 3}" font-size="8.5" fill="${ink}">Chain hoist (load / capacity)</text>`)
      ly += 20
      out.push(`<rect x="${lx + 4}" y="${ly - 6}" width="12" height="12" fill="none" stroke="${ink}"/><text x="${lx + 24}" y="${ly + 3}" font-size="8.5" fill="${ink}">Ground support tower</text>`)
      ly += 20
      out.push(`<line x1="${lx + 2}" y1="${ly}" x2="${lx + 18}" y2="${ly}" stroke="#b07a10" stroke-dasharray="5 3"/><text x="${lx + 24}" y="${ly + 3}" font-size="8.5" fill="${ink}">Bridle leg to rig point</text>`)
      ly += 24
      out.push(`<text x="${lx}" y="${ly}" font-size="8.5" fill="${ink}">Total flown: ${a.totals.flownKg.toFixed(0)} kg</text>`)
      ly += 14
      out.push(`<text x="${lx}" y="${ly}" font-size="8.5" fill="${ink}">Hoists: ${a.totals.hoists}</text>`)
      ly += 14
      const errs = a.warnings.filter((w) => w.level === 'error').length
      out.push(`<text x="${lx}" y="${ly}" font-size="8.5" fill="${errs ? '#c62828' : ink}">${errs ? `${errs} structural errors` : 'No structural errors'}</text>`)
    }
  }
  if (o.kind === 'camera') for (const shot of p.preview?.shots ?? []) {
    const [x, y] = elevPt(shot.eye)
    const [tx, ty] = elevPt(shot.target)
    const dx = tx - x, dy = ty - y
    if (!(shot.sensorMm > 0 && shot.focalMm > 0)) continue
    const width = shot.sensorMm / (2 * shot.focalMm)
    out.push(`<path d="M${x} ${y}L${tx - dy * width} ${ty + dx * width}L${tx + dy * width} ${ty - dx * width}Z" fill="#458dc62a" stroke="#366a91"/><circle cx="${x}" cy="${y}" r="4" fill="#366a91"/><text x="${x + 7}" y="${y - 7}" fill="${ink}" font-size="11">${esc(shot.name)}</text>`)
  }
  if (o.kind === 'audio') for (const reading of p.preview?.readings ?? []) {
    const [x, y] = elevPt(reading.pos)
    const label = [reading.name, reading.spl == null ? '' : reading.spl + ' dB', reading.delayMs == null ? '' : reading.delayMs + ' ms'].filter(Boolean).join(' · ')
    out.push(`<circle cx="${x}" cy="${y}" r="5" fill="#43b5cc" stroke="#143344"/><text x="${x + 7}" y="${y - 7}" fill="${ink}" font-size="10">${esc(label)}</text>`)
  }
  if (o.route && o.route.length > 1) {
    const points = o.route.map((point) => elevPt(point).join(',')).join(' ')
    out.push(`<polyline points="${points}" fill="none" stroke="white" stroke-width="7"/><polyline points="${points}" fill="none" stroke="#14754c" stroke-width="4" stroke-dasharray="8 4"/>`)
  }
  for (const [index, mark] of (o.marks ?? []).entries()) {
    const [x, y] = elevPt(mark.pos)
    const color = mark.state === 'added' ? '#14754c' : mark.state === 'changed' ? '#966214' : '#b32138'
    if (mark.from) {
      const [fromX, fromY] = elevPt(mark.from)
      if (Math.hypot(x - fromX, y - fromY) > 2) out.push(`<path d="M${fromX} ${fromY}L${x} ${y}" stroke="${color}" stroke-width="2" stroke-dasharray="4 3"/><circle cx="${fromX}" cy="${fromY}" r="4" fill="white" stroke="${color}"/>`)
    }
    out.push(`<circle data-mark-id="${esc(mark.id)}" cx="${x}" cy="${y}" r="12" fill="transparent" stroke="${color}" stroke-width="2"/><text x="${x + 13}" y="${y - 8}" font-size="12" fill="${color}">${index + 1}</text>`)
  }
  out.push('</svg>')
  return out.join('')
}

export function fixturesOf(p: Project) {
  return p.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
}
export function trussesOf(p: Project) {
  return p.objects.filter((o): o is TrussObj => o.kind === 'truss')
}
