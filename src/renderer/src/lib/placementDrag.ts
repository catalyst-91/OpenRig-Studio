import type { DragEvent } from 'react'
import type { useStore } from './store'
import type { FixtureType, SceneObj } from './types'

export type Placement = NonNullable<ReturnType<typeof useStore.getState>['placing']>
export const PLACEMENT_MIME = 'application/x-openrig-placement'
type PlacementPayload = { placement: Placement; fixture?: FixtureType } | { objects: SceneObj[] }
let payload: PlacementPayload | undefined

export function placementDrag(placement: Placement, fixture?: FixtureType) {
  return dragPayload(() => ({ placement, fixture }))
}

export function sceneryDrag(create: () => SceneObj[]) {
  return dragPayload(() => ({ objects: create() }))
}

function dragPayload(create: () => PlacementPayload) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      payload = create()
      event.dataTransfer.effectAllowed = 'copy'
      event.dataTransfer.setData(PLACEMENT_MIME, 'openrig')
    },
    onDragEnd: () => { payload = undefined }
  }
}

export function consumePlacement(data: DataTransfer | null) {
  if (data?.getData(PLACEMENT_MIME) !== 'openrig') return undefined
  const item = payload
  payload = undefined
  return item
}
