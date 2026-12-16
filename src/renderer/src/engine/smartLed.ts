// Reuse the offline cabinet-layout engine in an existing native editor project.
// The placement region can follow an offset/rotated stage or be drawn from manual dimensions.
import type { BoxObj, Project, SceneObj, TrussType, Vec3 } from '../lib/types'
import type { LedPanel } from '../library/db/led'
import { defaultDesign, generateDesign, type LedCreativeStyle, type LedInventory } from './autoDesign'

export interface LedRegion { x:number; y:number; z:number; width:number; depth:number; angle:number; ceiling:number }
export interface SmartLedOptions { region:LedRegion; inventory:LedInventory[]; creative:boolean; style:LedCreativeStyle }
export interface SmartLedResult { walls:BoxObj[]; warnings:string[] }
export function deckRegion(deck: BoxObj, ceiling = Math.max(6, deck.pos.z+deck.size.z/2+4)): LedRegion {
  return {x:deck.pos.x,y:deck.pos.y,z:deck.pos.z+deck.size.z/2,width:deck.size.x,depth:deck.size.y,angle:deck.rot.z,ceiling}
}
const isWall=(o:SceneObj):o is BoxObj=>o.kind==='box'&&!!o.led
export function smartLedDraft(project:Project, options:SmartLedOptions, panels:LedPanel[], trusses:TrussType[], id:()=>string):SmartLedResult{
  const {region:r}=options
  if(![r.x,r.y,r.z,r.width,r.depth,r.angle,r.ceiling].every(Number.isFinite)||r.width<.8||r.depth<1||r.z<0||r.ceiling<=r.z||r.width>100||r.depth>100)throw new Error('Enter a valid placement area and clear height.')
  const a=r.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  const local=(p:Vec3):Vec3=>({x:(p.x-r.x)*c+(p.y-r.y)*s,y:-(p.x-r.x)*s+(p.y-r.y)*c,z:p.z})
  const world=(p:Vec3):Vec3=>({x:r.x+p.x*c-p.y*s,y:r.y+p.x*s+p.y*c,z:p.z})
  const seed=structuredClone(project)
  delete seed.autoDesign
  // First deck is the selected placement area, purely in the planning copy.
  const deck:BoxObj={id:'smart-led-planning-region',name:'Planning region',layer:'Stage',kind:'box',role:'deck',pos:{x:0,y:0,z:r.z/2},rot:{x:0,y:0,z:0},size:{x:r.width,y:r.depth,z:r.z},color:'#444',weightKg:0}
  seed.objects=[deck,...seed.objects.map(o=>({...o,id:'existing-'+o.id,pos:local(o.pos),rot:{...o.rot,z:o.rot.z-r.angle}}))]
  const d={...defaultDesign(),structure:'house' as const,width:r.width+2,depth:r.depth+2,height:r.ceiling,stageWidth:r.width,stageDepth:r.depth,stageHeight:r.z,spanWidth:r.width,spanDepth:r.depth,trim:Math.min(r.ceiling,r.z+.1),ledInventory:options.inventory,creativeLed:options.creative,ledStyle:options.style}
  const result=generateDesign(seed,d,{trusses,fixtures:[],speakers:[],ledPanels:panels},'led')
  const walls:BoxObj[]=[],warnings=[...(result.autoDesign?.warnings??[])].filter(w=>!w.includes('retained or manually added LED walls exceed entered stock'))
  // Conservative axis-aligned envelopes in area-local coordinates, including existing LED
  // and scenic boxes. Native collision/sightline checks run on the full proposed project later.
  const extents=(o:BoxObj)=>{const q=o.rot.z*Math.PI/180;return {x:Math.abs(Math.cos(q))*o.size.x/2+Math.abs(Math.sin(q))*o.size.y/2,y:Math.abs(Math.sin(q))*o.size.x/2+Math.abs(Math.cos(q))*o.size.y/2}}
  const overlaps=(a:BoxObj,b:BoxObj)=>{
    const A=extents(a),B=extents(b)
    return Math.abs(a.pos.x-b.pos.x)<A.x+B.x+.05&&Math.abs(a.pos.y-b.pos.y)<A.y+B.y+.05&&Math.abs(a.pos.z-b.pos.z)<(a.size.z+b.size.z)/2-.01
  }
  const obstacles=seed.objects.filter((o):o is BoxObj=>o.kind==='box'&&o.role!=='deck'&&o.id!=='smart-led-planning-region')
  const planned:BoxObj[]=[]
  for(const w of result.objects.filter(isWall).filter(o=>o.id.startsWith('auto-design-led-'))){
    let candidate:BoxObj|undefined
    for(const shift of [0,.25,.5,.75,1,1.5,2]){
      const trial={...w,pos:{...w.pos,y:w.pos.y-shift}}
      const e=extents(trial)
      if(Math.abs(trial.pos.x)+e.x>r.width/2||Math.abs(trial.pos.y)+e.y>r.depth/2)continue
      if([...obstacles,...planned].some(b=>overlaps(trial,b)))continue
      candidate=trial;break
    }
    if(!candidate){warnings.push(w.name+': no clear space around the existing objects. Wall left unplaced.');continue}
    planned.push(candidate)
    const newWall:BoxObj={...candidate,id:id(),pos:world(candidate.pos),rot:{...candidate.rot,z:candidate.rot.z+r.angle},media:{kind:'none',brightness:1}}
    walls.push(newWall)
  }
  return {walls,warnings:[...new Set(warnings)]}
}
