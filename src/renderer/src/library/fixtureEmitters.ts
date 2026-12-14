import { Matrix4, Vector3 } from 'three'
import type { FixtureType, Vec3 } from '../lib/types'

export interface FixtureEmitter {
  offset: Vec3
  direction?: Vec3
  radius?: number
  glowOnly?: boolean
}

export interface EmitterGeometry {
  fallback: FixtureEmitter[]
  modes: Record<string, FixtureEmitter[]>
}

export interface PixelChannel { attribute: string; offsets: number[] }
export type FixturePixels = { name: string; channels: PixelChannel[] }[]
type DmxChannel = { attribute: string; geometry: string; offsets: number[]; dmxBreak: string }
type Scope = { name: string; breaks: { id: string; offset: number }[] }
type Geometry = { Model?: string; Break?: { DMXBreak?: string; DMXOffset?: string } | { DMXBreak?: string; DMXOffset?: string }[]; Name?: string; Position?: string; Geometry?: unknown; BeamType?: string; BeamRadius?: string }
const geometricTags = new Set(['Geometry', 'Axis', 'Beam', 'GeometryReference', 'FilterBeam', 'FilterColor',
  'FilterGobo', 'FilterShaper', 'Support', 'Inventory', 'Structure', 'Magnet'])
const zero = { x: 0, y: 0, z: 0 }
const single: FixtureEmitter[] = [{ offset: zero }]
const vec = ({ x, y, z }: Vector3): Vec3 => ({ x, y, z })

export function linearEmitters(count: number, width: number): FixtureEmitter[] {
  return Array.from({ length: count }, (_, i) => ({
    offset: { x: ((i + .5) / count - .5) * width, y: 0, z: 0 },
    radius: width / count * .4,
  }))
}

export function isSurfBar(type?: FixtureType) {
  return !!type && [type.name, type.shortName].some((name) => /\bsurf?[-\s]*12\s*[x×]\s*60\b/i.test(name ?? ''))
}

export function fixtureEmitters(type: FixtureType | undefined, mode: string, cached?: EmitterGeometry) {
  const geometry = type?.emitterGeometry ?? cached
  const mapped = geometry && (geometry.modes[mode] ?? geometry.fallback)
  if (isSurfBar(type) && (!mapped || mapped.length < 12)) return surfEmitters
  return mapped && (mapped.length > 1 || mapped[0]?.glowOnly) ? mapped : single
}

const surfEmitters = linearEmitters(12, 1.04)

export function children(node: object) {
  return Object.entries(node).flatMap(([tag, value]) => geometricTags.has(tag)
    ? (Array.isArray(value) ? value : [value]).filter((item): item is Geometry => !!item && typeof item === 'object')
      .map((item) => ({ tag, item }))
    : [])
}

export function transform(position?: string) {
  const matrix = new Matrix4()
  const values = typeof position === 'string' ? position.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi)?.map(Number) : undefined
  return values?.length === 16 && values.every(Number.isFinite) ? matrix.fromArray(values).transpose() : matrix
}

/** Expand beam occurrences under each mode's root, including instantiated pixel geometries. */
export function readEmitterGeometry(geometries: object, modes: { name: string; root: string; channels?: DmxChannel[] }[]) {
  const roots = children(geometries)
  const byName = new Map(roots.map((entry) => [String(entry.item.Name ?? ''), entry]))
  const extract = (root: typeof roots[number]) => {
    const beams: (FixtureEmitter & { scopes: Scope[] })[] = []
    const visit = ({ tag, item }: typeof root, parent: Matrix4, chain: Set<Geometry>, depth: number, scopes: Scope[] = [], inherited: Scope['breaks'] = [], instance = false) => {
      if (chain.has(item) || depth > 40 || beams.length >= 1024) return
      const matrix = instance ? parent : parent.clone().multiply(transform(item.Position))
      const next = [...scopes, { name: String(item.Name ?? ''), breaks: inherited }]
      chain.add(item)
      if (tag === 'GeometryReference') {
        const target = byName.get(String(item.Geometry ?? ''))
        const breaks = (Array.isArray(item.Break) ? item.Break : item.Break ? [item.Break] : [])
          .map((entry) => ({ id: String(entry.DMXBreak ?? '1'), offset: Number(entry.DMXOffset ?? 1) - 1 }))
        if (target) visit(target, matrix, chain, depth + 1, next, breaks.length ? breaks : inherited, true)
      } else if (tag === 'Beam') {
        const radius = Number(item.BeamRadius)
        beams.push({
          scopes: next,
          offset: vec(new Vector3().setFromMatrixPosition(matrix)),
          direction: vec(new Vector3(0, 0, -1).transformDirection(matrix)),
          glowOnly: /^(none|glow)$/i.test(String(item.BeamType ?? '')) || undefined,
          radius: Number.isFinite(radius) && radius > 0 ? radius : undefined,
        })
      }
      for (const child of children(item)) visit(child, matrix, chain, depth + 1, next, inherited)
      chain.delete(item)
    }
    visit(root, new Matrix4(), new Set(), 0)
    if (beams.length < 2) return beams
    const centre = new Vector3()
    for (const { offset } of beams) centre.add(offset)
    centre.divideScalar(beams.length)
    return beams.map((beam) => ({ ...beam, offset: vec(new Vector3(beam.offset.x, beam.offset.y, beam.offset.z).sub(centre)) }))
  }
  const byRoot = new Map<string, ReturnType<typeof extract>>()
  for (const [name, root] of byName) byRoot.set(name, extract(root))
  const stripScopes = (beams: ReturnType<typeof extract>) => beams.map(({ scopes, ...beam }) => beam)
  const geometry: EmitterGeometry = {
    fallback: stripScopes(byRoot.values().next().value ?? []),
    modes: Object.fromEntries(modes.flatMap(({ name, root }) => byRoot.has(root) ? [[name, stripScopes(byRoot.get(root)!)]] : [])),
  }
  const bindings = modes.map(({ root, channels = [] }) => {
    const beams = byRoot.get(root) ?? byRoot.values().next().value ?? []
    const pixels: FixturePixels = beams.map(({ scopes }, i) => ({
      name: scopes.at(-2)?.name || scopes.at(-1)?.name || 'Pixel ' + (i + 1), channels: [],
    }))
    const shared: PixelChannel[] = []
    for (const channel of channels) {
      const matching = beams.flatMap(({ scopes }, index) => {
        const scope = [...scopes].reverse().find((entry) => entry.name === channel.geometry)
        if (!scope) return []
        const mapped = channel.dmxBreak === 'Overwrite' ? scope.breaks[0]
          : scope.breaks.find((entry) => entry.id === channel.dmxBreak)
        if (mapped ? mapped.id !== '1' || !Number.isInteger(mapped.offset) : channel.dmxBreak !== '1') return []
        return [{ index, offsets: channel.offsets.map((offset) => offset + (mapped?.offset ?? 0)) }]
      }).filter(({ offsets }) => offsets.every((offset) => offset >= 0 && offset < 512))
      const common = matching.length === beams.length && matching.every(({ offsets }) =>
        offsets.every((offset, i) => offset === matching[0]?.offsets[i]))
      if (!matching.length && channel.dmxBreak === '1') {
        // Profiles with no optics still use their ordinary fixture-level channels.
        if (!beams.length || !channel.geometry) shared.push(channel)
      } else if (common) shared.push({ attribute: channel.attribute, offsets: matching[0].offsets })
      else for (const { index, offsets } of matching) pixels[index].channels.push({ attribute: channel.attribute, offsets })
    }
    return { pixels: pixels.some((pixel) => pixel.channels.length) ? pixels : undefined, shared }
  })
  return { geometry, bindings }
}
