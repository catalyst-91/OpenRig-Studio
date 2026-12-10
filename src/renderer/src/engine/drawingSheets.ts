import type { PlotKind } from '../export/plot'
import type { PageId } from '../export/pdf'
import type { Project } from '../lib/types'

export interface SheetItem {
  id: string; kind: 'view' | 'note' | 'dimension' | 'callout' | 'worksheet' | 'position'; x: number; y: number; w: number; h: number
  plot?: PlotKind; legend?: boolean; labels?: boolean; title?: string; text?: string; from?: string; to?: string
  detail?: string[]
  /** printed scale 1:N; without one the view is fitted to its frame */
  scale?: number
  areaId?: string
  sectionId?: string
  /** elevations seen from the other side */
  flip?: boolean
  centre?: { x: number; y: number }
  /** the view keeps its own layers and classes instead of following the 3D view */
  ownVisibility?: boolean
  hideLayers?: string[]
  hideClasses?: import('./classes').ClassId[]
  references?: boolean
  referenceIds?: string[]
  sectionMarks?: boolean
  marks?: import('./viewports').ViewMark[]
  /** label legends that replace the standard labels in this view */
  legendIds?: string[]
  worksheetId?: string
  /** shop drawing: the truss it flattens, only that truss, and its station list */
  trussId?: string
  single?: boolean
  schedule?: boolean
  /** the table this one carries on from */
  continues?: string
}
export interface DrawingSheet { id: string; name: string; items: SheetItem[] }
export interface DraftingData {
  sheets?: DrawingSheet[]
  /** paper the printed scales are for */
  paper?: import('./viewports').Paper
  areas?: import('./viewports').DrawingArea[]
  sections?: import('./viewports').SectionCut[]
  symbols?: import('./symbols').SymbolDef[]
  worksheets?: import('./worksheets').Worksheet[]
  legends?: import('./worksheets').LabelLegend[]
  seating?: import('./drafting').SeatingLayout[]
  defaultPages?: PageId[]
  preferredTypes?: string[]
  template?: string
}

export const SHEET_SIZE = { w: 1000, h: 610 }
export const sheetPresets = [
  { name: 'Plan, elevation and detail', items: [
    { id: 'plan', kind: 'view', plot: 'rigging', x: 10, y: 10, w: 645, h: 580, title: 'Rigging plan', labels: true },
    { id: 'elevation', kind: 'view', plot: 'front', x: 665, y: 10, w: 325, h: 280, title: 'Front elevation', labels: true },
    { id: 'detail', kind: 'view', plot: 'side', x: 665, y: 300, w: 325, h: 290, title: 'Side detail', labels: true }
  ] }
] satisfies Omit<DrawingSheet, 'id'>[]

export function drawingDimension(project: Project, item: SheetItem) {
  const a = project.objects.find((o) => o.id === item.from)
  const b = project.objects.find((o) => o.id === item.to)
  if (!a || !b) return item.text || 'Select two reference objects'
  const distance = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z)
  return a.name + ' → ' + b.name + ' · ' + Math.round(distance * 1000) + ' mm'
}
