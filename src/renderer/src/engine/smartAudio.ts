// Offline acoustic placement concepts; no rigging capacity, DSP or field calibration inferred.
import type { Project, SpeakerArrayObj, SpeakerType, Vec3 } from '../lib/types'
import type { DesignInput } from './autoDesign'
import { defaultAudio, autoSplay } from './acoustics'
import { arrayGeometry } from './analysis'
import { findSpeaker } from '../library/builtin'
export type SubLayout='auto'|'centre'|'distributed'|'left-right'
export type PAMount='ground'|'flown'
export const subLayouts:Record<SubLayout,string>={auto:'Automatic • best estimated uniformity',centre:'Centre cluster',distributed:'Distributed across stage front','left-right':'Left / right'}
const v=(x:number,y:number,z:number):Vec3=>({x,y,z})
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x))
export function audienceFor(d:DesignInput,stageFront:number){
  const mx=Math.min(.6,d.width*.2),my=Math.min(.6,d.depth*.1)
  return {x0:-d.width/2+mx,x1:d.width/2-mx,y0:-d.depth/2+my,y1:Math.max(-d.depth/2+my+.05,stageFront-Math.min(1.4,(stageFront+d.depth/2)*.25))}
}
type Audience=ReturnType<typeof audienceFor>
const inside=(d:DesignInput,x:number,y:number,m:number)=>Math.abs(x)+m<=d.width/2&&Math.abs(y)+m<=d.depth/2&&!(d.roomShape==='L'&&x+m>d.width/2-d.notchWidth&&y-m< -d.depth/2+d.notchDepth)
const points=(a:Audience)=>Array.from({length:35},(_,i)=>v(a.x0+(a.x1-a.x0)*(i%7+.5)/7,a.y0+(a.y1-a.y0)*(Math.floor(i/7)+.5)/5,1.6))
const dbSpread=(sources:Vec3[],samples:Vec3[])=>{
  if(!sources.length||!samples.length)return Infinity
  const levels=samples.map(p=>10*Math.log10(sources.reduce((n,s)=>n+1/Math.max(1,(p.x-s.x)**2+(p.y-s.y)**2+(p.z-s.z)**2),0)))
  const avg=levels.reduce((a,b)=>a+b,0)/levels.length
  return Math.sqrt(levels.reduce((a,b)=>a+(b-avg)**2,0)/levels.length)
}
export function subCandidates(d:DesignInput,stageFront:number,n:number,w:number,depth:number,blocked:(p:Vec3)=>boolean,mode:SubLayout='auto'){
  const a=audienceFor(d,stageFront), samples=points(a).filter(p=>inside(d,p.x,p.y,0))
  const pitch=w+.18, edge=Math.min(d.width/2-w/2-.3,d.stageWidth/2-.2), y=stageFront-depth/2-.38
  const styles:Exclude<SubLayout,'auto'>[]=mode==='auto'?['centre','distributed','left-right']:[mode]
  const trials=styles.map(style=>{
    const out:Vec3[]=[]
    for(let i=0;i<n;i++){
      const offset=i-(n-1)/2, side=i%2===0?-1:1, index=Math.floor(i/2)
      const x=style==='centre'?offset*pitch:style==='distributed'?(n===1?0:-edge+2*edge*i/(n-1)):side*Math.max(pitch/2,edge-index*pitch)
      const p=v(x,y,0)
      if(inside(d,p.x,p.y,Math.max(w,depth)/2+.05)&&!blocked(p)&&out.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>=pitch-.001))out.push(p)
    }
    return {style,positions:out,spread:dbSpread(out,samples)}
  }).sort((a,b)=>b.positions.length-a.positions.length||a.spread-b.spread)
  return trials[0]
}
/** Aims in relation to the actual listening rectangle. Ground arrays remain ground arrays;
 * flown elements are splayed only using the real model's permitted angle steps. */
export function aimPA(a:SpeakerArrayObj,t:SpeakerType,au:ReturnType<typeof defaultAudio>,user:SpeakerType[]){
  if(t.kind==='sub'||a.role==='sub')return
  const area=au.audience, mid=(area.x0+area.x1)/2, width=area.x1-area.x0
  const x=a.role==='delay'||Math.abs(a.pos.x-mid)<.1?mid:clamp(mid+(a.pos.x<mid?-1:1)*width*.24,area.x0,area.x1)
  const nearY=Math.min(area.y1,a.pos.y-1), farY=area.y0
  const near=Math.max(1,Math.hypot(x-a.pos.x,nearY-a.pos.y)),far=Math.max(near,Math.hypot(x-a.pos.x,farY-a.pos.y))
  const targetY=nearY+(farY-nearY)*.55
  if(!a.trussMount&&!a.directMount)a.rot.z=Math.atan2(x-a.pos.x,Math.max(.1,a.pos.y-targetY))*180/Math.PI
  if(!a.stack&&t.kind==='line-array'){
    const result=autoSplay(a,user,near,far,au.listenZ);a.siteAngle=result.siteAngle;a.splays=result.splays
  }
}
export function planAudio(p:Project,d:DesignInput,catalog:SpeakerType[],stageFront:number,add:(key:string,o:SpeakerArrayObj)=>void,warnings:string[]){
  const au={...(p.settings.audio??defaultAudio()),audience:audienceFor(d,stageFront)}
  p.settings.audio=au
  const type=(o:SpeakerArrayObj)=>catalog.find(t=>t.id===o.typeId)??findSpeaker(o.typeId,catalog)
  const present=p.objects.filter((o):o is SpeakerArrayObj=>o.kind==='speaker')
  const clear=(pos:Vec3,t:SpeakerType)=>inside(d,pos.x,pos.y,Math.max(t.dims.w,t.dims.d)/2+.1)&&present.every(o=>{
    const q=type(o);return Math.abs(o.pos.z-pos.z)>Math.max(t.dims.h,q.dims.h)+.1||Math.abs(o.pos.x-pos.x)>=(q.dims.w+t.dims.w)/2+.12||Math.abs(o.pos.y-pos.y)>=(q.dims.d+t.dims.d)/2+.12
  })
  const create=(key:string,name:string,t:SpeakerType,pos:Vec3,count:number,stack:boolean,role:SpeakerArrayObj['role'],frame?:SpeakerType)=>{
    const o:SpeakerArrayObj={id:'auto-design-'+key,name,layer:'Audio',kind:'speaker',pos,rot:v(0,0,0),typeId:t.id,count,splays:Array(Math.max(0,count-1)).fill(0),siteAngle:0,bumperKg:frame?.weightKg??0,bumperId:frame?.id,pickMode:'single',pickSpacing:0,frontPickFrac:.5,stack,role,notes:stack?'Preliminary ground placement; confirm support, spacing, stability and coverage.':'Flown PA geometry concept only; no hoists, rated pick points or suspension approval supplied. Verify manufacturer model and qualified rigging review.'}
    if(role!=='sub')aimPA(o,t,au,catalog)
    if(!stack&&pos.z+arrayGeometry(o,catalog).bottomZ<2){warnings.push(name+': proposed flown array bottom is below the concept clearance; not placed. Increase verified trim or reduce cabinets.');return false}
    add(key,o);if(!present.some(x=>x.id===o.id))present.push(o);return true
  }
  // Main systems first: reserve side positions before choosing subs.
  d.speakers.forEach((r,i)=>{
    const t=catalog.find(s=>s.id===r.typeId);if(!t||t.kind==='sub'||t.kind==='bumper')return
    const mount=r.mount??d.smart?.paMount??'ground'
    const flown=mount==='flown'
    let frames=0,frame:SpeakerType|undefined
    if(flown){
      frame=catalog.find(f=>f.id===r.frameId&&f.kind==='bumper'&&[t.bumperId,...(t.bumperIds??[])].includes(f.id))
      frames=Math.max(0,Math.min(r.frameQuantity??0,2))
      if(t.kind!=='line-array'||!frame||!frames){warnings.push(t.model+': flown PA requested but compatible frame inventory is not confirmed; no suspended cabinets placed.');return}
    }
    const trim=Math.min(d.height-.15,r.trim??d.smart?.paTrim??d.trim)
    if(flown&&frame&&!frame.rig&&!t.maxFlownElements)warnings.push(t.model+': manufacturer array limit is unknown; positions are visual concepts only.')
    const reserveDelay=!!d.smart?.delays&&d.depth-d.stageDepth>18&&r.quantity>=4&&!flown?2:0
    let left=r.quantity-reserveDelay
    const stackLimit=frame?.rig?.maxBoxes??t.maxFlownElements??r.quantity
    const flownMax=Math.max(0,Math.min(stackLimit,t.maxFlownElements??stackLimit,Math.floor((trim-2-(frame?.dims.h??.1))/t.dims.h)||0,frame?.rig?.wllKg?Math.floor((frame.rig.wllKg-frame.weightKg)/t.weightKg):r.quantity))
    // The ground case does not infer multi-cabinet stacking hardware.
    const groups=flown?frames:left
    for(let j=0;j<groups&&left>0;j++){
      const side=j%2===0?-1:1,index=Math.floor(j/2),key='speaker-'+i+'-'+j
      const already=present.find(a=>a.id==='auto-design-'+key);if(already){left-=already.count;continue}
      const n=flown?Math.min(flownMax,Math.ceil(left/(groups-j))):1
      if(n<=0)continue
      const margin=Math.max(t.dims.w,t.dims.d)/2+.15
      const baseX=Math.min(d.width/2-margin, d.stageWidth/2+t.dims.w/2+.25)
      const coords=[v(side*baseX,stageFront-index*(t.dims.d+.3)-.25,flown?trim:0),
        v(side*Math.max(margin,d.stageWidth/2-t.dims.w/2-.12),stageFront-t.dims.d/2-index*(t.dims.d+.25)-.2,flown?trim:0)]
      const pos=coords.find(p=>clear(p,t))
      if(pos&&create(key,t.model+(flown?' flown array ':' main ')+(j+1),t,pos,n,!flown,'main',frame))left-=n
    }
    for(let j=0;j<reserveDelay;j++){
      const key='speaker-'+i+'-delay-'+j
      if(present.some(a=>a.id==='auto-design-'+key))continue
      const x=(j===0?-1:1)*Math.min(d.width/2-t.dims.w/2-.5,d.width*.31)
      const pos=v(x,stageFront-(stageFront-au.audience.y0)*.54,0)
      if(clear(pos,t))create(key,t.model+' delay '+(j+1),t,pos,1,true,'delay')
      else warnings.push(t.model+': delay cabinet could not fit the listening area.')
    }
    if(left>0)warnings.push(t.model+': '+left+' main cabinets unplaced; check PA mount inventory, room clearance and requested trim.')
    if(flown)warnings.push(t.model+': flown PA is a position and splay proposal, not a suspension design. No approved rigging point or motor is assumed.')
  })
  d.speakers.forEach((r,i)=>{
    const t=catalog.find(s=>s.id===r.typeId);if(t?.kind!=='sub')return
    const existing=present.filter(o=>o.id.startsWith('auto-design-sub-'+i+'-'))
    const n=Math.max(0,r.quantity-existing.reduce((a,b)=>a+b.count,0))
    if(!n)return
    const choice=subCandidates(d,stageFront,n,t.dims.w,t.dims.d,p=>!clear(p,t),d.smart?.subLayout??'auto')
    let next=0
    for(const pos of choice.positions){while(present.some(o=>o.id==='auto-design-sub-'+i+'-'+next))next++;create('sub-'+i+'-'+next++,t.model+' sub '+next,t,pos,1,true,'sub')}
    warnings.push(t.model+': '+subLayouts[choice.style]+' sub placement selected; estimated level-uniformity geometry only (no phase, cancellation, room modes or DSP simulation).'+(choice.positions.length<n?' '+(n-choice.positions.length)+' cabinets could not fit.':''))
  })
  if(d.speakers.length)warnings.push('PA designed against the entered audience width and depth; coverage and level predictions are preliminary. Confirm manufacturer data, physical clearances and field measurements.')
}
