// Auto-optimise: pick a rendering tier from the machine's hardware, then adapt at runtime from frame rate.
import type { Tier } from '../lib/store'

export interface TierSettings {
  dpr: [number, number]
  antialias: boolean
  shadows: boolean
  shadowMap: number
  maxSpotLights: number // real light sources; other beams are drawn as cones only
  beamCones: boolean
  trussDetail: 'box' | 'chords' | 'full'
  segments: number
}

export const TIERS: Record<Tier, TierSettings> = {
  low: { dpr: [0.75, 1], antialias: false, shadows: false, shadowMap: 512, maxSpotLights: 0, beamCones: true, trussDetail: 'box', segments: 6 },
  medium: { dpr: [1, 1.25], antialias: true, shadows: false, shadowMap: 1024, maxSpotLights: 6, beamCones: true, trussDetail: 'chords', segments: 8 },
  high: { dpr: [1, 1.75], antialias: true, shadows: true, shadowMap: 2048, maxSpotLights: 12, beamCones: true, trussDetail: 'full', segments: 10 },
  ultra: { dpr: [1, 2], antialias: true, shadows: true, shadowMap: 4096, maxSpotLights: 24, beamCones: true, trussDetail: 'full', segments: 14 }
}
export const TIER_ORDER: Tier[] = ['low', 'medium', 'high', 'ultra']

export interface MachineProfile {
  cpuCores: number
  totalMemGB: number
  cpuModel: string
  gpuRenderer: string
  maxTexture: number
  score: number
  tier: Tier
  reasons: string[]
}

function webglInfo() {
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return { renderer: 'none', maxTexture: 0 }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
    return { renderer, maxTexture: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) }
  } catch {
    return { renderer: 'unknown', maxTexture: 4096 }
  }
}

export async function profileMachine(): Promise<MachineProfile> {
  const sys = await window.api.sysInfo().catch(() => null)
  const { renderer, maxTexture } = webglInfo()
  const cores = sys?.cpuCores ?? navigator.hardwareConcurrency ?? 4
  const mem = sys?.totalMemGB ?? 8
  const r = renderer.toLowerCase()
  const reasons: string[] = []
  let score = 0
  score += Math.min(cores, 16) * 1.5
  score += Math.min(mem, 64) / 2
  if (/apple m[1-9]/.test(r) || /apple gpu/.test(r)) {
    score += /max|ultra/.test(r) ? 30 : /pro/.test(r) ? 22 : 14
    reasons.push('Apple silicon GPU')
  } else if (/rtx|radeon rx [5-9]|rx 6|rx 7|rx 9|arc a7/.test(r)) {
    score += 30
    reasons.push('Discrete high-end GPU')
  } else if (/gtx|quadro|radeon pro|radeon rx/.test(r)) {
    score += 18
    reasons.push('Discrete GPU')
  } else if (/intel|uhd|iris|vega|swiftshader|llvmpipe|basic render/.test(r)) {
    score += /swiftshader|llvmpipe|basic render/.test(r) ? -20 : 4
    reasons.push(/swiftshader|llvmpipe|basic/.test(r) ? 'Software rendering only' : 'Integrated GPU')
  } else score += 8
  if (maxTexture < 8192) score -= 6
  reasons.push(`${cores} CPU threads, ${mem.toFixed(0)} GB RAM`)
  const tier: Tier = score >= 50 ? 'ultra' : score >= 34 ? 'high' : score >= 20 ? 'medium' : 'low'
  return { cpuCores: cores, totalMemGB: mem, cpuModel: sys?.cpuModel ?? '', gpuRenderer: renderer, maxTexture, score, tier, reasons }
}

export function stepTier(t: Tier, dir: 1 | -1): Tier {
  const i = TIER_ORDER.indexOf(t) + dir
  return TIER_ORDER[Math.max(0, Math.min(TIER_ORDER.length - 1, i))]
}
