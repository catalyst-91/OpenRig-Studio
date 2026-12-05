import { useEffect, useState } from 'react'
import type { FixtureType } from '../lib/types'
import { parseGdtf } from '../library/gdtf'

const pending = new Map<string, Promise<FixtureType | undefined>>()

function readGeometry(path: string) {
  let read = pending.get(path)
  if (!read) {
    read = window.api.readFile(path).then((data: Uint8Array) => parseGdtf(data))
      .catch(() => undefined)
    pending.set(path, read)
    if (pending.size > 200) pending.delete(pending.keys().next().value!)
  }
  return read
}

/** Older project snapshots may only have the GDTF path. Read its optics without changing the project. */
export function useFixtureEmitterGeometry(types: Record<string, FixtureType>) {
  const [geometry, setGeometry] = useState<Record<string, FixtureType>>({})
  useEffect(() => {
    const paths = [...new Set(Object.values(types).flatMap((type) =>
      !type.emitterGeometry && type.gdtfPath ? [type.gdtfPath] : []))]
    let active = true
    void Promise.all(paths.map(async (path) => [path, await readGeometry(path)] as const)).then((entries) => {
      if (active) setGeometry(Object.fromEntries(entries.filter((entry): entry is [string, FixtureType] => !!entry[1])))
    })
    return () => { active = false }
  }, [types])
  return geometry
}

export function hydratedFixture(type: FixtureType | undefined, cache: Record<string, FixtureType>) {
  const loaded = type?.gdtfPath && cache[type.gdtfPath]
  if (!type || !loaded || type.emitterGeometry) return type
  return {
    ...type, emitterGeometry: loaded.emitterGeometry,
    modes: type.modes.map((mode) => {
      const parsed = loaded.modes.find((entry) => entry.name === mode.name)
      return parsed?.footprint === mode.footprint ? parsed : mode
    }),
  }
}
