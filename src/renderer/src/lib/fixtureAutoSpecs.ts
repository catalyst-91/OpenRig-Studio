// Fill missing fixture specifications after placement or import, without holding up the import.
// Every placed fixture type joins a queue; one lookup runs per product (GDTF GUID or manufacturer + model);
// results are checked against the project as it is when they arrive, applied in one undoable step per product,
// and summarised as Resolved / Needs review / Unavailable. Offline, only the local catalogue and files are used.
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { DB_FIXTURES } from '../library/db/fixtures'
import { parseGdtf, type ShareEntry } from '../library/gdtf'
import { lookupCatalogue, VERIFIED_CATALOGUE } from '../library/verifiedCatalogue'
import { normalName } from '../engine/fixtureSpecs'
import { defaultPower } from '../engine/power'
import { applyResolution, lookupFixtureSpecs, productIdentityKey, type LookupDeps } from './specLookup'
import { useStore } from './store'
import type { FixtureType } from './types'

export const CATALOGUE_VERSION = VERIFIED_CATALOGUE.version * 100000 + Number(VERIFIED_CATALOGUE.seedDate.replace(/-/g, '').slice(2))

export interface SpecImportItem {
  key: string
  name: string
  typeIds: string[]
  state: 'queued' | 'looking' | 'resolved' | 'needs-review' | 'unavailable'
  issues: string[]
  notes: string[]
  changed: string[]
  at: string
}
interface SpecImportState { items: Record<string, SpecImportItem>; set: (item: SpecImportItem) => void; clear: () => void }
export const useSpecImport = create<SpecImportState>((set) => ({
  items: {},
  set: (item) => set((s) => ({ items: { ...s.items, [item.key]: item } })),
  clear: () => set({ items: {} }),
}))

const normal = (name?: string) => normalName(name)
const key = (maker: string, model: string) => normal(maker) + '/' + normal(model)
const builtinIndex = new Map(DB_FIXTURES.flatMap((f) => [f.name, f.shortName].flatMap((name) => name ? [[key(f.manufacturer, name), f] as const] : [])))

/** Kept for callers that merge a known profile into a placeholder: fills only missing figures. */
export function mergeMissingFixtureSpecs(target: FixtureType, candidate: FixtureType, source: string) {
  let changed = false
  if (!target.powerW && Number.isFinite(candidate.powerW) && candidate.powerW! > 0) { target.powerW = candidate.powerW; target.autoPowerSource = source; changed = true }
  if ((!target.weightKg || target.weightEstimated) && !candidate.weightEstimated && Number.isFinite(candidate.weightKg) && candidate.weightKg > 0) {
    target.weightKg = candidate.weightKg; target.weightEstimated = false; target.autoWeightSource = source; changed = true
  }
  return changed
}

const exactName = (f: FixtureType, maker: string, ...names: (string | undefined)[]) => normal(maker) === normal(f.manufacturer) &&
  names.some((name) => !!name && [f.name, f.shortName].some((other) => !!other && normal(other) === normal(name)))

/** Does this fixture type still need a lookup? */
export function needsLookup(f: FixtureType, onlineTried: boolean) {
  if (f.source === 'generic') return false
  const st = f.specStatus
  if (!st || st.catalogue < CATALOGUE_VERSION) return true
  // unresolved last time: try once more per session when manufacturer lookups are allowed
  return st.state === 'unavailable' && !onlineTried
}

// products already looked up this session: undoing a fill must not trigger the same lookup again
const done = { current: new Set<string>() }
/** Allow another lookup for these fixture types (Spec Review "Look up again"). */
export function forgetLookups(typeIds: string[]) { for (const k of [...done.current]) if (typeIds.some((id) => k.endsWith('#' + id))) done.current.delete(k) }

export function useFixtureAutoSpecs() {
  const objects = useStore((s) => s.project.objects)
  const profiles = useStore((s) => s.project.fixtureTypes)
  const files = useStore((s) => s.library.gdtfFiles)
  const signedIn = useStore((s) => s.library.shareLoggedIn)
  const online = useStore((s) => s.ui.onlineSpecLookup && !s.project.autoDesign)
  const active = useRef(new Set<string>())
  const onlineTried = useRef(new Set<string>())
  const queue = useRef(Promise.resolve())
  const list = useRef<Promise<ShareEntry[]> | undefined>(undefined)
  useEffect(() => { list.current = undefined }, [signedIn])
  useEffect(() => {
    const used = new Set(objects.flatMap((o) => o.kind === 'fixture' && !o.effectFixtureFor ? [o.typeId] : []))
    const groups = new Map<string, string[]>()
    for (const id of used) {
      const f = profiles[id]
      if (!f) continue
      const k = productIdentityKey(f)
      if (active.current.has(k) || done.current.has(k + '#' + id) || !needsLookup(f, onlineTried.current.has(k) || !online)) continue
      groups.set(k, [...(groups.get(k) ?? []), id])
    }
    for (const [k, ids] of groups) {
      active.current.add(k)
      const first = profiles[ids[0]]
      const at = new Date().toISOString()
      useSpecImport.getState().set({ key: k, name: first.manufacturer + ' ' + first.name, typeIds: ids, state: 'queued', issues: [], notes: [], changed: [], at })
      const run = async () => {
        const state = useStore.getState()
        const source = state.project.fixtureTypes[ids[0]]
        if (!source) return
        useSpecImport.getState().set({ key: k, name: source.manufacturer + ' ' + source.name, typeIds: ids, state: 'looking', issues: [], notes: [], changed: [], at })
        const allowOnline = state.ui.onlineSpecLookup && !state.project.autoDesign
        if (allowOnline) onlineTried.current.add(k)
        const deps: LookupDeps = {
          catalogue: (id) => lookupCatalogue(id),
          localGdtf: (f) => state.library.gdtfFiles.find((g) => (f.gdtfGuid && normal(g.gdtfGuid) === normal(f.gdtfGuid)) || (!f.gdtfGuid && exactName(f, g.manufacturer, g.name, g.shortName))),
          shareGdtf: allowOnline && state.library.shareLoggedIn ? async (f) => {
            const entries: ShareEntry[] = f.gdtfRid ? [] : await (list.current ??= window.api.gdtfList().then((r: { list?: ShareEntry[] }) => r.list ?? []).catch(() => []))
            const match = entries.find((e) => f.gdtfGuid ? normal(e.uuid) === normal(f.gdtfGuid) : exactName(f, e.manufacturer, e.fixture, e.longName))
            const rid = f.gdtfRid ?? match?.rid
            if (!rid) return undefined
            const data = await window.api.gdtfDownload(rid, f.manufacturer + '@' + f.name)
            const g = await parseGdtf(data.data, data.path, 'gdtf-share')
            return (f.gdtfGuid && normal(g.gdtfGuid) === normal(f.gdtfGuid)) || exactName(f, g.manufacturer, g.name, g.shortName) ? { ...g, gdtfRid: rid } : undefined
          } : undefined,
          online: allowOnline ? (maker, model, sku) => window.api.specLookup(maker, model, sku) : undefined,
          pdfText: async (data) => (await import('../library/underlay')).pdfPageTexts(data),
          builtin: (f) => builtinIndex.get(key(f.manufacturer, f.name)) ?? builtinIndex.get(key(f.manufacturer, f.shortName ?? '')),
          supplyV: state.project.power?.voltage ?? defaultPower().voltage,
          now: () => new Date().toISOString(),
        }
        const before = JSON.stringify([source.powerW, source.weightKg, source.weightEstimated, source.specPinned])
        const { resolution, notes } = await lookupFixtureSpecs(source, deps)
        // the project may have changed while the lookup ran: apply only to types that are still this product,
        // still placed, and whose figures nobody has edited in the meantime
        const now = useStore.getState()
        const live = ids.filter((id) => {
          const f = now.project.fixtureTypes[id]
          return f && productIdentityKey(f) === k && now.project.objects.some((o) => o.kind === 'fixture' && o.typeId === id) &&
            JSON.stringify([f.powerW, f.weightKg, f.weightEstimated, f.specPinned]) === before
        })
        const changed: string[] = []
        for (const id of ids) done.current.add(k + '#' + id)
        if (live.length) {
          const stamp = new Date().toISOString()
          const preview = structuredClone(now.project)
          for (const id of live) changed.push(...applyResolution(preview.fixtureTypes[id], resolution, CATALOGUE_VERSION, stamp))
          if (changed.length) {
            // a visible change is one undo step
            now.commit((p) => {
              for (const id of live) applyResolution(p.fixtureTypes[id], resolution, CATALOGUE_VERSION, stamp)
              ;(p.specHistory ??= []).push({ at: stamp, label: 'Filled fixture specs: ' + source.manufacturer + ' ' + source.name,
                from: 'Missing or estimated', to: [...new Set(changed)].join(', '), objects: p.objects.filter((o) => o.kind === 'fixture' && live.includes(o.typeId)).map((o) => o.id) })
            })
            useStore.getState().setStatus('Filled fixture specs for ' + source.name + ': ' + [...new Set(changed)].join(', '))
          } else {
            // only the lookup record changed: keep it with the show without adding an undo step
            useStore.setState((s) => s.project === now.project ? { project: preview, dirty: true } : {})
          }
        }
        useSpecImport.getState().set({ key: k, name: source.manufacturer + ' ' + source.name, typeIds: ids, state: resolution.status, issues: resolution.issues, notes, changed: [...new Set(changed)], at: new Date().toISOString() })
      }
      queue.current = queue.current.then(run).catch((e) => {
        useSpecImport.getState().set({ key: k, name: first.manufacturer + ' ' + first.name, typeIds: ids, state: 'unavailable', issues: ['Lookup failed: ' + (e as Error).message], notes: [], changed: [], at: new Date().toISOString() })
      }).finally(() => active.current.delete(k))
    }
  }, [objects, profiles, files, signedIn, online])
}
