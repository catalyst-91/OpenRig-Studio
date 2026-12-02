// Labelled areas on a venue plan: the label tells what it is, the box drawn around it gives the size.
import type { PdfPlanShape, VenueDrawingMark, VenueMarkKind } from './venueDrawing'
import type { SheetText } from './sheetScale'

export const AREA_LABELS: [VenueMarkKind, RegExp][] = [
  ['control', /^(?:[A4]V|A\/V|FOH|audio|sound|lighting|LX|video|tech(?:nical)?|production)?\s*(?:contro[l1i]|desk|mix(?:ing)?\s*position|operations?|ops)\b|^FOH$|^control\s*(?:position|booth)$/i],
  ['bar', /^(?:main\s+|cocktail\s+|drinks?\s+|portable\s+|mobile\s+|service\s+)?bar(?:\s+(?:\d+|[A-D]))?$|^(?:drinks|beverage)\s+station$/i],
  ['buffet', /^buffet(?:\s+(?:tables?|station|line|\d+))?$|^(?:food|catering|dessert|coffee|canap[eé]s?|carvery)\s+(?:station|table|stand|cart)s?$/i],
  ['dance-floor', /^dance\s*floor(?:\s+[\d.]+\s*m?\s*[x×]\s*[\d.]+\s*m?)?$/i],
  ['photo-booth', /^photo\s*booth$|^selfie\s+(?:booth|station|wall)$|^photo\s+wall$/i],
  ['screen', /^(?:(?:projection|video|LED|IMAG|rear\s+projection|front\s+projection)\s+)?screen(?:\s+(?:\d+|[LR]|left|right))?$|^LED\s+wall(?:\s+\d+)?$/i]
]
/** Default footprint (m) when no box is drawn around the label. */
const AREA_DEFAULT: Partial<Record<VenueMarkKind, [number, number]>> = {
  control: [3.7, 1.5], bar: [3, 0.8], buffet: [4.9, 0.8], 'dance-floor': [6, 6], 'photo-booth': [2.4, 2.4], screen: [3.66, 0.3]
}
/**
 * Labelled areas (AV control, bars, buffets, dance floors, photo booths, screens): the label's
 * operator position or feature, sized from the box drawn around the label when there is one.
 * `mPerPt` gives defaults in drawing units when no box is found.
 */
export function areaMarks(texts: SheetText[], shapes: PdfPlanShape[], mPerPt: number, uid: () => string): VenueDrawingMark[] {
  const out: VenueDrawingMark[] = []
  for (const t of texts) {
    const label = t.text.trim().replace(/\s+/g, ' ')
    if (label.length > 40) continue
    const kind = AREA_LABELS.find(([, re]) => re.test(label))?.[0]
    if (!kind) continue
    if (out.some((m) => m.kind === kind && Math.hypot(m.x - t.cx, m.y - t.cy) < 12)) continue
    const angle = t.angle ?? (t.dir === 'v' ? 90 : 0)
    // the smallest box (filled or outlined) around the label, no bigger than a room feature
    const box = shapes.filter((s) => (s.fill || s.stroke) && !s.dashed && s.x <= t.cx && s.x + s.w >= t.cx && s.y <= t.cy && s.y + s.h >= t.cy &&
      Math.max(s.w, s.h) >= Math.min(t.w, 6) && Math.min(s.w, s.h) >= t.h * 0.9 && s.w * mPerPt < 30 && s.h * mPerPt < 30 && s.complexity <= 20)
      .sort((p, q) => p.w * p.h - q.w * q.h)[0]
    const [dw, dd] = AREA_DEFAULT[kind] ?? [2, 1]
    let w = dw / mPerPt, d = dd / mPerPt, cx = t.cx, cy = t.cy
    if (box) {
      const th = (Math.abs(angle) % 90) * Math.PI / 180, co = Math.cos(th), si = Math.sin(th), c2 = co * co - si * si
      const W = box.w, H = box.h
      if (Math.abs(c2) > 0.3) { const bw = (W * co - H * si) / c2, bh = (H * co - W * si) / c2; if (bw > 0 && bh > 0) { w = bw; d = bh } }
      else { w = W; d = H }
      if (angle && Math.abs(angle) > 45 && Math.abs(angle) < 135) [w, d] = [d, w]
      cx = box.x + box.w / 2; cy = box.y + box.h / 2
    }
    const sized = kind === 'dance-floor' || kind === 'photo-booth'
    out.push({ id: uid(), kind, label: label.replace(/^4V/i, 'AV').replace(/contro[i1]$/i, 'Control'), source: t.source === 'pdf' ? 'label' : 'symbol', x: cx, y: cy,
      width: sized ? w : Math.max(w, d), height: sized ? d : Math.min(w, d), angle: -angle, boxed: !!box })
  }
  return out
}
