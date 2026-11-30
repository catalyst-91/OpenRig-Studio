import { problemSnapshotsHtml } from './problemSnapshots'
import type { Project } from '../lib/types'
import { previewSolid } from '../engine/showPreview'

export function clientPreview(project: Project) {
  const snapshot = (design: Pick<Project, 'objects' | 'layers' | 'preview'>) => {
    const visible = new Map(design.layers.map((layer) => [layer.name, layer.visible]))
    const objects = design.objects.filter((o) => visible.get(o.layer) !== false && o.kind !== 'focus').map((o) => {
      const solids = previewSolid(o).map((points) => points.map((point) => point.toArray().map((n) => Math.round(n * 1000) / 1000)))
      const palette = { box: '#687a8c', truss: '#a7aeb6', fixture: '#c29659', hoist: '#ce8e48', speaker: '#373e48' }
      const color = o.kind === 'box' && /^#[a-f0-9]{6}$/i.test(o.color) ? o.color : palette[o.kind as keyof typeof palette]
      return { id: o.id, name: o.name, layer: o.layer, solids, color }
    })
    return { objects, shots: design.preview?.shots ?? [] }
  }
  const payload = JSON.stringify({ show: project.name, scenes: [
    { name: 'Current design', ...snapshot(project) },
    ...(project.variants ?? []).filter((item) => item.id !== project.activeVariant).map((item) => ({ name: item.name, ...snapshot(item.design) }))
  ] }).replaceAll('<', '\\u003c')
  return String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OpenRig client review</title><style>
*{box-sizing:border-box}body{margin:0;background:#151b22;color:#edf2f7;font:16px system-ui}main{max-width:1200px;margin:auto;padding:16px}
canvas{width:100%;height:65vh;min-height:270px;background:#222d38;border:1px solid #506478;touch-action:none}
select,button,textarea{font:inherit;background:#283747;color:#f1f5f9;padding:8px;border:1px solid #617489;border-radius:4px}label{display:inline-block;margin:5px}p{margin:.5em 0}textarea{width:100%;margin-top:10px}
</style></head><body><main><h1 id="show"></h1><div><label>Design <select id="scene"></select></label><label>View <select id="shot"><option value="">Orbit</option></select></label>
<label>Layer <select id="layer"><option value="">All visible layers</option></select></label>
<button id="reset">Frame scene</button></div>
<canvas id="view" width="980" height="560" aria-label="Interactive 3D layout"></canvas>
<p>Schematic 3D layout. Drag to orbit. Scroll to zoom. Click an object to link a comment.</p>
<label>Object <select id="object"><option value="">Select an object</option></select></label>
<details><summary>Annotate a walkthrough video</summary><p>Open a local walkthrough recording and pause at the point you want to review.</p>
<label>Walkthrough <input id="videoFile" type="file" accept="video/*"></label>
<video id="walkthrough" controls hidden style="width:100%;max-height:55vh"></video></details>
<textarea id="note"  rows="2" placeholder="Review comment"></textarea>
<button id="add">Add comment</button> <button id="save">Save comments</button><div id="comments"></div>${problemSnapshotsHtml(project)}</main>
<script id="data" type="application/json">${payload}</script><script>
'use strict';
const $=id=>document.getElementById(id);
const data=JSON.parse($('data').textContent), canvas=$('view'), ctx=canvas.getContext('2d');
const notes=[], points=[];
let current=data.scenes[0];
const add=(a,b)=>a.map((x,i)=>x+b[i]), sub=(a,b)=>a.map((x,i)=>x-b[i]), mul=(a,s)=>a.map(x=>x*s);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0), len=a=>Math.sqrt(dot(a,a)), unit=a=>mul(a,1/(len(a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const vec=o=>[o.x,o.y,o.z];
function option(select,value,label){const o=document.createElement('option');o.value=value;o.textContent=label;$(select).append(o);}
$('show').textContent=data.show||'Show';
for(const button of document.querySelectorAll('[data-snapshot-object]')) button.addEventListener('click',()=>{
 const id=button.dataset.snapshotObject;
 if(!data.scenes[0].objects.some(o=>o.id===id))return;
 $('scene').value='0';setScene();$('object').value=id;$('note').focus();
});
for(const [i,scene] of data.scenes.entries()) option('scene',String(i),scene.name);
function setScene(){
 current=data.scenes[Number($('scene').value)];
 for(const [key,label] of [['shot','Orbit'],['object','Select an object'],['layer','All visible layers']]){
  $(key).replaceChildren();option(key,'',label);
 }
 for(const s of current.shots) option('shot',s.id,s.name);
 for(const o of current.objects) option('object',o.id,o.name);
 for(const layer of new Set(current.objects.map(o=>o.layer))) option('layer',layer,layer);
 frame();
}
let pivot, radius, theta, phi, drag;
function frame(){
 const lo=[0,0,0],hi=[0,0,0];for(const o of current.objects)for(const solid of o.solids)for(const p of solid)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}
 pivot=mul(add(lo,hi),.5);radius=Math.max(5,len(sub(hi,lo))*1.25);theta=-1.1;phi=.38;$('shot').value='';draw();
}
const faces=[[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];
function draw(){
 const w=canvas.width=Math.max(280,canvas.clientWidth),h=canvas.height=Math.max(270,canvas.clientHeight);
 ctx.fillStyle='#222d38';ctx.fillRect(0,0,w,h);points.length=0;
 const shot=current.shots.find(s=>s.id===$('shot').value);
 const target=shot?vec(shot.target):pivot;
 const eye=shot?vec(shot.eye):add(pivot,[radius*Math.cos(phi)*Math.cos(theta),radius*Math.cos(phi)*Math.sin(theta),radius*Math.sin(phi)]);
 const forward=unit(sub(target,eye)), right=unit(cross(forward,[0,0,1])), up=unit(cross(right,forward));
 const f=shot?w*shot.focalMm/shot.sensorMm:Math.min(w,h)*1.05;
 const proj=p=>{const q=sub(p,eye),z=dot(q,forward);return [w/2+f*dot(q,right)/z,h/2-f*dot(q,up)/z,z];};
 const polys=[];
 for(const item of current.objects){
  if($('layer').value&&item.layer!==$('layer').value)continue;
  for(const solid of item.solids){
   const vertices=solid.map(proj);
   for(const [index,indices] of faces.entries()){
    const v=indices.map(i=>vertices[i]);if(v.some(p=>p[2]<.05))continue;
    polys.push({v,z:v.reduce((s,p)=>s+p[2],0)/4,item,index});
   }
  }
 }
 polys.sort((a,b)=>b.z-a.z);
 for(const {v,item,index} of polys){
  const poly=new Path2D();poly.moveTo(v[0][0],v[0][1]);v.slice(1).forEach(p=>poly.lineTo(p[0],p[1]));poly.closePath();
  ctx.fillStyle=item.id===$('object').value?'#f3b751':item.color||'#637585';ctx.fill(poly);
  ctx.fillStyle='rgba(0,0,0,'+[.05,.19,.24,.14,.24,.10][index]+')';ctx.fill(poly);
  ctx.strokeStyle='#18232e';ctx.stroke(poly);points.push({poly,id:item.id});
 }
}
canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const x=e.clientX-drag.x,y=e.clientY-drag.y;
 if(!drag.moved&&Math.hypot(x,y)<3)return;drag={x:e.clientX,y:e.clientY,moved:true};$('shot').value='';theta-=x*.008;phi=Math.max(-.2,Math.min(1.45,phi+y*.008));draw();});
canvas.addEventListener('pointerup',e=>{if(drag&&!drag.moved){const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
 const hit=points.findLast(p=>ctx.isPointInPath(p.poly,x,y));if(hit){$('object').value=hit.id;draw();}}drag=null;});
canvas.addEventListener('pointercancel',()=>{drag=null;});
canvas.addEventListener('wheel',e=>{e.preventDefault();$('shot').value='';radius=Math.max(.8,Math.min(500,radius*Math.exp(e.deltaY*.001)));draw();},{passive:false});
for(const key of ['shot','layer','object'])$(key).addEventListener('change',draw);
$('reset').onclick=frame;$('scene').onchange=setScene;window.addEventListener('resize',draw);
let videoUrl;
$('videoFile').onchange=()=>{const file=$('videoFile').files[0];if(!file)return;if(videoUrl)URL.revokeObjectURL(videoUrl);
 videoUrl=URL.createObjectURL(file);$('walkthrough').src=videoUrl;$('walkthrough').hidden=false;};
$('add').onclick=()=>{const o=current.objects.find(item=>item.id===$('object').value),note=$('note').value.trim();if(!o||!note)return;
 const at=videoUrl?$('walkthrough').currentTime:undefined;
 notes.push({id:globalThis.crypto?.randomUUID?.()||String(Date.now()),objectId:o.id,note:note.slice(0,4000),videoSeconds:at});
 const p=document.createElement('p');p.textContent=o.name+(at==null?'':' · '+at.toFixed(1)+' s')+' · '+note;$('comments').append(p);$('note').value='';};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({show:data.show,markups:notes},null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='OpenRig-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
setScene();
</script></body></html>`
}
