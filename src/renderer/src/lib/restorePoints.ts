import { uid } from './store'
import type { Project } from './types'

export interface RestorePoint { id: string; label: string; at: string; project: Project }
const key = 'project-restore-points'
let writes: Promise<unknown> = Promise.resolve()

export async function readRestorePoints(): Promise<RestorePoint[]> {
  const value = await window.api.libLoad(key)
  return Array.isArray(value) ? value : []
}

export function saveRestorePoint(project: Project, label: string): Promise<RestorePoint[]> {
  const snapshot = { id: uid(), label, at: new Date().toISOString(), project: structuredClone(project) }
  const pending = writes.then(async () => {
    const records = [snapshot, ...await readRestorePoints()].slice(0, 5)
    await window.api.libSave(key, records)
    return records
  })
  writes = pending.catch(() => {})
  return pending
}
