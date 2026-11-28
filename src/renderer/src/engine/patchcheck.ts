import type { FixtureObj, Project } from '../lib/types'

export interface PatchIssue {
  id?: string
  level: 'error' | 'warn' | 'info'
  text: string
}
export interface UniverseUse {
  universe: number
  used: number
  free: number
  largestGap: number
  fixtures: number
}

export const footprintOf = (p: Project, f: FixtureObj) => p.fixtureTypes[f.typeId]?.modes.find((m) => m.name === f.mode)?.footprint ?? 1

export function checkPatch(p: Project): { issues: PatchIssue[]; universes: UniverseUse[] } {
  const fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const issues: PatchIssue[] = []
  const map = new Map<number, (string | null)[]>()
  const ids = new Map<number, string[]>()
  for (const f of fx) {
    ids.set(f.fid, [...(ids.get(f.fid) ?? []), f.id])
    if (!f.address) continue
    const fp = footprintOf(p, f)
    const end = f.address + fp - 1
    if (f.address < 1 || f.address > 512) {
      issues.push({ id: f.id, level: 'error', text: `Fixture ${f.fid}: address ${f.address} is outside 1–512.` })
      continue
    }
    if (end > 512) issues.push({ id: f.id, level: 'error', text: `Fixture ${f.fid}: needs ${fp} ch from ${f.universe}.${f.address} – runs ${end - 512} ch past the end of universe ${f.universe}.` })
    const slots = map.get(f.universe) ?? new Array(512).fill(null)
    map.set(f.universe, slots)
    const clash = new Set<string>()
    for (let c = f.address; c <= Math.min(512, end); c++) {
      if (slots[c - 1] && slots[c - 1] !== f.id) clash.add(slots[c - 1]!)
      else slots[c - 1] = f.id
    }
    for (const other of clash) {
      const of = fx.find((x) => x.id === other)
      issues.push({ id: f.id, level: 'error', text: `Fixture ${f.fid} overlaps fixture ${of?.fid} in universe ${f.universe}.` })
    }
  }
  for (const [fid, list] of ids) if (list.length > 1) issues.push({ id: list[1], level: 'warn', text: `Fixture ID ${fid} is used ${list.length} times.` })
  const unpatched = fx.filter((f) => !f.address).length
  if (unpatched) issues.push({ level: 'info', text: `${unpatched} fixture${unpatched > 1 ? 's are' : ' is'} not patched.` })
  const universes: UniverseUse[] = [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([u, slots]) => {
      const used = slots.filter(Boolean).length
      let gap = 0, run = 0
      for (const s of slots) (run = s ? 0 : run + 1), (gap = Math.max(gap, run))
      const n = new Set(slots.filter(Boolean)).size
      if (used > 460) issues.push({ level: 'warn', text: `Universe ${u} is ${Math.round((used / 512) * 100)}% full (${512 - used} ch free).` })
      return { universe: u, used, free: 512 - used, largestGap: gap, fixtures: n }
    })
  return { issues, universes }
}

/** Would placing this fixture at (u, a) cross the end of the universe or clash? */
export function previewAddress(p: Project, f: FixtureObj, universe: number, address: number): string | null {
  const fp = footprintOf(p, f)
  if (address + fp - 1 > 512) return `Needs ${fp} ch – only ${513 - address} left in universe ${universe}. Next free start: ${universe + 1}.001`
  for (const o of p.objects) {
    if (o.kind !== 'fixture' || o.id === f.id || o.universe !== universe || !o.address) continue
    const ofp = footprintOf(p, o)
    if (address <= o.address + ofp - 1 && o.address <= address + fp - 1) return `Overlaps fixture ${o.fid} (${o.universe}.${o.address}–${o.address + ofp - 1}).`
  }
  return null
}

export type PatchOrder = 'fid' | 'position' | 'type' | 'selection'

/** Fill universes and channels in order. Never splits a fixture across a universe boundary. */
export function autoPopulate(p: Project, ids: string[] | null, opts: { universe: number; address: number; order: PatchOrder; newUniversePerType: boolean; gap: number; keepExisting: boolean }) {
  let fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture' && (!ids || ids.includes(o.id)))
  if (opts.order === 'fid') fx = fx.sort((a, b) => a.fid - b.fid)
  if (opts.order === 'position') fx = fx.sort((a, b) => (a.position ?? '').localeCompare(b.position ?? '') || a.unit - b.unit || a.pos.x - b.pos.x)
  if (opts.order === 'type') fx = fx.sort((a, b) => a.typeId.localeCompare(b.typeId) || a.fid - b.fid)
  // occupied channels from fixtures we are not repatching
  const occupied = new Map<number, Uint8Array>()
  if (opts.keepExisting) {
    for (const o of p.objects) {
      if (o.kind !== 'fixture' || fx.includes(o) || !o.address) continue
      const s = occupied.get(o.universe) ?? new Uint8Array(512)
      for (let c = o.address; c < o.address + footprintOf(p, o) && c <= 512; c++) s[c - 1] = 1
      occupied.set(o.universe, s)
    }
  }
  const free = (u: number, a: number, fp: number) => {
    const s = occupied.get(u)
    if (!s) return true
    for (let c = a; c < a + fp; c++) if (s[c - 1]) return false
    return true
  }
  let u = opts.universe, a = opts.address, lastType = ''
  for (const f of fx) {
    const fp = footprintOf(p, f)
    if (opts.newUniversePerType && lastType && f.typeId !== lastType && a > 1) (u += 1), (a = 1)
    lastType = f.typeId
    let guard = 0
    while ((a + fp - 1 > 512 || !free(u, a, fp)) && guard++ < 100000) {
      if (a + fp - 1 > 512) (u += 1), (a = 1)
      else a += 1
    }
    f.universe = u
    f.address = a
    a += fp + opts.gap
  }
}
