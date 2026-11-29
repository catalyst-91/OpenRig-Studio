import { PROJECTORS, type Lens } from '../library/db/projectors'

export interface ProjectionConfig {
  model: string
  lens: string
  customName: string
  customLens: Lens
  widthPx: number
  heightPx: number
  columns: number
  rows: number
  overlapX: number
  overlapY: number
  distanceM: number
  rear: boolean
  surface?: 'front' | 'top'
  offsetX?: number
  offsetV?: number
  calibration?: boolean
  calibrationPattern?: 'grid' | 'crosshair' | 'blend'
  screenMount?: import('./projectionMount').ScreenMount
  alignment?: Record<number, ProjectorAlignment>
  plannedAlignment?: Record<number, ProjectorAlignment>
}

export const DEFAULT_PROJECTION: ProjectionConfig = {
  model: 'pt-rz120', lens: 'ET-DLE170', customName: 'Custom projector',
  customLens: { name: 'Custom lens', min: 1.2, max: 1.6 },
  widthPx: 1920, heightPx: 1080, columns: 1, rows: 1,
  overlapX: 15, overlapY: 15, distanceM: 11, rear: false
}

export function projectionPlan(width: number, height: number, cfg: ProjectionConfig) {
  const model = PROJECTORS.find((p) => p.id === cfg.model)
  const widthPx = model?.widthPx ?? cfg.widthPx
  const heightPx = model?.heightPx ?? cfg.heightPx
  const lenses = model?.lenses ?? [cfg.customLens]
  const selected = lenses.find((l) => l.name === cfg.lens) ?? lenses[0]
  const inputs = [width, height, widthPx, heightPx, cfg.distanceM, selected.min, selected.max]
  if (inputs.some((n) => !Number.isFinite(n) || n <= 0) || selected.min > selected.max) return undefined
  const gridSize = (count: number) => Number.isFinite(count) ? Math.max(1, Math.min(12, Math.round(count))) : 1
  const columns = gridSize(cfg.columns)
  const rows = gridSize(cfg.rows)
  const blend = (value: number, count: number) => count === 1 || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(49, value)) / 100
  const bx = blend(cfg.overlapX, columns)
  const by = blend(cfg.overlapY, rows)
  const gridW = columns - (columns - 1) * bx
  const gridH = rows - (rows - 1) * by
  const aspect = widthPx / heightPx
  // Cover the physical screen using native-aspect images, cropping the spill if needed.
  const tileW = Math.max(width / gridW, height / gridH * aspect)
  const tileH = tileW / aspect
  const coverageW = tileW * gridW
  const coverageH = tileH * gridH
  const pitchX = tileW * (1 - bx)
  const pitchY = tileH * (1 - by)
  const ratio = cfg.distanceM / tileW
  const fits = (l: Lens) => ratio >= l.min - 1e-9 && ratio <= l.max + 1e-9
  const tiles = Array.from({ length: columns * rows }, (_, i) => ({
    x: (i % columns - (columns - 1) / 2) * pitchX,
    z: ((rows - 1) / 2 - Math.floor(i / columns)) * pitchY
  }))
  return {
    name: model?.name ?? cfg.customName, source: model?.source, lenses, selected,
    fits: fits(selected), matching: lenses.filter(fits), ratio, tiles, tileW, tileH,
    columns, rows, widthPx, heightPx, coverageW, coverageH, pitchX, pitchY, overlapX: tileW * bx, overlapY: tileH * by,
    blendPxX: Math.round(widthPx * bx), blendPxY: Math.round(heightPx * by),
    rasterWidth: Math.round(widthPx * gridW), rasterHeight: Math.round(heightPx * gridH),
    near: tileW * selected.min, far: tileW * selected.max,
    minImageW: cfg.distanceM / selected.max, maxImageW: cfg.distanceM / selected.min
  }
}

export type ProjectionPlan = NonNullable<ReturnType<typeof projectionPlan>>

export function projectionSurface(size: { x: number; y: number; z: number }, config: ProjectionConfig) {
  const overhead = config.surface === 'top'
  const depth = overhead ? size.z : size.y
  const face = (config.rear && !config.surface ? 1 : -1) * depth / 2
  const lens = face + (face > 0 ? 1 : -1) * config.distanceM
  return {
    width: size.x, height: overhead ? size.y : size.z, overhead, face, lens,
    offsetX: config.offsetX ?? 0, offsetV: config.offsetV ?? 0
  }
}

export interface ProjectorAlignment {
  x?: number
  v?: number
  left?: number
  right?: number
  top?: number
  bottom?: number
}

export function projectorAlignment(config: Pick<ProjectionConfig, 'alignment'>, index: number) {
  const raw = config.alignment?.[index]
  const crop = (n?: number) => Number.isFinite(n) ? Math.max(0, Math.min(49, n!)) / 100 : 0
  const offset = (n?: number) => Number.isFinite(n) ? n! : 0
  return { x: offset(raw?.x), v: offset(raw?.v), left: crop(raw?.left), right: crop(raw?.right), top: crop(raw?.top), bottom: crop(raw?.bottom) }
}
