// Procedural gobos, beam masks (gobo × iris × shutters × focus) and colour mixing.
import type { FixtureObj } from '../lib/types'

export interface Gobo { id: string; name: string; draw: (c: CanvasRenderingContext2D, r: number) => void }

const circle = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill() }

export const GOBOS: Gobo[] = [
  { id: 'dots', name: 'Dots', draw: (c, r) => { for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; circle(c, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.17) } circle(c, 0, 0, r * 0.17) } },
  { id: 'ring', name: 'Ring', draw: (c, r) => { c.lineWidth = r * 0.16; c.beginPath(); c.arc(0, 0, r * 0.62, 0, Math.PI * 2); c.stroke() } },
  { id: 'star', name: 'Star', draw: (c, r) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.38 : r * 0.92; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) } c.closePath(); c.fill() } },
  { id: 'bars', name: 'Bars', draw: (c, r) => { for (let i = -3; i <= 3; i++) c.fillRect(i * r * 0.28 - r * 0.07, -r, r * 0.14, r * 2) } },
  { id: 'cross', name: 'Cross', draw: (c, r) => { c.fillRect(-r * 0.12, -r, r * 0.24, r * 2); c.fillRect(-r, -r * 0.12, r * 2, r * 0.24) } },
  { id: 'triangle', name: 'Triangles', draw: (c, r) => { for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; c.save(); c.rotate(a); c.beginPath(); c.moveTo(0, -r * 0.2); c.lineTo(r * 0.3, -r * 0.85); c.lineTo(-r * 0.3, -r * 0.85); c.closePath(); c.fill(); c.restore() } } },
  { id: 'flower', name: 'Flower', draw: (c, r) => { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; c.beginPath(); c.ellipse(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.38, r * 0.14, a, 0, Math.PI * 2); c.fill() } circle(c, 0, 0, r * 0.15) } },
  { id: 'breakup', name: 'Leaf breakup', draw: (c, r) => { let s = 7; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280); for (let i = 0; i < 26; i++) { c.beginPath(); c.ellipse((rnd() - 0.5) * r * 1.7, (rnd() - 0.5) * r * 1.7, r * (0.08 + rnd() * 0.16), r * (0.04 + rnd() * 0.09), rnd() * Math.PI, 0, Math.PI * 2); c.fill() } } },
  { id: 'spiral', name: 'Spiral', draw: (c, r) => { c.lineWidth = r * 0.11; c.beginPath(); for (let t = 0; t < 14; t += 0.05) c.lineTo(Math.cos(t) * r * t / 15, Math.sin(t) * r * t / 15); c.stroke() } },
  { id: 'lines', name: 'Prism lines', draw: (c, r) => { for (let i = 0; i < 12; i++) { c.save(); c.rotate((i / 12) * Math.PI * 2); c.fillRect(-r * 0.03, r * 0.15, r * 0.06, r * 0.8); c.restore() } } }
]
export const findGobo = (id?: string) => GOBOS.find((g) => g.id === id)

export const hasMask = (o: Pick<FixtureObj, 'gobo' | 'iris' | 'shutters' | 'sharpness'>) =>
  !!o.gobo || (o.iris ?? 1) < 0.99 || !!o.shutters && (o.shutters.top + o.shutters.bottom + o.shutters.left + o.shutters.right > 0.001) || (o.sharpness ?? 1) < 0.99

/** Key identifying a mask image, for caching. */
export const maskKey = (o: Pick<FixtureObj, 'gobo' | 'iris' | 'shutters' | 'sharpness'>) =>
  [o.gobo ?? '', (o.iris ?? 1).toFixed(2), o.shutters ? [o.shutters.top, o.shutters.bottom, o.shutters.left, o.shutters.right, o.shutters.angle ?? 0].map((n) => n.toFixed(2)).join(',') : '', (o.sharpness ?? 1).toFixed(2)].join('|')

/** Draw the beam mask: white = light passes. Square canvas, beam circle fills it. */
export function drawMask(canvas: HTMLCanvasElement, o: Pick<FixtureObj, 'gobo' | 'iris' | 'shutters' | 'sharpness'>, size = 256) {
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  const r = size / 2
  c.fillStyle = '#000'
  c.fillRect(0, 0, size, size)
  const blur = Math.round((1 - (o.sharpness ?? 1)) * size * 0.05)
  c.filter = blur > 0 ? `blur(${blur}px)` : 'none'
  c.save()
  c.translate(r, r)
  // iris: aperture circle
  const iris = Math.max(0.05, Math.min(1, o.iris ?? 1))
  c.beginPath(); c.arc(0, 0, r * 0.98 * iris, 0, Math.PI * 2); c.clip()
  // shutters: four blades cutting in from the edges, rotated together
  if (o.shutters) {
    c.rotate(((o.shutters.angle ?? 0) * Math.PI) / 180)
    const s = o.shutters
    c.beginPath()
    c.rect(-r + s.left * 2 * r, -r + s.top * 2 * r, 2 * r * (1 - s.left - s.right), 2 * r * (1 - s.top - s.bottom))
    c.clip()
    c.rotate((-(o.shutters.angle ?? 0) * Math.PI) / 180)
  }
  c.fillStyle = '#fff'
  c.fillRect(-r, -r, size, size)
  const g = findGobo(o.gobo)
  if (g) {
    // gobo: black out everything, then cut the pattern back in
    c.fillStyle = '#000'
    c.fillRect(-r, -r, size, size)
    c.fillStyle = '#fff'; c.strokeStyle = '#fff'
    g.draw(c, r * 0.95)
  }
  c.restore()
  c.filter = 'none'
}

// ---------- colour mixing ----------
const hex = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, '0')

export function mixToColor(m: NonNullable<FixtureObj['mix']>): string {
  if (m.mode === 'rgb') return `#${hex(m.a)}${hex(m.b)}${hex(m.c)}`
  // subtractive CMY: each flag removes its complement
  return `#${hex(1 - m.a)}${hex(1 - m.b)}${hex(1 - m.c)}`
}

export function colorToMix(color: string, mode: 'rgb' | 'cmy'): NonNullable<FixtureObj['mix']> {
  const n = parseInt(color.replace('#', '').padEnd(6, 'f').slice(0, 6), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  return mode === 'rgb' ? { mode, a: r, b: g, c: b } : { mode, a: 1 - r, b: 1 - g, c: 1 - b }
}

/** Common gels (approximate display colours). */
export const GELS: { id: string; name: string; color: string }[] = [
  { id: 'open', name: 'Open white', color: '#ffffff' },
  { id: 'L201', name: 'L201 Full CT Blue', color: '#c9dcff' },
  { id: 'L204', name: 'L204 Full CT Orange', color: '#ffc58a' },
  { id: 'L106', name: 'L106 Primary Red', color: '#ff1a1a' },
  { id: 'L139', name: 'L139 Primary Green', color: '#1fd655' },
  { id: 'L119', name: 'L119 Dark Blue', color: '#1a3cff' },
  { id: 'L132', name: 'L132 Medium Blue', color: '#2b74ff' },
  { id: 'L101', name: 'L101 Yellow', color: '#ffe31a' },
  { id: 'L105', name: 'L105 Orange', color: '#ff8a1a' },
  { id: 'L128', name: 'L128 Bright Pink', color: '#ff3ca0' },
  { id: 'L181', name: 'L181 Congo Blue', color: '#3a0fff' },
  { id: 'L126', name: 'L126 Mauve', color: '#b02cff' },
  { id: 'L116', name: 'L116 Medium Blue-Green', color: '#00c9a8' },
  { id: 'L115', name: 'L115 Peacock Blue', color: '#00b5e0' }
]
