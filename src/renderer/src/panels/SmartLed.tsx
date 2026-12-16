import { useState } from 'react'
import { WandSparkles, Plus, Trash2 } from 'lucide-react'
import { smartLedDraft, deckRegion, type LedRegion } from '../engine/smartLed'
import { defaultDesign, fitGeneratedPower, objectSignature, ledStyles, type LedCreativeStyle, type LedInventory } from '../engine/autoDesign'
import { LED_PANELS } from '../library/power'
import { LED_PROCESSORS } from '../library/db/led'
import { TRUSS_TYPES } from '../library/builtin'
import { ledBuild, elecOf } from '../engine/led'
import { planPower } from '../engine/power'
import { detectConflicts } from '../engine/conflicts'
import { seatSightlines } from '../engine/sightlines'
import type { BoxObj, Project } from '../lib/types'
import { uid, useStore } from '../lib/store'
import { interpretBrief } from '../engine/designBrief'
import { Field, Modal, Num } from './ui'

export function SmartLedModal() {
  const project=useStore(s=>s.project), selection=useStore(s=>s.selection), speakers=useStore(s=>s.library.userSpeakers)
  const decks=project.objects.filter((o):o is BoxObj=>o.kind==='box'&&o.role==='deck')
  const first=decks.find(d=>selection.includes(d.id))??[...decks].sort((a,b)=>b.size.x*b.size.y-a.size.x*a.size.y)[0]
  const [region,setRegion]=useState<LedRegion>(()=>first?deckRegion(first,project.autoDesign?.input.height):{x:0,y:0,z:0,width:8,depth:6,angle:0,ceiling:6})
  const [deckId,setDeckId]=useState(first?.id??'')
  const panels=LED_PANELS.filter(p=>p.type!=='floor'&&p.type!=='flex')
  const [inventory,setInventory]=useState<LedInventory[]>([{panelId:panels[0].id,quantity:32,maxRows:4}])
  const [creative,setCreative]=useState(true)
  const [style,setStyle]=useState<LedCreativeStyle>('portal')
  const [idea,setIdea]=useState(''),[ideaFeedback,setIdeaFeedback]=useState('')
  const [fit,setFit]=useState(true)
  const [error,setError]=useState('')
  const [draft,setDraft]=useState<{source:Project; walls:BoxObj[]; warnings:string[]; watts:number; cabinets:number; unassigned:number; sight:string}>()
  const clear=()=>{setDraft(undefined);setError('')}
  const edit=(i:number,p:Partial<LedInventory>)=>{setInventory(rows=>rows.map((r,j)=>i===j?{...r,...p}:r));clear()}
  const changeRegion=(k:keyof LedRegion,value:number)=>{setRegion(r=>({...r,[k]:value}));clear()}
  const close=()=>useStore.getState().set({showSmartLed:false})
  const preview=()=>{
    clear()
    try{
      const result=smartLedDraft(project,{region,inventory,creative,style},panels,TRUSS_TYPES,uid)
      const p:Project={...project,objects:[...project.objects,...result.walls]}, ids=new Set(result.walls.map(w=>w.id))
      const generated=Object.fromEntries(result.walls.map(w=>[w.id,{section:'led' as const,signature:objectSignature(w)}]))
      p.autoDesign={input:{...defaultDesign(),fitPower:fit,feeds:project.power?.siteFeeds??[]},generated,warnings:[]}
      const power=fitGeneratedPower(p,planPower,new Set(project.objects.map(o=>o.id)),'led')
      const walls=p.objects.filter((o):o is BoxObj=>o.kind==='box'&&ids.has(o.id))
      const led=walls.flatMap(o=>{const b=ledBuild(o,elecOf(p.power));return b?[b]:[]})
      const checks=detectConflicts(p).filter(w=>w.id&&ids.has(w.id)&&w.level!=='info').map(w=>w.text)
      const sight=seatSightlines(p,walls.map(o=>o.id),undefined,speakers).seats
      const warnings=[...result.warnings,...p.autoDesign.warnings,...led.flatMap(b=>b.warnings),...checks,...power.warnings]
      if(!project.power?.siteFeeds)warnings.push('Existing project has no fixed physical site-supply limit. Verify the available supply in Power planning.')
      if(!walls.length)warnings.push('No wall fits this placement area and panel inventory. Try a different arrangement or area.')
      setDraft({source:project,walls,warnings:[...new Set(warnings)],watts:led.reduce((n,b)=>n+b.maxW,0),cabinets:led.reduce((n,b)=>n+b.n,0),unassigned:power.unassigned.filter(l=>ids.has(l.id)).length,sight:sight.length?`${sight.filter(s=>s.state==='clear').length}/${sight.length} seats have a clear preliminary view`:'No seats modelled'})
    }catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  const apply=()=>{
    if(!draft?.walls.length)return
    const st=useStore.getState()
    if(st.project!==draft.source){clear();setError('The project changed; generate another preview.');return}
    st.addObjects(draft.walls)
    st.set({selection:draft.walls.map(o=>o.id),step:'led',showSmartLed:false,status:'Smart LED walls added to the existing project. Review LED setup, power and rigging before installation.'})
  }
  return <Modal wide title="Smart LED Creation" onClose={close} footer={<><span className="ad-offline">Local design · existing project remains intact</span><div className="spacer"/><button className="btn" onClick={close}>Cancel</button><button className="btn primary" onClick={preview}>Preview layout</button><button className="btn primary" disabled={!draft?.walls.length} onClick={apply}>Add {draft?.walls.length??0} wall(s) to project</button></>}>
    <div className="ad-intro"><WandSparkles size={27}/><div><h2>Design LED around your existing stage</h2><p>Generate editable cabinet grids without replacing the rest of your drawing.</p></div></div>
    <div className="section"><h4>Placement area</h4><Field label="Use existing deck"><select value={deckId} onChange={e=>{const d=decks.find(o=>o.id===e.target.value);setDeckId(e.target.value);if(d)setRegion(deckRegion(d,region.ceiling));clear()}}><option value="">Custom floor / stage area</option>{decks.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <div className="ad-fields">{([['x','Centre X'],['y','Centre Y'],['z','Mount base Z'],['width','Width'],['depth','Depth'],['angle','Rotation °'],['ceiling','Maximum top Z']] as const).map(([k,label])=><Field key={k} label={label}><Num unit={k==='angle'?'°':'m'} value={region[k]} onChange={n=>changeRegion(k,n)}/></Field>)}</div>
      <p className="hint">The area follows the selected deck's world position and rotation. You can adjust the region without changing the deck itself.</p></div>
    <div className="section"><h4>Available cabinets</h4>
      {inventory.map((r,i)=><div className="ad-row" key={i}><Field label="Cabinet model"><select value={r.panelId} onChange={e=>edit(i,{panelId:e.target.value})}>{panels.map(p=><option key={p.id} value={p.id}>{p.maker} {p.name} · {p.w} × {p.h} m</option>)}</select></Field><Field label="Available quantity"><Num value={r.quantity} min={0} max={2000} onChange={quantity=>edit(i,{quantity:Math.round(quantity)})}/></Field><Field label="Maximum rows"><Num value={r.maxRows} min={1} max={30} onChange={maxRows=>edit(i,{maxRows:Math.round(maxRows)})}/></Field><Field label="Processor"><select value={r.processorId??''} onChange={e=>edit(i,{processorId:e.target.value||undefined})}><option value="">Catalogue suggestion</option>{LED_PROCESSORS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><button className="btn small" aria-label="Remove panel row" onClick={()=>{setInventory(rows=>rows.filter((_,j)=>j!==i));clear()}}><Trash2 size={14}/></button></div>)}
      <button className="btn small" onClick={()=>{setInventory(rows=>[...rows,{panelId:panels[0].id,quantity:24,maxRows:4}]);clear()}}><Plus size={14}/>Add inventory row</button>
      <div className="ad-led-mode"><button className={'btn '+(!creative?'primary':'')} onClick={()=>{setCreative(false);clear()}}>Conventional</button><button className={'btn '+(creative?'primary':'')} onClick={()=>{setCreative(true);clear()}}><WandSparkles size={15}/> Creative LED Design</button></div>{creative&&<Field label="Creative arrangement"><select value={style} onChange={e=>{setStyle(e.target.value as LedCreativeStyle);clear()}}>{Object.entries(ledStyles).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>}
      <Field label="Describe an LED idea"><input value={idea} onChange={e=>setIdea(e.target.value)} placeholder="Five narrow LED towers; staggered depth planes…"/></Field><button className="btn small" disabled={!idea.trim()} onClick={()=>{const result=interpretBrief(idea);if(result.options.ledConcept){setCreative(true);setStyle(result.options.ledConcept);clear();setIdeaFeedback('Interpreted as '+ledStyles[result.options.ledConcept]+'. Preview against entered stock.')}else if(result.input.creativeLed===false){setCreative(false);clear();setIdeaFeedback('Conventional layout selected.')}else setIdeaFeedback('Try describing LED towers, fan, skyline, wings, layered depth or asymmetric walls.')}}>Interpret LED idea</button>{ideaFeedback&&<p className="hint">{ideaFeedback}</p>}
    </div>
    {project.power?.siteFeeds!==undefined&&<label className="chk"><input type="checkbox" checked={fit} onChange={e=>{setFit(e.target.checked);clear()}}/> Reduce proposed LED grids to fit the project's confirmed site supplies</label>}
    {draft&&<div className="section"><h4>Proposed addition</h4><div className="ad-stats">{[['Walls',draft.walls.length],['Cabinets',draft.cabinets],['Maximum watts',Math.round(draft.watts)],['Unpowered runs',draft.unassigned]].map(([label,n])=><div key={label}><b>{n}</b><span>{label}</span></div>)}</div><p>{draft.sight}</p>
      <div className="ad-plan"><svg viewBox="0 0 640 260" role="img" aria-label="Smart LED placement preview">
        <rect x={320-region.width*Math.min(580/region.width,215/region.depth)/2} y={125-region.depth*Math.min(580/region.width,215/region.depth)/2} width={region.width*Math.min(580/region.width,215/region.depth)} height={region.depth*Math.min(580/region.width,215/region.depth)} fill="var(--raised)" stroke="var(--line-2)"/>
        {[...project.objects.filter(o=>o.kind==='box'&&o.led).map(o=>({o,newWall:false})),...draft.walls.map(o=>({o,newWall:true}))].map(({o,newWall})=>{
          if(o.kind!=='box')return null
          const a=region.angle*Math.PI/180,dx=o.pos.x-region.x,dy=o.pos.y-region.y,k=Math.min(580/region.width,215/region.depth)
          const x=320+(dx*Math.cos(a)+dy*Math.sin(a))*k,y=125-(-dx*Math.sin(a)+dy*Math.cos(a))*k
          return <g key={o.id} transform={`translate(${x} ${y}) rotate(${region.angle-o.rot.z})`}><rect x={-o.size.x*k/2} y="-4" width={o.size.x*k} height="8" fill={newWall?'#bb65dc':'#8a94a1'}/><title>{o.name}</title></g>
        })}
        <text x="320" y="252" fill="var(--text-dim)" textAnchor="middle" fontSize="11">Audience / front of stage · purple = proposed · grey = existing LED</text>
      </svg></div>
      <table className="grid-table"><thead><tr><th>Wall</th><th>Cabinets</th><th>Width × height</th><th>Rotation</th></tr></thead><tbody>{draft.walls.map(w=>{const b=ledBuild(w);return <tr key={w.id}><td>{w.name}</td><td>{b?.cols} × {b?.rows}</td><td>{w.size.x.toFixed(2)} × {w.size.z.toFixed(2)} m</td><td>{w.rot.z.toFixed(0)}°</td></tr>})}</tbody></table>
      <ul className="ad-warnings">{draft.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></div>}
    {error&&<p role="alert" className="ad-alert">{error}</p>}
    <p className="hint">Ground-stacked design concepts only. Confirm support hardware, stage loading, clearances, sightlines and electrical requirements using the normal OpenRig tools. Added walls can be moved, rotated, resized and configured individually.</p>
  </Modal>
}
