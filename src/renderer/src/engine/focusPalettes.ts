// Focus palettes: a named focus for every fixture (where it points, at what zoom), recorded from the rig,
// recalled onto it, printed as focus charts for the crew and exported to the console.
import * as THREE from 'three'
import type { FixtureObj, FocusObj, Project, Vec3 } from '../lib/types'

export interface PaletteEntry { focusId?: string; target?: Vec3; pan: number; tilt: number; zoom: number }
export interface FocusPalette { id: string; name: string; number: number; entries: Record<string, PaletteEntry>; note?: string }

const D2R = Math.PI / 180

/** Pan and tilt (degrees) that point a fixture at a target, in OpenRig's convention (tilt 0 = straight down the hang). */
export function aimAngles(f: { pos: Vec3; rot: Vec3 }, target: Vec3) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(f.rot.x * D2R, f.rot.y * D2R, f.rot.z * D2R, 'XYZ')).invert()
  const d = new THREE.Vector3(target.x - f.pos.x, target.y - f.pos.y, target.z - f.pos.z).applyMatrix4(m).normalize()
  return { tilt: Math.acos(Math.max(-1, Math.min(1, -d.z))) / D2R, pan: Math.atan2(-d.x, d.y) / D2R }
}

/** Where the beam centre lands: on its focus point, or where the pan/tilt ray meets the floor (z = 0). */
export function beamTarget(p: Project, f: FixtureObj, e?: PaletteEntry): Vec3 | undefined {
  const focusId = e ? e.focusId : f.focusId
  if (focusId) { const fo = p.objects.find((o) => o.id === focusId); if (fo) return fo.pos }
  if (e?.target) return e.target
  const pan = (e?.pan ?? f.pan) * D2R, tilt = (e?.tilt ?? f.tilt) * D2R
  const local = new THREE.Vector3(-Math.sin(tilt) * Math.sin(pan), Math.sin(tilt) * Math.cos(pan), -Math.cos(tilt))
  const d = local.applyEuler(new THREE.Euler(f.rot.x * D2R, f.rot.y * D2R, f.rot.z * D2R, 'XYZ'))
  if (d.z > -0.02) return undefined // pointing at or above the horizon: no floor hit
  const t = -f.pos.z / d.z
  return { x: f.pos.x + d.x * t, y: f.pos.y + d.y * t, z: 0 }
}

const fixturesOf = (p: Project, ids?: string[]) =>
  p.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && (!ids || ids.includes(o.id))).sort((a, b) => a.fid - b.fid || a.unit - b.unit)

export function recordPalette(p: Project, name: string, ids?: string[], into?: FocusPalette): FocusPalette {
  const entries: Record<string, PaletteEntry> = { ...(into?.entries ?? {}) }
  for (const f of fixturesOf(p, ids)) {
    const fo = f.focusId ? p.objects.find((o) => o.id === f.focusId) : undefined
    const aim = fo ? aimAngles(f, fo.pos) : { pan: f.pan, tilt: f.tilt }
    entries[f.id] = { focusId: fo?.id, pan: Math.round(aim.pan * 10) / 10, tilt: Math.round(aim.tilt * 10) / 10, zoom: f.zoom }
  }
  const palettes = p.focusPalettes ?? []
  return { id: into?.id ?? 'fp' + Math.random().toString(36).slice(2, 10), name, number: into?.number ?? Math.max(0, ...palettes.map((x) => x.number)) + 1, entries, note: into?.note }
}

/** Put a palette onto the rig (inside a commit). Fixtures not in the palette are left alone. */
export function applyPalette(p: Project, pal: FocusPalette) {
  for (const f of fixturesOf(p)) {
    const e = pal.entries[f.id]
    if (!e) continue
    f.focusId = e.focusId && p.objects.some((o) => o.id === e.focusId) ? e.focusId : undefined
    f.pan = e.pan; f.tilt = e.tilt; f.zoom = e.zoom
  }
}

export interface FocusRow {
  id: string; fid: number; unit: number; name: string; position: string; type: string
  target: string; at?: Vec3; pan: number; tilt: number; zoom: number; throwM?: number; beamM?: number; note?: string
}

export function focusRows(p: Project, pal: FocusPalette): FocusRow[] {
  const rows: FocusRow[] = []
  for (const f of fixturesOf(p)) {
    const e = pal.entries[f.id]
    if (!e) continue
    const at = beamTarget(p, f, e)
    const fo = e.focusId ? p.objects.find((o): o is FocusObj => o.id === e.focusId && o.kind === 'focus') : undefined
    const throwM = at ? Math.hypot(at.x - f.pos.x, at.y - f.pos.y, at.z - f.pos.z) : undefined
    const ft = p.fixtureTypes[f.typeId]
    rows.push({
      id: f.id, fid: f.fid, unit: f.unit, name: f.name, position: f.position || 'Unassigned', type: ft?.shortName || ft?.name || f.typeId,
      target: fo?.name ?? (at ? 'Floor' : 'Above horizon'), at, pan: e.pan, tilt: e.tilt, zoom: e.zoom,
      throwM, beamM: throwM !== undefined ? 2 * throwM * Math.tan((e.zoom * D2R) / 2) : undefined,
      note: throwM !== undefined && throwM > 40 ? 'long throw: check output' : undefined
    })
  }
  return rows.sort((a, b) => a.position.localeCompare(b.position, undefined, { numeric: true }) || a.fid - b.fid)
}

/** Plan view of a palette: fixtures, beam lines and where each lands, scaled to fit. */
export function focusPlanSvg(p: Project, pal: FocusPalette, w = 1000, h = 620) {
  const rows = focusRows(p, pal)
  const fx = new Map(p.objects.filter((o): o is FixtureObj => o.kind === 'fixture').map((f) => [f.id, f]))
  const pts = rows.flatMap((r) => [fx.get(r.id)!.pos, ...(r.at ? [r.at] : [])])
  const decks = p.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  for (const d of decks) if (d.kind === 'box') pts.push({ x: d.pos.x - d.size.x / 2, y: d.pos.y - d.size.y / 2, z: 0 }, { x: d.pos.x + d.size.x / 2, y: d.pos.y + d.size.y / 2, z: 0 })
  if (!pts.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"></svg>`
  const x0 = Math.min(...pts.map((q) => q.x)) - 1, x1 = Math.max(...pts.map((q) => q.x)) + 1
  const y0 = Math.min(...pts.map((q) => q.y)) - 1, y1 = Math.max(...pts.map((q) => q.y)) + 1
  const s = Math.min((w - 40) / (x1 - x0), (h - 40) / (y1 - y0))
  // audience at the bottom of the sheet: +y (upstage) goes up
  const X = (x: number) => 20 + (x - x0) * s, Y = (y: number) => h - 20 - (y - y0) * s
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const parts: string[] = []
  for (const d of decks) if (d.kind === 'box') parts.push(`<rect x="${X(d.pos.x - d.size.x / 2)}" y="${Y(d.pos.y + d.size.y / 2)}" width="${d.size.x * s}" height="${d.size.y * s}" fill="#eef0f3" stroke="#9aa1ab"/>`)
  const targets = new Map<string, { at: Vec3; label: string }>()
  for (const r of rows) {
    const f = fx.get(r.id)!
    if (r.at) {
      parts.push(`<line x1="${X(f.pos.x)}" y1="${Y(f.pos.y)}" x2="${X(r.at.x)}" y2="${Y(r.at.y)}" stroke="#d9822b" stroke-width="0.8" opacity="0.7"/>`)
      const rr = Math.max(2, ((r.beamM ?? 0) / 2) * s)
      parts.push(`<circle cx="${X(r.at.x)}" cy="${Y(r.at.y)}" r="${rr}" fill="#f6c36a" fill-opacity="0.18" stroke="#d9822b" stroke-width="0.5"/>`)
      targets.set(r.target === 'Floor' ? r.id : r.target, { at: r.at, label: r.target === 'Floor' ? '' : r.target })
    }
    parts.push(`<circle cx="${X(f.pos.x)}" cy="${Y(f.pos.y)}" r="4" fill="#20242b"/><text x="${X(f.pos.x)}" y="${Y(f.pos.y) - 6}" font-size="9" text-anchor="middle" font-family="Helvetica">${r.fid}</text>`)
  }
  for (const t of targets.values()) if (t.label) parts.push(`<path d="M${X(t.at.x) - 5} ${Y(t.at.y)}h10M${X(t.at.x)} ${Y(t.at.y) - 5}v10" stroke="#b03030" stroke-width="1.5"/><text x="${X(t.at.x) + 7}" y="${Y(t.at.y) + 3}" font-size="10" fill="#b03030" font-family="Helvetica">${esc(t.label)}</text>`)
  parts.push(`<text x="${w / 2}" y="${h - 4}" font-size="10" text-anchor="middle" fill="#666" font-family="Helvetica">AUDIENCE</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${parts.join('')}</svg>`
}

/** grandMA3 command lines: one Position preset per palette (pan/tilt in degrees). */
export function ma3PaletteCommands(p: Project, pals: FocusPalette[], pool = 2) {
  const out = ['// OpenRig Studio focus palettes for grandMA3. Run on a copy of the show; check fixture IDs and pan/tilt orientation first.']
  for (const pal of pals) {
    out.push(`ClearAll`)
    for (const r of focusRows(p, pal)) out.push(`Fixture ${r.fid}${r.unit > 1 ? '.' + r.unit : ''} Attribute "Pan" At ${r.pan.toFixed(1)} ; Attribute "Tilt" At ${r.tilt.toFixed(1)} ; Attribute "Zoom" At ${r.zoom.toFixed(1)}`)
    out.push(`Store Preset ${pool}.${pal.number} "${pal.name.replace(/"/g, "'")}" /Merge`, `ClearAll`, '')
  }
  return out.join('\n')
}

/** ETC Eos command lines: one Focus Palette per palette. */
export function eosPaletteCommands(p: Project, pals: FocusPalette[]) {
  const out = ['# OpenRig Studio focus palettes for ETC Eos. Check channel numbers and pan/tilt orientation first; each line ends with Enter.']
  for (const pal of pals) {
    for (const r of focusRows(p, pal)) out.push(`Chan ${r.fid} Pan ${r.pan.toFixed(1)} Tilt ${r.tilt.toFixed(1)} Zoom ${r.zoom.toFixed(1)} Enter`)
    out.push(`Record Focus Palette ${pal.number} Label ${pal.name} Enter`, 'Clear Clear', '')
  }
  return out.join('\n')
}
