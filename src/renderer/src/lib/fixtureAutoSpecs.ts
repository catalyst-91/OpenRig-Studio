import { useEffect, useRef } from 'react'
import { DB_FIXTURES } from '../library/db/fixtures'
import { parseGdtf, type ShareEntry } from '../library/gdtf'
import { useStore } from './store'
import type { FixtureType } from './types'

const normal = (name?: string) => (name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const key = (maker: string, model: string) => normal(maker) + '/' + normal(model)
const catalogue = new Map(DB_FIXTURES.flatMap((f) => [f.name, f.shortName].flatMap((name) => name ? [[key(f.manufacturer, name), f] as const] : [])))
const needs = (f: FixtureType) => !f.powerW || !f.weightKg || f.weightEstimated

export function mergeMissingFixtureSpecs(target: FixtureType, candidate: FixtureType, source: string) {
  let changed = false
  if (!target.powerW && Number.isFinite(candidate.powerW) && candidate.powerW! > 0) {
    target.powerW = candidate.powerW
    target.autoPowerSource = source
    changed = true
  }
  if ((!target.weightKg || target.weightEstimated) && !candidate.weightEstimated && Number.isFinite(candidate.weightKg) && candidate.weightKg > 0) {
    target.weightKg = candidate.weightKg
    target.weightEstimated = false
    target.autoWeightSource = source
    changed = true
  }
  return changed
}

export function useFixtureAutoSpecs() {
  const objects = useStore((s) => s.project.objects)
  const profiles = useStore((s) => s.project.fixtureTypes)
  const files = useStore((s) => s.library.gdtfFiles)
  const signedIn = useStore((s) => s.library.shareLoggedIn)
  const tried = useRef(new Set<string>())
  const active = useRef(new Set<string>())
  const queue = useRef(Promise.resolve())
  const list = useRef<Promise<ShareEntry[]> | undefined>(undefined)
  useEffect(() => { list.current = undefined }, [signedIn])
  useEffect(() => {
    const used = new Set(objects.flatMap((object) => object.kind === 'fixture' && !object.effectFixtureFor ? [object.typeId] : []))
    for (const id of used) {
      const source = profiles[id]
      if (!source || source.source === 'generic' || !needs(source) || active.current.has(id)) continue
      const marker = id + ':' + signedIn + ':' + files.length
      if (tried.current.has(marker)) continue
      tried.current.add(marker)
      active.current.add(id)
      const exact = (maker: string, ...names: (string | undefined)[]) => normal(maker) === normal(source.manufacturer) &&
        names.some((name) => !!name && [source.name, source.shortName].some((other) => !!other && normal(other) === normal(name)))
      const resolve = async () => {
        const found = { ...source }
        const apply = (candidate?: FixtureType, provenance = '') => candidate && mergeMissingFixtureSpecs(found, candidate, provenance)
        apply(files.find((f) => (source.gdtfGuid && normal(f.gdtfGuid) === normal(source.gdtfGuid)) || exact(f.manufacturer, f.name, f.shortName)), 'Local GDTF')
        if (needs(found) && signedIn) {
          try {
            const entries: ShareEntry[] = source.gdtfRid ? [] : await (list.current ??= window.api.gdtfList().then((result) => result.list ?? []).catch(() => []))
            const match = entries.find((f) => source.gdtfGuid ? normal(f.uuid) === normal(source.gdtfGuid) : exact(f.manufacturer, f.fixture, f.longName))
            const rid = source.gdtfRid ?? match?.rid
            if (rid) {
              const data = await window.api.gdtfDownload(rid, source.manufacturer + '@' + source.name)
              const gdtf = await parseGdtf(data.data, data.path, 'gdtf-share')
              if ((source.gdtfGuid && normal(gdtf.gdtfGuid) === normal(source.gdtfGuid)) || exact(gdtf.manufacturer, gdtf.name, gdtf.shortName))
                apply(gdtf, 'GDTF Share #' + rid)
            }
          } catch { /* Use the local catalogue when Share is unavailable. */ }
        }
        if (needs(found)) apply(catalogue.get(key(source.manufacturer, source.name)) ??
          catalogue.get(key(source.manufacturer, source.shortName ?? '')), 'Built-in catalogue (indicative)')
        if (found.powerW === source.powerW && found.weightKg === source.weightKg && found.weightEstimated === source.weightEstimated) return
        const state = useStore.getState()
        const current = state.project.fixtureTypes[id]
        if (!current || current.name !== source.name || current.manufacturer !== source.manufacturer ||
          !state.project.objects.some((o) => o.kind === 'fixture' && o.typeId === id)) return
        state.commit((project) => {
          const fixture = project.fixtureTypes[id]
          if (!fixture.powerW && found.autoPowerSource) { fixture.powerW = found.powerW; fixture.autoPowerSource = found.autoPowerSource }
          if ((!fixture.weightKg || fixture.weightEstimated) && found.autoWeightSource) {
            fixture.weightKg = found.weightKg; fixture.weightEstimated = false; fixture.autoWeightSource = found.autoWeightSource
          }
        })
        useStore.getState().setStatus('Filled missing fixture specs for ' + current.name)
      }
      queue.current = queue.current.then(resolve).finally(() => active.current.delete(id)).catch(() => {})
    }
  }, [objects, profiles, files, signedIn])
}
