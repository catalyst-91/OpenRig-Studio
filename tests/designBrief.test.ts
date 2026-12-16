import { describe,it,expect } from 'vitest'
import { interpretBrief } from '../src/renderer/src/engine/designBrief'
describe('offline compositional production brief',()=>{
  it('extracts metric dimensions, creative intent, mount request and sub layout from natural prose',()=>{
    const r=interpretBrief('Outdoor festival; room 20 x 30 x 7 m; stage 8 x 6 x 1.5 m; fly the PA and use centre subs and make LED into a layered depth design; 48 guests')
    expect(r.input).toMatchObject({environment:'outdoor',width:20,depth:30,height:7,stageWidth:8,stageDepth:6,stageHeight:1.5,guests:48,creativeLed:true,ledStyle:'depth'})
    expect(r.options).toMatchObject({style:'festival',audio:true,paMount:'flown',subLayout:'centre',ledConcept:'depth'})
    expect(r.input.speakers).toBeUndefined()
    expect(r.understood.length).toBeGreaterThan(4)
  })
  it('does not convert negated or unknown rigging instructions into unsafe actions',()=>{
    expect(interpretBrief("don't fly the PA").options.paMount).toBe('ground')
    const r=interpretBrief('install an unverified roof; levitate a speaker with magic')
    expect(r.understood).toHaveLength(0)
    expect(r.unhandled).toHaveLength(2)
  })
})
