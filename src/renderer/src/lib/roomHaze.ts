import { create } from 'zustand'

/** Transient preview state, shared by the viewports. */
export const useRoomHaze = create<{ density: number; reset: number; projectEpoch: number }>(() => ({ density: 0, reset: 0, projectEpoch: 0 }))
export const clearRoomHaze = () => useRoomHaze.setState((state) => ({ density: 0, reset: state.reset + 1 }))
export const resetRoomHaze = () => useRoomHaze.setState((state) => ({ density: 0, reset: state.reset + 1, projectEpoch: state.projectEpoch + 1 }))
