import type { Project } from '../lib/types'
import { crewTargets } from './production'

export const DEPARTMENTS = ['Venue', 'Rigging', 'Lighting', 'Audio', 'Video', 'Power', 'Production'] as const
export type Department = typeof DEPARTMENTS[number]
export interface LoadInTask {
  id: string
  title: string
  department: Department
  objectId?: string
  after: string[]
  done?: boolean
  state?: 'floor' | 'assembly' | 'flown'
  temporarySupports?: string
  beforeLift?: string
  /** duration with the given crew, minutes (timeline) */
  minutes?: number
  crew?: number
  /** pinned start, minutes from midnight of day 1 */
  pin?: number
  /** every object this task builds (truss group, fixtures on it) */
  objectIds?: string[]
  /** the task raises its truss to trim */
  lift?: boolean
}

function follows(tasks: LoadInTask[], root: string, dependency: string) {
  const stack = [root]
  const seen = new Set<string>()
  while (stack.length) {
    const id = stack.pop()!
    if (id === dependency) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(tasks.find((t) => t.id === id)?.after ?? []))
  }
  return false
}

export function addDependency(tasks: LoadInTask[], task: LoadInTask, dependency: string) {
  if (!tasks.some((t) => t.id === dependency) || task.after.includes(dependency) || follows(tasks, dependency, task.id)) return false
  task.after.push(dependency)
  if (!tasks.find((t) => t.id === dependency)?.done) setTaskDone(tasks, task.id, false)
  return true
}

export const waitingFor = (tasks: LoadInTask[], task: LoadInTask) => task.after.filter((id) => !tasks.find((t) => t.id === id)?.done)

export function setTaskDone(tasks: LoadInTask[], id: string, done: boolean) {
  const task = tasks.find((t) => t.id === id)
  if (!task || (done && waitingFor(tasks, task).length)) return false
  task.done = done
  if (!done) for (const dependent of tasks) {
    if (dependent.done && follows(tasks, dependent.id, id)) dependent.done = false
  }
  return true
}

export function starterTasks(project: Project, id: () => string): LoadInTask[] {
  const venue: LoadInTask = { id: id(), department: 'Venue', title: 'Confirm site access, work areas and house services', after: [] }
  const targets = crewTargets(project)
  const truss = targets.filter((o) => o.kind === 'truss').map((o): LoadInTask => ({
    id: id(), objectId: o.id, department: 'Rigging', title: 'Verify and install ' + o.name, after: [venue.id]
  }))
  const tasks = targets.filter((o) => o.kind !== 'truss').map((o): LoadInTask => {
    const supportId = o.kind === 'box' && o.led?.mount === 'flown'
      ? project.objects.find((obj) => obj.kind === 'truss' && obj.ledWallId === o.id)?.id : undefined
    const support = truss.find((t) => t.objectId === supportId)
    return { id: id(), objectId: o.id, department: o.kind === 'speaker' ? 'Audio' : 'Video',
      title: 'Install and check ' + o.name, after: [support?.id ?? venue.id] }
  })
  return [venue, ...truss, ...tasks]
}
