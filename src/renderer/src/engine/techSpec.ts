// Tech specs and riders: the equipment list and headline figures of a rig, and an incoming rider checked
// line by line against what the rig (or a venue's house stock, entered as a list) provides.
import { findHoist, findSpeaker, findTruss } from '../library/builtin'
import { findLedPanel } from '../library/power'
import type { Project } from '../lib/types'
import { analyse } from './analysis'
import { planPower } from './power'

export interface SpecItem { category: string; name: string; qty: number; detail?: string }

export function equipmentList(p: Project): SpecItem[] {
  const tally = new Map<string, SpecItem>()
  const add = (category: string, name: string, qty = 1, detail?: string) => {
    const k = category + '|' + name + '|' + (detail ?? '')
    const it = tally.get(k)
    if (it) it.qty += qty; else tally.set(k, { category, name, qty, detail })
  }
  for (const o of p.objects) {
    if (o.kind === 'fixture') { const ft = p.fixtureTypes[o.typeId]; add('Lighting', ft ? `${ft.manufacturer} ${ft.shortName || ft.name}`.replace(/^Generic /, 'Generic ') : o.typeId) }
    else if (o.kind === 'speaker') { const t = findSpeaker(o.typeId); add('Audio', `${t.maker} ${t.model}`, o.count) }
    else if (o.kind === 'hoist') { if (o.typeId !== 'tower-gs') add('Rigging', findHoist(o.typeId).name) }
    else if (o.kind === 'truss' && !o.ballastFor) { const t = findTruss(o.typeId); add('Rigging', `${t.maker} ${t.model}`, 1, o.piece === 'cube' ? 'corner block' : `${o.length.toFixed(o.length % 1 ? 2 : 0)} m`) }
    else if (o.kind === 'box' && o.role === 'screen' && o.led) {
      const panel = findLedPanel(o.led.panelId)
      const n = Math.round((o.size.x / panel.w) * (o.size.z / panel.h)) - (o.led.hidden?.length ?? 0)
      add('Video', `${panel.maker} ${panel.name}`, Math.max(1, n), `${panel.pitch} mm`)
    }
    else if (o.kind === 'box' && o.role === 'screen') add('Video', o.projection ? 'Projection screen' : 'Screen', 1, `${o.size.x.toFixed(1)} × ${o.size.z.toFixed(1)} m`)
    else if (o.kind === 'box' && o.role === 'deck') add('Staging', 'Stage deck area', 1, `${o.size.x.toFixed(1)} × ${o.size.y.toFixed(1)} m`)
  }
  return [...tally.values()].sort((a, b) => a.category.localeCompare(b.category) || b.qty - a.qty || a.name.localeCompare(b.name))
}

export function specFigures(p: Project) {
  const a = analyse(p)
  const pw = planPower(p)
  const decks = p.objects.filter((o) => o.kind === 'box' && o.role === 'deck')
  const xs = decks.flatMap((d) => (d.kind === 'box' ? [d.pos.x - d.size.x / 2, d.pos.x + d.size.x / 2] : []))
  const ys = decks.flatMap((d) => (d.kind === 'box' ? [d.pos.y - d.size.y / 2, d.pos.y + d.size.y / 2] : []))
  const zs = decks.map((d) => (d.kind === 'box' ? d.pos.z + d.size.z / 2 : 0))
  const trims = p.objects.filter((o) => o.kind === 'truss').map((o) => o.pos.z)
  return [
    ['Stage', decks.length ? `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} m wide × ${(Math.max(...ys) - Math.min(...ys)).toFixed(1)} m deep, ${Math.max(...zs).toFixed(2)} m high` : '—'],
    ['Highest trim', trims.length ? `${Math.max(...trims).toFixed(1)} m` : '—'],
    ['Rigging points', String(a.totals.hoists)],
    ['Flown weight', `${Math.round(a.totals.flownKg).toLocaleString('en-GB')} kg`],
    ['Ground-supported weight', `${Math.round(a.totals.groundKg).toLocaleString('en-GB')} kg`],
    ['Fixtures', String(a.totals.fixtures)],
    ['Power', `${(pw.totals.watts / 1000).toFixed(1)} kW · ${pw.totals.phaseA.L1.toFixed(0)} / ${pw.totals.phaseA.L2.toFixed(0)} / ${pw.totals.phaseA.L3.toFixed(0)} A per phase at ${pw.settings.voltage} V`]
  ]
}

// ---------- rider check ----------
export interface RiderLine { raw: string; qty: number; item: string }
export interface RiderMatch { line: RiderLine; match?: SpecItem; have: number; score: number; state: 'ok' | 'short' | 'missing' | 'substitute' }

/** "12 x Robe MegaPointe", "Robe MegaPointe x12", "12 off …", "MegaPointe (12)". Headings and notes are skipped. */
export function parseRider(text: string): RiderLine[] {
  const out: RiderLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.replace(/^[\s•*·-]+/, '').trim()
    if (!t) continue
    let m = /^(\d+)\s*(?:x|×|off|pcs?\.?|nos?\.?|units?)?\s+(.+)$/i.exec(t)
    if (m) { out.push({ raw, qty: Number(m[1]), item: m[2].trim() }); continue }
    m = /^(.+?)\s*(?:[x×]\s*(\d+)|\((\d+)\))$/i.exec(t)
    if (m) out.push({ raw, qty: Number(m[2] ?? m[3]), item: m[1].trim() })
  }
  return out
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9.+]+/g, ' ').split(' ').filter((w) => w.length > 1 && !['the', 'and', 'with', 'or', 'equivalent', 'similar', 'generic'].includes(w))
function similarity(a: string, b: string) {
  const A = new Set(words(a)), B = new Set(words(b))
  if (!A.size || !B.size) return 0
  let common = 0
  for (const w of A) if (B.has(w)) common++
  // model numbers matter most: a shared token with digits counts double
  let digits = 0
  for (const w of A) if (B.has(w) && /\d/.test(w)) digits++
  return (common + digits) / (Math.min(A.size, B.size) + digits)
}

/** Check a rider against a stock list (the rig's equipment by default). */
export function checkRider(rider: RiderLine[], stock: SpecItem[]): RiderMatch[] {
  return rider.map((line) => {
    let best: SpecItem | undefined, score = 0
    for (const s of stock) {
      const sc = similarity(line.item, `${s.name} ${s.detail ?? ''}`)
      if (sc > score) { score = sc; best = s }
    }
    if (!best || score < 0.34) return { line, have: 0, score, state: 'missing' as const }
    const have = stock.filter((s) => s.name === best!.name && s.category === best!.category).reduce((a, s) => a + s.qty, 0)
    const state = score < 0.67 ? 'substitute' : have >= line.qty ? 'ok' : 'short'
    return { line, match: best, have, score, state }
  })
}

/** A house stock list typed or pasted as rider-style lines. */
export const stockFromText = (text: string): SpecItem[] => parseRider(text).map((l) => ({ category: 'House', name: l.item, qty: l.qty }))
