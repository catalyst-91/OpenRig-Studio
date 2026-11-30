import type { BoxObj, FixtureObj, Project, SceneObj, TrussObj } from '../lib/types'
import { analyse, stationOnTruss, trussEnds } from './analysis'
import { cableRun, type CableRoute, type RoutePoint } from './production'
import { footprintOf } from './patchcheck'
import { planPower } from './power'
import { stageBoxFor } from '../library/db/stageBoxes'

export interface StageIo { modelId: string; outputs?: number }
export interface AmpRack { channels: number; labels?: string[] }
export interface AudioOut {
  sourceId: string; out: number; rackId: string; channel: number; label?: string; batch?: string
}
type Anchor = Pick<SceneObj, 'id' | 'name' | 'pos'>
export type CableMode = 'truss' | 'universe' | 'power' | 'amp-side' | 'signals'
export interface AutoCableOptions {
  mode: CableMode; sourceId: string; trussId: string; universe: number; distro: string;
  side: 'all' | 'negative' | 'positive'; firstOut: number; slackM: number; limitM: number
}
export const audioOutputCount = (o: BoxObj) => Math.min(128, Math.max(0, Math.floor(o.stageIo?.outputs ?? stageBoxFor(o.stageIo?.modelId ?? '')?.outputs ?? 0) || 0))
export const rackChannels = (o: BoxObj) => Math.min(128, Math.max(0, Math.floor(o.ampRack?.channels ?? 0) || 0))
export const amplifiers = (p: Project) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && !!o.ampRack)
export const audioSources = (p: Project) => p.objects.filter((o): o is BoxObj => o.kind === 'box' && !!o.stageIo)
export const ampChannelName = (rack: BoxObj, channel: number) => rack.ampRack?.labels?.[channel - 1]?.trim() || 'Input ' + channel
const point = (item: Anchor, trussEnd?: 0 | 1): RoutePoint => ({ objectId: item.id, pos: item.pos, trussEnd })
const distance = (a: Anchor, b: Anchor) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z)
const inputKey = (rackId: string, channel: number) => JSON.stringify([rackId, channel])
const outputKey = (sourceId: string, out: number) => JSON.stringify([sourceId, out])
const samePoint = (a: RoutePoint, b: RoutePoint) => a.objectId && a.objectId === b.objectId && a.trussEnd === b.trussEnd
const edgeKey = (type: CableRoute['type'], a: string, b: string) => JSON.stringify([type, a, b])

export function setAudioOut(p: Project, entry: AudioOut) {
  const source = audioSources(p).find((o) => o.id === entry.sourceId)
  const rack = amplifiers(p).find((o) => o.id === entry.rackId)
  if (!source || !rack || source.id === rack.id || !Number.isInteger(entry.out) || entry.out < 1 || entry.out > audioOutputCount(source) ||
      !Number.isInteger(entry.channel) || entry.channel < 1 || entry.channel > rackChannels(rack))
    throw new Error('Choose an available output and a valid amplifier input.')
  const production = p.production ??= {}
  const outs = production.audioOuts ?? []
  if (outs.some((row) => (row.sourceId !== entry.sourceId || row.out !== entry.out) && row.rackId === entry.rackId && row.channel === entry.channel))
    throw new Error('That amplifier input is already patched to another output.')
  const previous = outs.find((row) => row.sourceId === entry.sourceId && row.out === entry.out)
  production.audioOuts = [...outs.filter((row) => row.sourceId !== entry.sourceId || row.out !== entry.out), entry]
  if (previous?.rackId !== entry.rackId || previous.channel !== entry.channel)
    production.routes = production.routes?.filter((route) => route.autoCable?.audioOutput !== outputKey(entry.sourceId, entry.out))
}

export function clearAudioOut(p: Project, sourceId: string, out: number) {
  const production = p.production
  if (!production) return
  production.audioOuts = production.audioOuts?.filter((row) => row.sourceId !== sourceId || row.out !== out)
  production.routes = production.routes?.filter((route) => route.autoCable?.audioOutput !== outputKey(sourceId, out))
}

export function cableDraft(p: Project, options: AutoCableOptions, uid: () => string) {
  const { mode, trussId, universe, distro, side, sourceId } = options
  const source = p.objects.find((o) => o.id === sourceId && o.kind !== 'focus')
  if (!source && mode !== 'signals') throw new Error('Place or choose a source object for the cables.')
  if (![options.slackM, options.limitM].every((n) => Number.isFinite(n) && n >= 0)) throw new Error('Enter valid slack and length limits.')
  const batch = JSON.stringify([mode, sourceId, mode === 'truss' ? trussId : mode === 'universe' ? universe : mode === 'power' ? distro : mode === 'amp-side' ? side : ''])
  const saved = p.production?.routes ?? []
  const replacing = new Set(saved.filter((route) => route.autoCable?.batch === batch && !route.autoCable.retained).map((route) => route.id))
  const previousByKey = new Map(saved.flatMap((route) => replacing.has(route.id) && route.autoCable ? [[route.autoCable.key, route] as const] : []))
  const prior = saved.filter((route) => !replacing.has(route.id))
  const priorOuts = p.production?.audioOuts ?? []
  let generatedOuts: AudioOut[] = []
  const routes: CableRoute[] = []
  const warnings: string[] = []
  const endpoints = new Set(prior.flatMap((route) => {
    const from = route.points[0]?.objectId, to = route.points.at(-1)?.objectId
    return from && to && !route.autoCable ? [edgeKey(route.type, from, to)] : []
  }))
  const known = new Set(prior.flatMap((route) => route.autoCable ? [route.autoCable.key] : []))
  const manualDmxTargets = new Set(prior.flatMap((route) => {
    const target = route.points.at(-1)?.objectId
    return route.type === 'dmx' && target ? [target] : []
  }))
  const numbers = new Set(saved.map((route) => route.name))
  let serial = 1
  const add = (type: CableRoute['type'], spec: string, a: Anchor, b: Anchor, key: string, via: RoutePoint[] = [], fromLabel = a.name, toLabel = b.name, audioOutput?: string) => {
    if (a.id === b.id || known.has(key)) return
    if (endpoints.has(edgeKey(type, a.id, b.id))) {
      warnings.push(fromLabel + ' → ' + toLabel + ': a manual route already covers these objects. Check the port labels.')
      return
    }
    const old = previousByKey.get(key)
    while (numbers.has('AC' + serial)) serial++
    const name = old?.name ?? 'AC' + serial++
    const points = [point(a), ...via, point(b)].filter((pt, i, list) => i === 0 || !samePoint(pt, list[i - 1]))
    routes.push({ id: old?.id ?? uid(), name, type, spec, from: fromLabel, to: toLabel, points,
      slackM: options.slackM, limitM: options.limitM || undefined, quantity: 1, autoCable: { batch, key, audioOutput } })
    numbers.add(name); known.add(key)
  }
  if (mode === 'truss' || mode === 'universe') {
    const truss = p.objects.find((o): o is TrussObj => o.kind === 'truss' && o.id === trussId)
    if (mode === 'truss' && !truss) throw new Error('Choose a truss.')
    if (mode === 'universe' && (!Number.isInteger(universe) || universe < 1)) throw new Error('Enter a valid universe.')
    const attached = mode === 'truss' ? analyse(p).attached : {}
    const fixtures = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture' &&
      (mode === 'truss' ? (o.trussMount?.trussId ?? attached[o.id]) === trussId : o.universe === universe))
    if (!fixtures.length) warnings.push(mode === 'truss' ? 'There are no fixtures mounted to this truss.' : 'There are no fixtures assigned to this universe.')
    const invalid = new Set<string>()
    const slots = new Map<string, string>()
    for (const f of p.objects) if (f.kind === 'fixture' && f.address > 0 && f.universe > 0) {
      const last = f.address + footprintOf(p, f) - 1
      if (!Number.isInteger(f.address) || !Number.isInteger(f.universe) || last > 512) { invalid.add(f.id); continue }
      for (let channel = f.address; channel <= last; channel++) {
        const key = f.universe + ':' + channel
        const assigned = slots.get(key)
        if (assigned) { invalid.add(assigned); invalid.add(f.id) }
        slots.set(key, f.id)
      }
    }
    const byUniverse = new Map<number, FixtureObj[]>()
    for (const f of fixtures) {
      if (!Number.isInteger(f.address) || f.address < 1 || !Number.isInteger(f.universe) || f.universe < 1 || invalid.has(f.id)) { warnings.push('Fixture ' + f.fid + ' · ' + f.name + ': patch is missing, overlaps or falls outside its universe.'); continue }
      if (known.has('dmx-in:' + f.id) || manualDmxTargets.has(f.id)) {
        warnings.push('Fixture ' + f.fid + ' · ' + f.name + ': an existing incoming DMX route was kept. Review its chain before linking the new runs.')
        continue
      }
      byUniverse.set(f.universe, [...(byUniverse.get(f.universe) ?? []), f])
    }
    for (const [u, list] of [...byUniverse].sort(([a], [b]) => a - b)) {
      const origin = source!
      const ends = truss && truss.piece !== 'ring' ? trussEnds(truss) : undefined
      const end = ends && distance(origin, { ...truss!, pos: ends[0] }) <= distance(origin, { ...truss!, pos: ends[1] }) ? 0 : 1
      let previous: Anchor = origin
      const pending = [...list]
      while (pending.length) {
        if (mode === 'truss' && ends) pending.sort((a, b) => (stationOnTruss(truss!, a.pos).s - stationOnTruss(truss!, b.pos).s) * (end === 0 ? 1 : -1))
        else pending.sort((a, b) => distance(previous, a) - distance(previous, b) || a.address - b.address)
        const next = pending.shift()!
        const via = previous.id === origin.id && ends ? [point(truss!, end)] : []
        add('dmx', 'DMX · universe ' + u, previous, next, 'dmx-in:' + next.id, via,
          previous.name + (previous.id === origin.id ? ' · U' + u + ' out' : ' · DMX out'), next.name + ' · DMX in')
        previous = next
      }
    }
    if (byUniverse.size > 1) warnings.push('Provide a separate source output for each universe shown.')
    if (prior.some((route) => route.type === 'dmx' && route.points[0]?.objectId === sourceId &&
      [...byUniverse.keys()].some((u) => route.spec === 'DMX · universe ' + u)))
      warnings.push('This source already has a run for a proposed universe. Confirm a separate splitter output for each branch.')
    if (byUniverse.size) warnings.push('Review the proposed DMX chains for the equipment’s splitter and termination requirements.')
  } else if (mode === 'power') {
    const supply = planPower(p).distros.find((d) => d.name === distro)
    if (!supply) throw new Error('Generate the power plan and choose a distro.')
    for (const circuit of supply.circuits) {
      for (const [index, load] of circuit.loads.entries()) {
        const target = !load.planOnly && p.objects.find((o) => o.id === load.id)
        if (!target) { warnings.push(load.name + ': place this load in the drawing to route a cable.'); continue }
        add('power', 'Power · ' + circuit.id + ' ' + circuit.phase, source!, target,
          'power:' + circuit.id + ':' + target.id + ':' + index, [], source!.name + ' · outlet ' + circuit.outlet, load.name)
      }
      if (circuit.loads.length > 1) warnings.push(circuit.id + ': multiple loads share this planned outlet. Confirm the distribution or link-through hardware before using the individual cable routes.')
    }
  } else if (mode === 'signals') {
    for (const link of p.preview?.signals ?? []) {
      const from = p.objects.find((o) => o.id === link.from)
      const to = p.objects.find((o) => o.id === link.to)
      if (!from || !to) { warnings.push(link.kind + ': a signal endpoint is missing.'); continue }
      const label = link.kind.toLowerCase()
      const type = /dmx/.test(label) ? 'dmx' : /dante|ethernet|network|aes50|slink|dsnake|cat[56]|^dx$|^gx$/.test(label) ? 'network'
        : /fibre|fiber/.test(label) ? 'fibre' : /audio|xlr|analogue|analog/.test(label) ? 'audio' : 'custom'
      add(type, link.kind + (link.backup ? ' · backup' : ''), from, to, 'signal:' + link.id, [], from.name + ' · ' + link.output, to.name + ' · ' + link.input)
    }
  } else {
    const output = audioSources(p).find((item) => item.id === sourceId)
    if (!output) throw new Error('Choose a stagebox or console output device.')
    const racks = amplifiers(p).filter((rack) => side === 'all' || (side === 'negative' ? rack.pos.x < 0 : rack.pos.x >= 0))
      .sort((a, b) => distance(output, a) - distance(output, b) || a.name.localeCompare(b.name))
    const outLimit = audioOutputCount(output)
    const firstOut = options.firstOut
    if (!Number.isInteger(firstOut) || firstOut < 1 || firstOut > outLimit) throw new Error('Choose a first output on the selected device.')
    if (!racks.length) warnings.push('There are no amplifier racks on this side. Place a rack and enter its input channel count.')
    const retainedOuts = priorOuts.filter((row) => row.batch !== batch || prior.some((route) => route.autoCable?.retained && route.autoCable.audioOutput === outputKey(row.sourceId, row.out)))
    const inputs = new Set(retainedOuts.map((row) => inputKey(row.rackId, row.channel)))
    const claimed = new Set(retainedOuts.filter((row) => row.sourceId === sourceId).map((row) => row.out))
    let out = firstOut
    for (const rack of racks) for (let channel = 1; channel <= rackChannels(rack); channel++) {
      if (inputs.has(inputKey(rack.id, channel))) continue
      while (claimed.has(out)) out++
      if (out > outLimit) {
        warnings.push(rack.name + ' · ' + ampChannelName(rack, channel) + ': no free output on ' + output.name + '.')
        continue
      }
      const port = outputKey(sourceId, out)
      add('audio', 'Balanced line-level XLR', output, rack, 'amp:' + inputKey(rack.id, channel), [],
        output.name + ' · out ' + out, rack.name + ' · ' + ampChannelName(rack, channel), port)
      generatedOuts.push({ sourceId, out, rackId: rack.id, channel, batch })
      out++
    }
    for (const row of retainedOuts.filter((item) => item.sourceId === sourceId && racks.some((rack) => rack.id === item.rackId))) {
      const rack = racks.find((r) => r.id === row.rackId)!
      if (row.out > outLimit || row.channel > rackChannels(rack)) { warnings.push('Existing patch out ' + row.out + ' is outside the selected I/O configuration.'); continue }
      const port = outputKey(sourceId, row.out)
      add('audio', 'Balanced line-level XLR', output, rack, 'amp:' + inputKey(rack.id, row.channel), [],
        output.name + ' · out ' + row.out, rack.name + ' · ' + ampChannelName(rack, row.channel), port)
    }
    generatedOuts = [...retainedOuts, ...generatedOuts]
  }
  for (const route of routes) {
    const run = cableRun(p, route)
    if (run.overLimit) warnings.push(route.name + ': route exceeds its configured length limit.')
    else if (!run.enoughPoints || !run.stockM) warnings.push(route.name + ': verify endpoints and stock length.')
  }
  return { routes, warnings: [...new Set(warnings)], replacing: [...replacing], audioOuts: mode === 'amp-side' ? generatedOuts : undefined }
}
