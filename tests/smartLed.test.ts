import { describe, expect, it } from 'vitest'
import { newProject, makeBox } from '../src/renderer/src/lib/store'
import { LED_PANELS } from '../src/renderer/src/library/power'
import { TRUSS_TYPES } from '../src/renderer/src/library/builtin'
import { smartLedDraft, deckRegion } from '../src/renderer/src/engine/smartLed'
import { ledGrid } from '../src/renderer/src/engine/led'
const panel=LED_PANELS.find(p=>p.w===.5&&p.h===.5&&p.type!=='floor')!
describe('Smart LED Creation in the native editor',()=>{
  it('adds creative wall proposals in an offset, rotated stage coordinate frame without changing the project',()=>{
    const p=newProject()
    const deck=makeBox('Stage',{x:10,y:20,z:.5},{x:8,y:6,z:1})
    deck.rot.z=90
    p.objects.push(deck)
    const before=structuredClone(p)
    let i=0
    const result=smartLedDraft(p,{region:deckRegion(deck,6),inventory:[{panelId:panel.id,quantity:24,maxRows:4}],creative:true,style:'wings'},LED_PANELS,TRUSS_TYPES,()=>`wall-${++i}`)
    expect(p).toEqual(before)
    expect(result.walls).toHaveLength(2)
    expect(result.walls.map(o=>o.rot.z)).toEqual([105,75])
    expect(result.walls.every(o=>o.pos.x>7&&o.pos.x<10&&o.pos.y>16&&o.pos.y<24)).toBe(true)
    expect(result.walls.reduce((n,o)=>{const g=ledGrid(o);return n+g.cols*g.rows},0)).toBeLessThanOrEqual(24)
  })
  it('avoids an existing scenic obstacle instead of replacing it',()=>{
    const p=newProject()
    const deck=makeBox('Stage',{x:0,y:0,z:.5},{x:8,y:6,z:1})
    p.objects.push(deck,makeBox('Existing scenery',{x:0,y:2.5,z:2.5},{x:8,y:1,z:3},'set'))
    const before=structuredClone(p)
    const result=smartLedDraft(p,{region:deckRegion(deck,6),inventory:[{panelId:panel.id,quantity:24,maxRows:4}],creative:false,style:'portal'},LED_PANELS,TRUSS_TYPES,()=> 'proposal')
    expect(p).toEqual(before)
    expect(result.walls).toHaveLength(1)
    expect(result.walls[0].pos.y).toBeLessThan(2)
  })
})
