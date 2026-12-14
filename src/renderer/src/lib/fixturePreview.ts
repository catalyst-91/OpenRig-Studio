import { create } from 'zustand'

export interface FixturePreview {
  id: string
  sweep?: boolean
  pixel?: number
}

/** Viewport-only overrides. They never write to the show or to DMX output. */
export const useFixturePreview = create<{ active?: FixturePreview }>(() => ({}))
