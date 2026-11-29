import type { LedConfig, LedPortRoute, LedRun } from '../lib/types'
import { LED_EXTENDERS, type LedProcessor } from '../library/db/led'

export interface LedOutput {
  id: string
  label: string
  unit: string
  processor: number
}

export function planLedPorts(led: LedConfig, proc: LedProcessor, runs: LedRun[], name: string, maxProcessors = Infinity) {
  const warnings: string[] = []
  const outputs: LedOutput[] = []
  const expected = runs.filter((run) => run.cells.length)
  const required = expected.length * (led.redundant ? 2 : 1)
  const addPorts = (id: string, label: string, count: number, processor: number) => {
    for (let port = 1; port <= count; port++) outputs.push({ id: `${id}:${port}`, label: `${label} · ${port}`, unit: id, processor })
  }
  let processors = Math.max(1, Math.ceil(required / proc.ports))
  const extenders = led.extenders ?? []
  if (extenders.length) {
    let groupCount = 0
    let extraExtenders = 0
    const trunks = proc.extenderTrunks ?? 0
    for (const [index, group] of extenders.entries()) {
      const model = LED_EXTENDERS.find((item) => item.id === group.modelId)
      if (!model || model.family !== proc.family || !trunks) {
        warnings.push(`${name}: ${model?.name ?? 'Unknown extender'} has no supported uplink on ${proc.name}.`)
        continue
      }
      const quantity = Math.max(0, Math.min(32, Math.floor(group.quantity)))
      const count = Math.min(model.outputs, group.outputLimit ?? model.outputs, Math.floor(proc.ports / trunks))
      for (let unit = 1; unit <= quantity; unit++) {
        const processor = Math.floor(groupCount / trunks) + 1
        const trunk = groupCount % trunks + 1
        if (processor <= maxProcessors) addPorts(`${group.id}:${unit}`, `${model.name} ${index + 1}.${unit} · Proc ${processor}/link ${trunk}`, count, processor)
        else extraExtenders++
        groupCount++
      }
    }
    processors = Math.min(maxProcessors, Math.max(1, Math.ceil(groupCount / Math.max(1, trunks))))
    if (extraExtenders) warnings.push(`${name}: ${extraExtenders} extender(s) exceed the installed processor uplinks.`)
    if (required > outputs.length) warnings.push(`${name}: ${required} data outputs required, ${outputs.length} available through the selected extenders.`)
  } else {
    const physical = proc.extenderRequired ? 0 : proc.ports
    if (!physical && required) warnings.push(`${name}: ${proc.name} requires distribution hardware. Add a compatible extender.`)
    if (physical) {
      if (led.portMode === 'manual') {
        for (const route of Object.values(led.portRoutes ?? {})) {
          for (const id of [route.primary, route.secondary]) {
            const match = /^proc-(\d+):\d+$/.exec(id ?? '')
            if (match) processors = Math.max(processors, Math.min(128, Number(match[1])))
          }
        }
      }
      processors = Math.min(processors, maxProcessors)
      for (let i = 1; i <= processors; i++) addPorts(`proc-${i}`, `Processor ${i}`, physical, i)
    }
  }

  const byId = new Map(outputs.map((port) => [port.id, port]))
  const used = new Map<string, string>()
  const routes: Record<string, LedPortRoute> = {}
  if (led.portMode === 'manual') {
    for (const run of expected) {
      const route = led.portRoutes?.[run.id]
      routes[run.id] = { primary: route?.primary, secondary: led.redundant ? route?.secondary : undefined }
    }
  } else {
    // Allocate every primary first. A scarce backup must never displace a working primary.
    expected.forEach((run, index) => {
      const id = outputs[index]?.id
      routes[run.id] = { primary: id }
      if (id) used.set(id, run.id)
    })
    if (led.redundant) for (const run of expected) {
      const route = routes[run.id]
      if (!route.primary) continue
      const unit = byId.get(route.primary)?.unit
      const port = outputs.find((p) => p.unit !== unit && !used.has(p.id))
        ?? outputs.find((p) => !used.has(p.id))
      if (port) {
        route.secondary = port.id
        used.set(port.id, run.id)
      }
    }
  }

  used.clear()
  for (const run of expected) {
    const route = routes[run.id]
    for (const role of led.redundant ? ['primary', 'secondary'] as const : ['primary'] as const) {
      const id = route[role]
      const label = `${name} data ${run.name}`
      if (!id) warnings.push(`${label}: ${role} port is not connected.`)
      else if (!byId.has(id)) warnings.push(`${label}: assigned ${role} port ${id} is unavailable.`)
      else if (used.has(id)) warnings.push(`${label}: ${role} port ${byId.get(id)!.label} is already assigned to ${used.get(id)}.`)
      else used.set(id, run.name)
    }
    if (extenders.length && route.primary && route.secondary
      && byId.has(route.primary) && byId.get(route.primary)?.unit === byId.get(route.secondary)?.unit) {
      warnings.push(`${name} data ${run.name}: primary and secondary share an extender.`)
    }
  }
  return { outputs, routes, warnings, required, processors }
}
