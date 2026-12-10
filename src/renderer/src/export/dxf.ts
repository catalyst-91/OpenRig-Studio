// ASCII DXF (R12) export in millimetres – 3D lines on named layers.
// Opens in Vectorworks, AutoCAD, SketchUp, Soundvision, ArrayCalc, MAPP 3D, EASE Focus and most CAD tools.
import { placedShapes } from '../engine/symbols'
import type { Project, SpeakerType } from '../lib/types'
import { findSpeaker, findTruss } from '../library/builtin'
import { arrayGeometry, rotZ, trussEnds } from '../engine/analysis'
import { aimPoints, autoSplay, delayFor, defaultAudio } from '../engine/acoustics'
import { rad } from '../engine/rigmath'
import { anchorPosition, dimensionValue, viewFrame } from '../engine/viewports'

type P3 = [number, number, number]

class Dxf {
  private ents: string[] = []
  layers = new Set<string>()
  line(layer: string, a: P3, b: P3) {
    this.layers.add(layer)
    this.ents.push(`0\nLINE\n8\n${layer}\n10\n${a[0]}\n20\n${a[1]}\n30\n${a[2]}\n11\n${b[0]}\n21\n${b[1]}\n31\n${b[2]}`)
  }
  poly(layer: string, pts: P3[], closed = true) {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) this.line(layer, pts[i], pts[(i + 1) % pts.length])
  }
  face(layer: string, a: P3, b: P3, c: P3, d: P3) {
    this.layers.add(layer)
    const v = [a, b, c, d].map((p, i) => `1${i}\n${p[0]}\n2${i}\n${p[1]}\n3${i}\n${p[2]}`).join('\n')
    this.ents.push(`0\n3DFACE\n8\n${layer}\n${v}`)
  }
  text(layer: string, at: P3, h: number, s: string) {
    this.layers.add(layer)
    this.ents.push(`0\nTEXT\n8\n${layer}\n10\n${at[0]}\n20\n${at[1]}\n30\n${at[2]}\n40\n${h}\n1\n${s.replace(/\n/g, ' ')}`)
  }
  box(layer: string, c: P3, size: P3, rotZDeg = 0) {
    const [sx, sy, sz] = size.map((v) => v / 2)
    const corners = (z: number): P3[] =>
      [[-sx, -sy], [sx, -sy], [sx, sy], [-sx, sy]].map(([x, y]) => {
        const r = rotZ({ x, y, z: 0 }, rotZDeg)
        return [c[0] + r.x, c[1] + r.y, c[2] + z] as P3
      })
    const lo = corners(-sz), hi = corners(sz)
    this.poly(layer, lo)
    this.poly(layer, hi)
    for (let i = 0; i < 4; i++) this.line(layer, lo[i], hi[i])
  }
  toString() {
    const layerTable = [...this.layers].map((l, i) => `0\nLAYER\n2\n${l}\n70\n0\n62\n${(i % 7) + 1}\n6\nCONTINUOUS`).join('\n')
    return `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n${this.layers.size}\n${layerTable}\n0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${this.ents.join('\n')}\n0\nENDSEC\n0\nEOF\n`
  }
}

const M = (v: number) => Math.round(v * 1000 * 10) / 10

export function exportDXF(p: Project, user: SpeakerType[], opts: { audience: boolean; aimLines: boolean } = { audience: true, aimLines: true }) {
  const d = new Dxf()
  for (const o of p.objects) {
    const pos: P3 = [M(o.pos.x), M(o.pos.y), M(o.pos.z)]
    switch (o.kind) {
      case 'box': {
        const drawn = placedShapes(p, o, 'plan'), at = (q: [number, number]): P3 => { const [x, y] = drawn!.map(q); return [M(x), M(y), M(o.pos.z - o.size.z / 2)] }
        for (const s of drawn?.shapes ?? []) {
          if (s.kind === 'text') { d.text('SYMBOLS', at([s.x, s.y]), M(s.h * drawn!.scale), s.text); continue }
          const pts = s.kind === 'line' ? s.points : Array.from({ length: 33 }, (_, i): [number, number] => [s.x + s.r * Math.cos(i * Math.PI / 16), s.y + s.r * Math.sin(i * Math.PI / 16)])
          pts.slice(1).forEach((q, i) => d.line('SYMBOLS', at(pts[i]), at(q)))
          if (s.kind === 'line' && s.closed) d.line('SYMBOLS', at(pts.at(-1)!), at(pts[0]))
        }
        d.box(o.role === 'deck' ? 'STAGE' : o.role === 'screen' ? 'VIDEO' : 'SET', pos, [M(o.size.x), M(o.size.y), M(o.size.z)], o.rot.z)
        break
      }
      case 'truss': {
        const t = findTruss(o.typeId)
        if (o.piece === 'ring') {
          for (const radial of [-1, 1]) for (const vertical of [-1, 1]) {
            const radius = (o.ringDiameter ?? 4) / 2 + radial * t.chordSpacing / 2
            const point = (i: number): P3 => {
              const angle = i * Math.PI / 32
              return [M(o.pos.x + radius * Math.cos(angle)), M(o.pos.y + radius * Math.sin(angle)), M(o.pos.z + vertical * t.chordSpacing / 2)]
            }
            for (let i = 0; i < 64; i++) d.line('TRUSS', point(i), point(i + 1))
          }
          d.text('TRUSS-LABELS', pos, 150, `${o.name} diameter ${M(o.ringDiameter ?? 4)} mm`)
          break
        }
        const [a, b] = trussEnds(o)
        const off = rotZ({ x: 0, y: t.depth / 2, z: 0 }, o.rot.z)
        for (const [sy, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]])
          d.line('TRUSS', [M(a.x + off.x * sy), M(a.y + off.y * sy), M(a.z + (sz * t.depth) / 2)], [M(b.x + off.x * sy), M(b.y + off.y * sy), M(b.z + (sz * t.depth) / 2)])
        d.text('TRUSS-LABELS', [M((a.x + b.x) / 2), M((a.y + b.y) / 2 + t.depth), M(a.z)], 150, `${o.name} ${t.model} L=${M(o.length)}`)
        break
      }
      case 'hoist':
        d.line('RIGGING', pos, [pos[0], pos[1], M(o.hookHeight ?? o.pos.z + 1)])
        d.text('RIGGING', [pos[0] + 150, pos[1], pos[2]], 120, o.name)
        for (const l of o.legs) d.line('BRIDLES', [pos[0], pos[1], M(o.apexZ ?? o.hookHeight ?? o.pos.z)], [M(l.anchor.x), M(l.anchor.y), M(l.anchor.z)])
        break
      case 'fixture': {
        const ft = p.fixtureTypes[o.typeId]
        d.box('LIGHTING', [pos[0], pos[1], pos[2] - M((ft?.dims.h ?? 0.4) / 2)], [M(ft?.dims.w ?? 0.3), M(ft?.dims.d ?? 0.3), M(ft?.dims.h ?? 0.4)], o.rot.z)
        d.text('LIGHTING-LABELS', [pos[0], pos[1] + 250, pos[2]], 100, `${o.fid}`)
        break
      }
      case 'speaker': {
        const g = arrayGeometry(o, user)
        const t = findSpeaker(o.typeId, user)
        const sgn = o.stack ? -1 : 1
        for (const e of g.els) {
          const c = Math.cos(rad(e.angle)), s = Math.sin(rad(e.angle))
          const rx = (y: number, z: number) => ({ y: y * c - z * s, z: y * s + z * c })
          const corners: P3[] = []
          for (const [yy, zz] of [[0, 0], [t.dims.d, 0], [t.dims.d, -t.dims.h], [0, -t.dims.h]]) {
            const r = rx(yy, zz)
            for (const xx of [-t.dims.w / 2, t.dims.w / 2]) {
              const w = rotZ({ x: xx, y: e.top.y + r.y, z: 0 }, o.rot.z)
              corners.push([M(o.pos.x + w.x), M(o.pos.y + w.y), M(o.pos.z + sgn * (e.top.z + r.z))])
            }
          }
          // corners: pairs (left,right) for 4 profile points
          for (let k = 0; k < 4; k++) {
            const n = (k + 1) % 4
            d.line('AUDIO', corners[k * 2], corners[n * 2])
            d.line('AUDIO', corners[k * 2 + 1], corners[n * 2 + 1])
            d.line('AUDIO', corners[k * 2], corners[k * 2 + 1])
          }
        }
        d.text('AUDIO-LABELS', [pos[0], pos[1] + 300, pos[2] + 200], 150, `${o.name} ${o.count}x ${t.model}`)
        if (opts.aimLines) {
          const au = p.settings.audio ?? defaultAudio()
          aimPoints(o, user, au.listenZ).forEach((ap) => ap && d.line('AUDIO-AIM', pos, [M(ap.hit.x), M(ap.hit.y), M(ap.hit.z)]))
        }
        break
      }
      case 'focus':
        d.line('FOCUS', [pos[0] - 150, pos[1], pos[2]], [pos[0] + 150, pos[1], pos[2]])
        d.line('FOCUS', [pos[0], pos[1] - 150, pos[2]], [pos[0], pos[1] + 150, pos[2]])
        d.text('FOCUS', [pos[0] + 100, pos[1] + 100, pos[2]], 100, o.name)
        break
    }
  }
  // dimensions from the drawing sheets, at their true model points
  const seen = new Set<string>()
  for (const sheet of p.drafting?.sheets ?? []) for (const item of sheet.items) for (const mark of item.marks ?? []) {
    if (mark.kind !== 'dimension') continue
    const a = anchorPosition(p, mark.from), b = anchorPosition(p, mark.to), value = dimensionValue(p, mark, viewFrame(p, item, user).plane)
    const key = JSON.stringify([mark.from, mark.to, value])
    if (!a || !b || value == null || seen.has(key)) continue
    seen.add(key)
    d.line('DIMENSIONS', [M(a.x), M(a.y), M(a.z)], [M(b.x), M(b.y), M(b.z)])
    d.text('DIMENSIONS', [M((a.x + b.x) / 2), M((a.y + b.y) / 2), M((a.z + b.z) / 2)], 100, value + (mark.axis === 'horizontal' || mark.axis === 'vertical' ? ' ' + mark.axis : ''))
  }
  if (opts.audience) {
    const au = p.settings.audio ?? defaultAudio()
    const { x0, x1, y0, y1 } = au.audience
    const z = 0
    d.face('AUDIENCE', [M(x0), M(y0), z], [M(x1), M(y0), z], [M(x1), M(y1), z], [M(x0), M(y1), z])
    d.poly('AUDIENCE', [[M(x0), M(y0), z], [M(x1), M(y0), z], [M(x1), M(y1), z], [M(x0), M(y1), z]])
  }
  for (const u of p.underlays) {
    if (u.kind !== 'dxf' || !u.segments || !u.visible) continue
    const c = Math.cos(rad(u.rotation)), s = Math.sin(rad(u.rotation))
    for (const l of u.layersOn ?? []) {
      const seg = u.segments[l] ?? []
      for (let i = 0; i < seg.length; i += 4) {
        const T = (x: number, y: number): P3 => [M(u.offset.x + x * c - y * s), M(u.offset.y + x * s + y * c), M(u.z)]
        d.line(`UNDERLAY-${l}`.slice(0, 31).replace(/[^\w-]/g, '_'), T(seg[i], seg[i + 1]), T(seg[i + 2], seg[i + 3]))
      }
    }
  }
  return d.toString()
}

/** Array data sheet for re-entry into manufacturer prediction software. */
export function exportAudioSheet(p: Project, user: SpeakerType[]) {
  const au = p.settings.audio ?? defaultAudio()
  const rows = p.objects.filter((o) => o.kind === 'speaker').map((o) => {
    const a = o as Extract<typeof o, { kind: 'speaker' }>
    const t = findSpeaker(a.typeId, user)
    const g = arrayGeometry(a, user)
    const dl = a.delayRefId ? delayFor(p, a, user) : null
    return {
      name: a.name, role: a.role ?? 'main', manufacturer: t.maker, model: t.model, quantity: a.count,
      x_mm: Math.round(a.pos.x * 1000), y_mm: Math.round(a.pos.y * 1000), pick_z_mm: Math.round(a.pos.z * 1000),
      bottom_z_mm: a.stack ? 0 : Math.round((a.pos.z + g.bottomZ) * 1000), azimuth_deg: +a.rot.z.toFixed(2), site_deg: a.siteAngle,
      splays_deg: a.splays.join(' / '), total_kg: +g.totalKg.toFixed(1), front_pick_kg: +g.front.toFixed(1), rear_pick_kg: +g.rear.toFixed(1),
      delay_ref: a.delayRefId ? p.objects.find((x) => x.id === a.delayRefId)?.name : '', delay_ms: a.delayMs ?? (dl ? +dl.ms.toFixed(2) : ''), gain_db: a.gainDb ?? 0
    }
  })
  const head = Object.keys(rows[0] ?? { name: '' })
  const csv = [head.join(','), ...rows.map((r) => head.map((h) => JSON.stringify((r as Record<string, unknown>)[h] ?? '')).join(','))].join('\r\n')
  return { csv, json: JSON.stringify({ project: p.name, listenHeight_m: au.listenZ, temperature_C: au.temperatureC, arrays: rows }, null, 2) }
}

export { autoSplay }
