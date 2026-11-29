import type { BoxObj, LedConfig, Project } from '../lib/types'
import { elecOf, ledBuild } from './led'
import { defaultProcessor, findProcessor } from '../library/db/led'
import { findLedPanel } from '../library/power'
import { planLedPorts } from './ledPorts'

export const ledSections = (project: Project) => project.objects.filter((o): o is BoxObj =>
  o.kind === 'box' && o.role === 'screen' && !!o.led)

export function sharedLedTiming(leader: BoxObj) {
  const cfg = leader.led!
  const proc = findProcessor(cfg.processorId) ?? defaultProcessor(findLedPanel(cfg.panelId).proc)
  return { processorId: proc.id, bitDepth: cfg.bitDepth ?? 8 as const, fps: cfg.fps ?? 60 }
}

export function ledCanvas(project: Project, sectionId: string) {
  const all = ledSections(project)
  const section = all.find((o) => o.id === sectionId)
  if (!section) return undefined
  const leader = section.led?.canvasLeader
    ? all.find((o) => o.id === section.led?.canvasLeader && !o.led?.canvasLeader) : section
  if (!leader?.led) return undefined
  const members = [leader, ...all.filter((o) => o.led?.canvasLeader === leader.id)]
  if (members.length < 2) return undefined
  const elec = elecOf(project.power)
  const base = ledBuild(leader, elec)!
  const proc = base.proc
  const hw = leader.led
  const conf: LedConfig = { ...hw, portMode: hw.canvasPortMode ?? 'auto', portRoutes: hw.canvasPortRoutes }
  const rows = members.map((o) => {
    const b = ledBuild({ ...o, led: { ...o.led!, processorId: proc.id, bitDepth: base.bitDepth, fps: base.fps } }, elec)!
    const rad = leader.rot.z * Math.PI / 180
    const deltaX = o.pos.x - leader.pos.x, deltaY = o.pos.y - leader.pos.y
    const x = deltaX * Math.cos(rad) + deltaY * Math.sin(rad)
    const depth = -deltaX * Math.sin(rad) + deltaY * Math.cos(rad)
    return { o, b, x, depth }
  })
  const warnings: string[] = []
  if (Math.abs(leader.rot.x) > .1 || Math.abs(leader.rot.y) > .1) warnings.push('Physical gap mapping uses upright screen sections. Verify the canvas in controller software for tilted walls.')
  const ppmX = base.resW / base.widthM, ppmZ = base.resH / base.heightM
  const startX = Math.min(...rows.map((r) => r.x - r.b.widthM / 2))
  const highZ = Math.max(...rows.map((r) => r.o.pos.z + r.b.heightM / 2))
  const mapping = rows.map(({ o, b, x, depth }) => {
    const compatiblePitch = Math.abs(b.resW / b.widthM / ppmX - 1) < .001 && Math.abs(b.resH / b.heightM / ppmZ - 1) < .001
    const aligned = Math.abs(depth) < .02 && Math.abs(o.rot.x - leader.rot.x) < .1 && Math.abs(o.rot.y - leader.rot.y) < .1 &&
      Math.abs(((o.rot.z - leader.rot.z + 540) % 360) - 180) < .1
    const manual = o.led?.receiverOrigin
    if (!aligned || (!compatiblePitch && !manual)) warnings.push(o.name + ': align screen faces and panel pixel pitches before using physical gaps as raster offsets.')
    const rotated = o.led?.receiverRotation === 90 || o.led?.receiverRotation === 270
    return { id: o.id, name: o.name, w: rotated ? b.resH : b.resW, h: rotated ? b.resW : b.resH,
      x: manual?.x ?? Math.round((x - b.widthM / 2 - startX) * ppmX),
      y: manual?.y ?? Math.round((highZ - o.pos.z - b.heightM / 2) * ppmZ) }
  })
  const gaps: { from: string; to: string; horizontal: number; vertical: number }[] = []
  for (let i = 0; i < mapping.length; i++) for (let j = i + 1; j < mapping.length; j++) {
    const a = mapping[i], b = mapping[j]
    const horizontal = Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w)
    const vertical = Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h)
    if (!horizontal && !vertical && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
      warnings.push(a.name + ' and ' + b.name + ' overlap in the shared raster.')
    }
    gaps.push({ from: a.name, to: b.name, horizontal, vertical })
  }
  const raster = { w: Math.max(...mapping.map((r) => r.x + r.w)), h: Math.max(...mapping.map((r) => r.y + r.h)) }
  if (proc.maxOutput && (raster.w > proc.maxOutput.w || raster.h > proc.maxOutput.h)) warnings.push('The shared raster exceeds the processor output dimensions.')

  const runs = rows.flatMap(({ o, b }) => b.dataRuns.map(({ run, pixels, over }) => ({
    ...run, id: o.id + ':' + run.id, name: o.name + ' / ' + run.name, pixels, over
  })))
  for (const r of runs.filter((run) => run.over)) warnings.push(r.name + ' exceeds the selected shared controller’s per-port limit.')
  const max = Math.max(1, Math.min(32, Math.round(hw.canvasProcessorCount ?? 1)))
  const ports = planLedPorts(conf, proc, runs, leader.name + ' shared canvas', max)
  warnings.push(...ports.warnings)
  const byPort = new Map(ports.outputs.map((port) => [port.id, port]))
  const total = new Map<number, number>()
  for (const r of runs) {
    const port = byPort.get(ports.routes[r.id]?.primary ?? '')
    if (port) total.set(port.processor, (total.get(port.processor) ?? 0) + r.pixels)
  }
  const rated = proc.maxPixels?.[base.bitDepth]
  if (rated) for (const [index, pixels] of total) {
    if (pixels > rated * Math.min(1, 60 / base.fps)) warnings.push('Processor ' + index + ' exceeds its combined pixel budget.')
  }
  return { leader, proc, mapping, gaps, raster, ports, runs, warnings, max }
}

export function ledCanvasIndex(project: Project) {
  const result = new Map<string, NonNullable<ReturnType<typeof ledCanvas>>>()
  const leaders = new Set(ledSections(project).flatMap((section) => section.led?.canvasLeader ? [section.led.canvasLeader] : []))
  for (const id of leaders) {
    const canvas = ledCanvas(project, id)
    if (canvas) for (const member of canvas.mapping) result.set(member.id, canvas)
  }
  return result
}
