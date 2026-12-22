import {checkRig} from './camera-contract.js';
export const axes=['X','Y','Z'];
export const channels=['px','py','pz','rx','ry','rz','sx','sy','sz'];
export const names={p:'Position',r:'Rotation',s:'Scale'};
export const clone=x=>JSON.parse(JSON.stringify(x));
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
export const label=c=>`${names[c[0]]} ${c[1].toUpperCase()}`;
export const fresh=()=>({format:'FormScene',version:1,name:'Untitled scene',start:1,end:120,fps:24,camera:null,objects:[],assets:{}});
// Adding an editor object type requires declaring its agent-visible properties here.
const flowFields=['color','strength','frequency','speed'];
export const shaderModes={standard:{fields:['color','roughness'],description:'Lit surface with adjustable roughness.'},
  caustics:{fields:flowFields,description:'Moving light bands projected onto the receiver surface.'},
  water:{fields:flowFields,description:'Translucent water with moving highlights.'},
  bubble:{fields:['color','strength'],description:'A translucent rim and glint. Movement comes from object animation.'},
  ripple:{fields:flowFields,description:'Expanding rings around the local origin of a plane.'}};
export const surfaceModes=Object.keys(shaderModes);
const primitive=Object.freeze({role:'primitive',fields:Object.freeze(['color','roughness','surface','strength','frequency','speed'])});
export const objectTypes=Object.freeze({Cube:primitive,Sphere:primitive,Cylinder:primitive,Plane:primitive,'Human figure':primitive,
  Group:{role:'group',fields:[]},Camera:{role:'camera',fields:['lens']},'Point light':{role:'light',fields:['color','power']},Model:{role:'asset',fields:['asset','clip']}});
export const kinds=Object.freeze(Object.keys(objectTypes));
export function make(kind,name=kind){
  return {id:id(),kind,name,parent:null,visible:true,p:[0,0,0],r:[0,0,0],s:[1,1,1],
    color:kind==='Point light'?'#fff2d6':'#aabac3',roughness:.55,power:65,lens:45,keys:{}};
}
export const index=c=>'xyz'.indexOf(c[1]);
export function key(frame,value){return {id:id(),f:frame,v:value,interp:'BEZIER',l:[-3,0],r:[3,0]};}
export function upsert(o,c,f,v){
  const keys=o.keys[c]??=[];let k=keys.find(k=>k.f===f);
  if(k)k.v=v;else{ k=key(f,v);keys.push(k);keys.sort((a,b)=>a.f-b.f); }return k;
}
export function moveKey(list,k,f){
  if(list.some(a=>a!==k&&a.f===f))throw Error('A key already occupies that frame.');
  k.f=f;list.sort((a,b)=>a.f-b.f);
}
export function handles(a,b){
  const span=b.f-a.f,ra=Math.max(0,a.r[0]),lb=Math.max(0,-b.l[0]),shrink=Math.min(1,span/(ra+lb||1));
  return [[a.f+ra*shrink,a.v+a.r[1]*shrink],[b.f-lb*shrink,b.v+b.l[1]*shrink]];
}
const bez=(a,b,c,d,t)=>{const u=1-t;return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d;};
export function value(o,c,f){
  const ks=o.keys[c];if(!ks?.length)return o[c[0]][index(c)];
  if(f<=ks[0].f)return ks[0].v;
  const i=ks.findIndex(k=>k.f>=f);if(i<0)return ks.at(-1).v;
  const b=ks[i],a=ks[i-1];if(f===b.f)return b.v;
  if(a.interp==='STEP')return a.v;
  if(a.interp==='LINEAR')return a.v+(b.v-a.v)*(f-a.f)/(b.f-a.f);
  const [h,j]=handles(a,b);let lo=0,hi=1;
  for(let n=0;n<24;n++){const t=(lo+hi)/2;if(bez(a.f,h[0],j[0],b.f,t)<f)lo=t;else hi=t;}
  return bez(a.v,h[1],j[1],b.v,(lo+hi)/2);
}
export function setValue(o,c,f,v){if(o.keys[c]?.length)upsert(o,c,f,v);else o[c[0]][index(c)]=v;}
export const subtree=(doc,root)=>{const ids=new Set([root]);for(let n=0;n<doc.objects.length;n++){const prev=ids.size;doc.objects.forEach(o=>{if(ids.has(o.parent))ids.add(o.id);});if(prev===ids.size)break;}return ids;};
// THE CUT: the scene's camera films from the first frame, and each cut { f, camera } hands over to
// another camera from frame f on.
export const cameraAt=(d,f)=>{let c=d.camera;for(const x of d.cuts||[]){if(x.f>f)break;c=x.camera;}return c;};
// The stretches one camera films without a break: { camera, from, to }, first frame to last.
export function stretches(d){
  if(!d.camera)return [];const starts=[d.start,...(d.cuts||[]).map(c=>c.f).filter(f=>f>d.start&&f<=d.end)];
  return starts.map((from,i)=>({camera:cameraAt(d,from),from,to:i+1<starts.length?starts[i+1]-1:d.end}));
}
export function setCut(d,f,camera){
  if(f<=d.start){d.camera=camera;return;}
  d.cuts=[...(d.cuts||[]).filter(c=>c.f!==f),{f,camera}].sort((a,b)=>a.f-b.f);
}
// Cuts follow what happens to their cameras: one to a camera that is gone goes with it, and one to the
// camera already filming says nothing.
export function tidyCuts(d){
  const live=new Set(d.objects.filter(o=>o.kind==='Camera').map(o=>o.id));let cuts=(d.cuts||[]).filter(c=>live.has(c.camera));
  if(!d.camera&&cuts.length){d.camera=cuts[0].camera;cuts=cuts.slice(1);}
  let on=d.camera;cuts=cuts.filter(c=>{const says=c.camera!==on;on=c.camera;return says;});
  if(cuts.length)d.cuts=cuts;else delete d.cuts;return d;
}
export function validate(d){
  const bad=()=>{throw Error('This is not a FilmBlock scene.');};
  const finite=Number.isFinite,vec=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(finite);
  if(d?.format!=='FormScene'||d.version!==1||!Array.isArray(d.objects)||d.objects.length>2000||!d.assets||typeof d.assets!=='object'||Array.isArray(d.assets)||typeof d.name!=='string')bad();
  if(![d.start,d.end,d.fps].every(Number.isInteger)||d.start<1||d.end<d.start+1||d.end>10000||d.fps<1||d.fps>120)bad();
  if(d.openingView!==undefined&&!['perspective','activeCamera'].includes(d.openingView))bad();
  for(const k of ['ambientIntensity','keyIntensity'])if(d[k]!==undefined&&(!finite(d[k])||d[k]<0||d[k]>10))bad();
  const seen=new Map(),checkId=x=>typeof x==='string'&&/^[\w-]{1,96}$/.test(x)&&!['constructor','__proto__','prototype'].includes(x);
  for(const o of d.objects){
    if(o.category!==undefined&&(typeof o.category!=='string'||o.category.length>64))bad();
    if(o.surface!==undefined&&(!surfaceModes.includes(o.surface)||objectTypes[o.kind]?.role!=='primitive'))bad();
    for(const [k,min,max] of [['strength',0,4],['frequency',.05,20],['speed',0,8]])if(o[k]!==undefined&&(!finite(o[k])||o[k]<min||o[k]>max))bad();
    if(!checkId(o.id)||seen.has(o.id)||!kinds.includes(o.kind)||typeof o.name!=='string'||typeof o.visible!=='boolean'||![o.p,o.r,o.s].every(x=>vec(x,3))||!/^#[0-9a-f]{6}$/i.test(o.color)||![o.lens,o.power,o.roughness].every(finite)||!o.keys||typeof o.keys!=='object')bad();
    if(o.kind==='Model'&&(!checkId(o.asset)||typeof d.assets[o.asset]!=='string'||o.clip!==undefined&&(!Number.isInteger(o.clip)||o.clip< -1)))bad();
    seen.set(o.id,o);
    for(const [ch,ks] of Object.entries(o.keys)){
      if(!channels.includes(ch)||!Array.isArray(ks)||ks.length>10000)bad();
      const keyIds=new Set();
      ks.forEach((k,i)=>{if(!checkId(k.id)||keyIds.has(k.id)||!finite(k.f)||!finite(k.v)||(i&&ks[i-1].f>=k.f)||!vec(k.l,2)||!vec(k.r,2)||!['LINEAR','STEP','BEZIER'].includes(k.interp))bad();keyIds.add(k.id);});
    }
  }
  for(const o of d.objects){let p=o;const visited=new Set();while(p.parent!==null){if(visited.has(p.id)||!seen.has(p.parent))bad();visited.add(p.id);p=seen.get(p.parent);}}
  for(const o of d.objects)if(o.cameraMove)checkRig(o,seen);
  if(d.camera!==null&&seen.get(d.camera)?.kind!=='Camera')bad();
  if(d.cuts!==undefined&&(!Array.isArray(d.cuts)||!d.camera||d.cuts.length>200||d.cuts.some((c,i)=>!Number.isInteger(c?.f)||i&&c.f<=d.cuts[i-1].f||seen.get(c.camera)?.kind!=='Camera')))bad();
  return d;
}
