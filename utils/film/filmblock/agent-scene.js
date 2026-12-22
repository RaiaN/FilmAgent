import {channels,kinds,make,id,index,value,setValue,upsert,moveKey,subtree,label,objectTypes,surfaceModes,shaderModes,setCut} from './model.js';
import {EmbeddedEdits,embedded} from './embedded.js';
import {meshKinds,family} from './entities.js';

const fail=s=>{throw Error(s);};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function strict(o,allow){if(!obj(o))fail('Expected an edit operation.');for(const k of Object.keys(o))if(!allow.includes(k))fail('Unsupported field: '+k);}
// A point to aim at. An offset counts in the object's own scale, so one written in metres can lie far
// outside a plain shape: that aims at the shape's middle.
function pointOf(target,offset=[0,0,0]){
  if(!Array.isArray(offset)||offset.length!==3||!offset.every(Number.isFinite))fail('A local offset is three numbers.');
  return ['Cube','Sphere','Cylinder'].includes(target.kind)&&offset.some(v=>Math.abs(v)>.5)?[0,0,0]:offset;
}
const num=(n,min=-1e6,max=1e6)=>{if(!Number.isFinite(n)||n<min||n>max)fail('A numeric value is outside the supported range.');return n;};
const str=(v,max=120)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail('An edit contains an invalid name.');return v.trim();};
const fmt=n=>Number.isInteger(n)?String(n):String(+n.toFixed(4));
const pretty=(k,v)=>typeof v==='number'?fmt(v):String(v);
export function inspectScene(d,selection,frame){
  const sorted=[...d.objects].sort((a,b)=>Number(b.id===selection)-Number(a.id===selection));
  const objects=[];let length=0,partial=0;
  for(const o of sorted){const keys={};for(const [ch,ks] of Object.entries(o.keys)){
      if(!ks.length)continue;const picked=ks.length<=80?ks:[...ks.slice(0,30),...ks.slice(-30)];if(picked.length!==ks.length)partial++;
      keys[ch]={count:ks.length,keys:picked.map(k=>({id:k.id,f:k.f,v:k.v,i:k.interp,l:k.l,r:k.r}))};}
    const item={id:o.id,kind:o.kind,name:o.name,category:o.category||null,parent:o.parent,visible:o.visible,localAtFrame:Object.fromEntries(channels.map(c=>[c,value(o,c,frame)])),keys,
      ...(meshKinds.includes(o.kind)?{color:o.color,roughness:o.roughness}:o.kind==='Camera'?{lens:o.lens}:o.kind==='Point light'?{color:o.color,power:o.power}:{})};
    length+=JSON.stringify(item).length;if(length>88000)break;objects.push(item);}
  return {scene:d.name,frame,range:[d.start,d.end],fps:d.fps,camera:d.camera,...(d.cuts?{cuts:d.cuts.map(c=>({frame:c.f,camera:c.camera}))}:{}),selection,objects,omittedObjects:d.objects.length-objects.length,partialChannels:partial};
}
// The provider can request only these editor operations. It never supplies code or paths.
const CAMERA_OPS=new Set(['orientCamera','cameraMove','bakeCameraMove','clearCameraMove','cut']);
// `now` is the frame an edit is made at. `services.aimFrame(scene, camera)` says at which frame a camera
// aimed at something finds it, once the whole batch is made; without it that is `now`.
// `services.leaveOut(line)` takes each operation that does not work; without it they refuse the batch.
export function editScene(d,ops,now,services={}){
  if(!Array.isArray(ops)||!ops.length||ops.length>128)fail('Expected between 1 and 128 edits.');
  // a field an operation does not have says nothing about the scene: with `loose` it is dropped
  const shape=services.loose?(o,allow)=>{if(!obj(o))fail('Expected an edit operation.');for(const k of Object.keys(o))if(!allow.includes(k))delete o[k];}:strict;
  // the camera of a camera operation, also when it is given as its target
  ops=ops.map(o=>{if(!CAMERA_OPS.has(o?.op)||o.camera!==undefined||o.target===undefined)return o;const {target,...rest}=o;return {...rest,camera:target};});
  const assets=new EmbeddedEdits(d),refs=new Map(),resolve=x=>refs.get(x)||x,lookup=x=>{if(typeof x!=='string')fail('An edit is missing its target.');const actual=resolve(x.replace(/^object\//,''));return d.objects.find(o=>o.id===actual)||fail('An object is no longer available: '+x);};
  const alias=(r,v)=>{if(typeof r!=='string'||!/^@[\w-]{1,45}$/.test(r)||refs.has(r))fail('Use a unique @reference.');refs.set(r,v);};
  const assetId=x=>{if(typeof x!=='string')fail('Choose an asset.');const v=resolve(x.replace(/^asset\//,''));if(!Object.hasOwn(d.assets,v))fail('Unknown asset.');return v;};
  const at=x=>num(x,d.start,d.end),chan=c=>channels.includes(c)?c:fail('"'+c+'" cannot be animated; '+channels.join(', ')+' can.');
  const color=v=>/^#[0-9a-f]{6}$/i.test(v)&&typeof v==='string'?v.toLowerCase():fail('Use a six-digit hex color.');
  const transform=(o,fields)=>{
    shape(fields,[...channels,'name','category','visible','parent',...objectTypes[o.kind].fields]);
    for(const [k,v] of Object.entries(fields)){
      if(channels.includes(k))setValue(o,k,frame,num(v));
      else if(k==='parent'){const p=v===null?null:lookup(v);if(p&&subtree(d,o.id).has(p.id))fail('Parenting would create a cycle.');o.parent=p?.id||null;}
      else if(k==='name')o.name=str(v);
      else if(k==='category'){if(v===null||v==='')delete o.category;else o.category=str(v,64);}
      else if(k==='visible'){if(typeof v!=='boolean')fail('Visibility must be true or false.');o.visible=v;}
      else if(k==='color'&&(meshKinds.includes(o.kind)||o.kind==='Point light'))o.color=color(v);
      else if(k==='roughness'&&meshKinds.includes(o.kind))o.roughness=num(v,0,1);
      else if(k==='surface'){if(!surfaceModes.includes(v))fail('Choose a supported material surface.');o.surface=v;}
      else if(k==='strength'||k==='frequency'||k==='speed')o[k]=num(v,k==='frequency'?.05:0,{strength:4,frequency:20,speed:8}[k]);
      else if(k==='power'&&o.kind==='Point light')o.power=num(v,0);
      else if(k==='lens'&&o.kind==='Camera')o.lens=num(v,5,300);
      else if(k==='asset'&&o.kind==='Model'){o.asset=assetId(v);delete o.clip;}
      else if(k==='clip'&&o.kind==='Model'){const clips=embedded(d.assets[o.asset]).meta.animations||[];if(!Number.isInteger(v)||v < -1||v>=clips.length)fail('Choose an existing clip index, or -1 to stop.');o.clip=v;}
      else fail(o.kind+' does not support '+k+'.');
    }
  };
  // A front looks along its own -Y. A place to look at is a point beside the object, or another object
  // under the same parent.
  const bearing=(from,to)=>Math.hypot(to[0]-from[0],to[1]-from[1])<1e-6?null:Math.atan2(to[0]-from[0],from[1]-to[1])*180/Math.PI;
  const near=(was,to)=>to===null?was:to+360*Math.round((was-to)/360);
  const point=v=>Array.isArray(v)&&v.length===2?v.map(x=>num(x)):fail('A place is [x, y] in metres.');
  const spot=(o,v,f)=>{if(Array.isArray(v))return point(v);const t=lookup(v);if(t.parent!==o.parent)fail('Give the place as [x, y]: '+t.name+' has another parent.');return [value(t,'px',f),value(t,'py',f)];};
  // Walking a path: straight and even from point to point, looking where it goes unless a point says
  // what to face from there on; it turns over the last frames before each point.
  const TURN=6;
  const walk=(o,points)=>{
    if(!Array.isArray(points)||points.length<2||points.length>64)fail('A path needs 2 to 64 points.');
    // two points at one place and one frame are one point
    const at_=[];for(const p of points){shape(p,['frame','at','face']);const q={f:at(p.frame),xy:point(p.at),face:p.face},l=at_.at(-1);
      if(l&&l.f===q.f&&Math.hypot(l.xy[0]-q.xy[0],l.xy[1]-q.xy[1])<.01)l.face=q.face??l.face;else at_.push(q);}
    if(at_.length<2)fail('A path needs points at two frames or more.');
    if(at_.some((p,i)=>!Number.isInteger(p.f)||i&&p.f<=at_[i-1].f))fail('Path frames are whole numbers in rising order.');
    const [a,b]=[at_[0].f,at_.at(-1).f],put=(c,f,v)=>{upsert(o,c,f,v).interp='LINEAR';};let turn=value(o,'rz',a);
    for(const c of ['px','py','rz'])o.keys[c]=(o.keys[c]||[]).filter(k=>k.f<a||k.f>b);
    at_.forEach((p,i)=>{const next=at_[i+1];put('px',p.f,p.xy[0]);put('py',p.f,p.xy[1]);
      const to=p.face!==undefined?bearing(p.xy,spot(o,p.face,p.f)):next?bearing(p.xy,next.xy):null;turn=near(turn,to);
      put('rz',p.f,turn);if(next&&next.f-p.f>TURN)put('rz',next.f-TURN,turn);});
  };
  const aims=[];let frame=now;
  const apply=op=>{
    switch(op.op){
      case 'orientCamera':{shape(op,['op','camera','panDegrees','tiltDegrees','rollDegrees','aim','screenPosition']);const o=lookup(op.camera);
        if(o.kind!=='Camera'||o.cameraMove||!services.orientCamera)fail('Choose a camera without a live move, or clear its move first.');
        const config={rollDegrees:num(op.rollDegrees??0)};
        if(op.aim){shape(op.aim,['target','localOffset','screenPosition']);const screen=op.aim.screenPosition??op.screenPosition??[.5,.5];
          if(!Array.isArray(screen)||screen.length!==2||!screen.every(x=>Number.isFinite(x)&&x>=0&&x<=1))fail('A place in the picture is two numbers from 0 to 1.');
          const target=lookup(op.aim.target),offset=pointOf(target,op.aim.localOffset);if(subtree(d,o.id).has(target.id))fail('A camera cannot aim at itself.');config.aim={target:target.id,localOffset:offset,screenPosition:screen};services.aimed?.(o.id,config.aim);}
        else{config.panDegrees=num(op.panDegrees);config.tiltDegrees=num(op.tiltDegrees,-90,90);}
        const euler=services.orientCamera(o,new Map(d.objects.map(x=>[x.id,x])),frame,config);['rx','ry','rz'].forEach((c,i)=>setValue(o,c,frame,euler[i]));services.turned?.(o.id);break;}
      case 'cameraMove':{shape(op,['op','camera','frames','move','aim','requireVisible','rollDegrees']);const o=lookup(op.camera);
        if(o.kind!=='Camera')fail('Choose a film camera.');shape(op.aim,['target','localOffset','screenPosition']);
        const type=op.move?.type,key=type==='truck'?'rightMetres':type==='dolly'?'forwardMetres':null;
        shape(op.move,['type','ease',...(key?[key]:[])]);if(!Array.isArray(op.frames)||op.frames.length!==2)fail('Supply a first and last frame.');
        o.cameraMove={frames:op.frames.map(at),move:{type,ease:op.move.ease??'smooth',...(key?{distance:num(op.move[key],-10000,10000)}:{})},
          aim:{target:lookup(op.aim.target).id,localOffset:pointOf(lookup(op.aim.target),op.aim.localOffset),screenPosition:op.aim.screenPosition??[.5,.5]},rollDegrees:num(op.rollDegrees??0),requireVisible:op.requireVisible??true};break;}
      case 'clearCameraMove':case 'bakeCameraMove':{shape(op,['op','camera']);const o=lookup(op.camera);if(!o.cameraMove)fail('Camera has no live move.');
        if(op.op==='bakeCameraMove'){if(!services.bakeCamera)fail('Camera solver unavailable.');const samples=services.bakeCamera(o,new Map(d.objects.map(x=>[x.id,x])));
          const [a,b]=o.cameraMove.frames,chs=['px','py','pz','rx','ry','rz'];for(const ch of chs)o.keys[ch]=(o.keys[ch]||[]).filter(k=>k.f<a||k.f>b);
          for(const {f,values} of samples)chs.forEach((ch,i)=>upsert(o,ch,f,values[i]).interp='LINEAR');}
        delete o.cameraMove;break;}
      case 'makeEditable':{shape(op,['op','target','ref']);const o=lookup(op.target);if(!meshKinds.includes(o.kind)||!services.bake)fail('Choose a generated primitive.');
        if(o.surface&&o.surface!=='standard')fail('Analytic water shaders cannot be baked into a GLB mesh. Switch the surface to standard first.');
        delete o.surface;delete o.strength;delete o.frequency;delete o.speed;
        const a=id();alias(op.ref,a);d.assets[a]=services.bake(o);o.kind='Model';o.asset=a;break;}
      case 'create':{
        // a property written beside set belongs in it
        const beside=Object.keys(op).filter(k=>!['op','ref','kind','name','asset','set'].includes(k)&&(fields.includes(k)||channels.includes(k)));
        if(beside.length)op={...Object.fromEntries(Object.entries(op).filter(([k])=>!beside.includes(k))),set:{...Object.fromEntries(beside.map(k=>[k,op[k]])),...op.set}};
        shape(op,['op','ref','kind','name','asset','set']);if(!kinds.includes(op.kind))fail('Unknown object kind.');
        const o=make(op.kind,str(op.name||op.kind));if(o.kind==='Model')o.asset=assetId(op.asset);if(op.ref!==undefined)alias(op.ref,o.id);d.objects.push(o);if(op.set)transform(o,op.set);break;
      }
      case 'duplicate':{shape(op,['op','target','ref','name']);const root=lookup(op.target),ids=subtree(d,root.id),members=d.objects.filter(o=>ids.has(o.id)),remap=new Map(members.map(o=>[o.id,id()]));
        alias(op.ref,remap.get(root.id));for(const source of members){const o=structuredClone(source);o.id=remap.get(o.id);o.parent=remap.get(o.parent)||o.parent;if(source===root)o.name=str(op.name||root.name+' copy');for(const ks of Object.values(o.keys))for(const k of ks)k.id=id();d.objects.push(o);}break;}
      case 'uniqueAsset':{shape(op,['op','target','ref']);const o=lookup(op.target);if(o.kind!=='Model')fail('Choose a model instance.');
        assets.finish();const a=id();alias(op.ref,a);d.assets[a]=d.assets[o.asset];o.asset=a;break;}
      case 'write':case 'samples':{
        shape(op,op.op==='write'?['op','ref','set']:['op','ref','offset','values']);const [kind,t,c,kid,...rest]=str(op.ref,500).split('/');
        if(kind==='asset'){const parts=op.ref.split('/');parts[1]=assetId(t);assets.apply({...op,ref:parts.join('/')});break;}
        if(op.op==='samples')fail('Samples need an embedded accessor.');
        if(kind==='scene'&&!t){editScene(d,[{op:'scene',set:{...op.set,...(op.set?.camera?{camera:lookup(op.set.camera).id}:{})}}],frame);break;}
        const o=lookup(t);
        if(kind==='object'&&!c)transform(o,op.set);
        else if(kind==='material'&&!c&&meshKinds.includes(o.kind)){shape(op.set,family.material);transform(o,op.set);}
        else if(kind==='shader'&&op.ref.split('/').length===2&&meshKinds.includes(o.kind)){const surface=op.set?.surface??o.surface??'standard';if(!surfaceModes.includes(surface))fail('Unknown shader surface.');
          shape(op.set,['surface',...shaderModes[surface].fields]);transform(o,op.set);}
        else if(kind==='geometry'&&!c&&meshKinds.includes(o.kind)){shape(op.set,['kind']);if(!meshKinds.includes(op.set.kind))fail('Choose a primitive shape.');o.kind=op.set.kind;}
        else if(kind==='track'&&!kid){shape(op.set,['value']);setValue(o,chan(c),frame,num(op.set.value));}
        else if(kind==='key'&&kid&&!rest.length){shape(op.set,family.key);const ks=o.keys[chan(c)]||[],k=ks.find(x=>x.id===kid);if(!k)fail('Unknown key ID.');
          if(op.set.frame!==undefined)moveKey(ks,k,at(op.set.frame));editScene(d,[{op:'key',target:o.id,channel:c,frame:k.f,value:op.set.value??k.v,interp:op.set.interp??k.interp,left:op.set.left??k.l,right:op.set.right??k.r}],frame);}
        else fail('Unknown writable entity: '+op.ref);break;
      }
      case 'set':shape(op,['op','target','set']);transform(lookup(op.target),op.set);break;
      case 'face':{shape(op,['op','target','at']);const o=lookup(op.target);if(o.kind==='Camera')fail('Aim a camera with orientCamera.');setValue(o,'rz',frame,near(value(o,'rz',frame),bearing([value(o,'px',frame),value(o,'py',frame)],spot(o,op.at,frame))));break;}
      case 'path':{shape(op,['op','target','points']);const o=lookup(op.target);if(o.kind==='Camera')fail('Move a camera with cameraMove.');walk(o,op.points);break;}
      case 'key':{
        shape(op,['op','target','channel','frame','value','interp','left','right']);const o=lookup(op.target),k=upsert(o,chan(op.channel),at(op.frame),num(op.value));
        if(op.interp!==undefined){if(!['BEZIER','LINEAR','STEP'].includes(op.interp))fail('Unsupported interpolation.');k.interp=op.interp;}
        for(const [prop,field] of [['left','l'],['right','r']])if(op[prop]!==undefined){
          const h=op[prop];if(!Array.isArray(h)||h.length!==2)fail('A curve handle needs two offsets.');k[field]=[num(h[0],field==='r'?0:-1e6,field==='l'?0:1e6),num(h[1])];}
        break;
      }
      case 'retime':case 'unkey':{
        const moving=op.op==='retime';shape(op,moving?['op','target','channel','from','to']:['op','target','channel','frame']);
        const o=lookup(op.target),c=chan(op.channel),ks=o.keys[c]||[],f=moving?op.from:op.frame,k=ks.find(k=>k.f===f);if(!k)fail('No '+label(c)+' key at frame '+f+'.');
        if(moving)moveKey(ks,k,at(op.to));else{if(ks.length===1)o[c[0]][index(c)]=k.v;ks.splice(ks.indexOf(k),1);if(!ks.length)delete o.keys[c];}break;
      }
      case 'remove':{
        shape(op,['op','target']);const ids=subtree(d,lookup(op.target).id);d.objects=d.objects.filter(o=>!ids.has(o.id));if(ids.has(d.camera))d.camera=null;break;
      }
      case 'scene':{
        shape(op,['op','set']);shape(op.set,family.scene);
        for(const [k,v] of Object.entries(op.set)){if(k==='name')d.name=str(v);else if(k==='camera'){const c=v===null?null:lookup(v);if(c&&c.kind!=='Camera')fail('Choose a camera object.');d.camera=c?.id||null;}
          else if(k==='openingView'){if(!['perspective','activeCamera'].includes(v))fail('Unknown opening view.');d[k]=v;}
          else if(k==='ambientIntensity'||k==='keyIntensity')d[k]=num(v,0,10);
          else{if(!Number.isInteger(v))fail('Frame settings must be integers.');d[k]=num(v,1,k==='fps'?120:10000);}}break;
      }
      case 'cut':{shape(op,['op','camera','frame']);const c=lookup(op.camera);if(c.kind!=='Camera')fail('Choose a camera object.');
        if(!Number.isInteger(op.frame))fail('A cut is at a whole frame.');setCut(d,at(op.frame),c.id);break;}
      case 'uncut':{shape(op,['op','frame']);if(!d.cuts?.some(c=>c.f===op.frame))fail('There is no cut at frame '+op.frame+'.');d.cuts=d.cuts.filter(c=>c.f!==op.frame);break;}
      default:fail('Unsupported scene operation: '+String(op.op));
    }
  };
  // An operation may name something a later one makes: it waits until everything is made.
  const makes=new Set(ops.map(o=>o?.ref).filter(Boolean)),named=o=>[...JSON.stringify(o).matchAll(/"(?:object\/|asset\/)?(@[\w-]{1,45})/g)].map(m=>m[1]);
  const early=op=>named(op).some(r=>r!==op.ref&&makes.has(r)&&!refs.has(r)),queue=[...ops],waited=new Set();
  // Every operation is tried, so a refusal names everything that is wrong with the batch.
  const moved=new Set(ops.filter(o=>o?.op==='cameraMove').map(o=>o.camera)),wrong=[],number=new Map(ops.map((o,i)=>[o,i+1]));
  for(let op of queue){
    if(!obj(op)){wrong.push('Invalid operation.');continue;}
    const n=number.get(op);
    if(!waited.has(op)&&early(op)){
      if(op.op==='scene'&&obj(op.set)){const {camera,...rest}=op.set;const late={op:'scene',set:{camera}};waited.add(late);queue.push(late);op={...op,set:rest};}
      else{waited.add(op);queue.push(op);continue;}
    }
    // a move aims its camera, so aiming the same camera beside it adds nothing
    if(op.op==='orientCamera'&&moved.has(op.camera))continue;
    if(op.op==='orientCamera'&&op.aim&&services.aimFrame){aims.push([op,n]);continue;}
    try{apply(op);}catch(e){wrong.push(ops.length>1?`Operation ${n||''} ${op.op} ${op.ref||op.target||op.camera||''}: ${e.message}`:e.message);}
  }
  for(const [op,n] of aims)try{frame=services.aimFrame(d,lookup(op.camera));apply(op);}catch(e){wrong.push(`Operation ${n} ${op.op} ${op.camera}: ${e.message}`);}
  if(services.leaveOut)wrong.forEach(services.leaveOut);
  else if(wrong.length)throw Error(wrong.slice(0,8).join('\n'));
  assets.finish();
}
const fields=['name','category','parent','visible','color','roughness','lens','power','surface','strength','frequency','speed'];
export function diffScene(before,after){
  const lines=[],ids=new Set(),a=new Map(before.objects.map(o=>[o.id,o])),b=new Map(after.objects.map(o=>[o.id,o]));
  const note=(o,t)=>{ids.add(o.id);lines.push(o.name+': '+t);};
  for(const o of before.objects)if(!b.has(o.id))note(o,'remove '+o.kind.toLowerCase());
  for(const o of after.objects){const old=a.get(o.id),base=old||{...make(o.kind,o.name),id:o.id};
    if(JSON.stringify(base.cameraMove)!==JSON.stringify(o.cameraMove))note(o,o.cameraMove?o.cameraMove.move.type+' shot · frames '+o.cameraMove.frames.join('–'):'remove live camera move');
    if(!old)note(o,'add '+o.kind.toLowerCase());
    if(old&&old.kind!==o.kind)note(o,'shape '+old.kind+' → '+o.kind);
    if(base.asset!==o.asset)note(o,'bind embedded asset '+o.asset);
    if((base.clip??0)!==(o.clip??0))note(o,'animation clip '+(base.clip??0)+' → '+o.clip);
    if(o.asset&&before.assets[o.asset]!==after.assets[o.asset]&&before.assets[o.asset])note(o,'embedded model data changed');
    for(const k of fields)if(base[k]!==o[k]){
      const f=(map,v)=>v===undefined?'none':k==='parent'?(map.get(v)?.name||'Scene root'):pretty(k,v);
      note(o,k+' '+f(a,base[k])+' → '+f(b,o[k]));
    }
    for(const c of channels){
      const ax=index(c);if(o[c[0]][ax]!==base[c[0]][ax])note(o,label(c)+' '+fmt(base[c[0]][ax])+' → '+fmt(o[c[0]][ax]));
      const was=new Map((base.keys[c]||[]).map(k=>[k.id,k]));
      for(const k of o.keys[c]||[]){const p=was.get(k.id);was.delete(k.id);
        if(!p)note(o,label(c)+' key at '+fmt(k.f)+' = '+fmt(k.v));
        else if(JSON.stringify(p)!==JSON.stringify(k)){
          const details=[];if(p.f!==k.f)details.push('frame '+fmt(p.f)+' → '+fmt(k.f));if(p.v!==k.v)details.push('value '+fmt(p.v)+' → '+fmt(k.v));if(p.interp!==k.interp)details.push(p.interp+' → '+k.interp);
          if(String(p.l)!==String(k.l)||String(p.r)!==String(k.r))details.push('Bézier handles changed');note(o,label(c)+' key'+(p.f===k.f?' at '+fmt(k.f):'')+': '+details.join(', '));
        }}
      for(const k of was.values())note(o,'remove '+label(c)+' key at '+fmt(k.f));
    }}
  for(const k of family.scene)if(before[k]!==after[k])lines.push('Scene '+k+': '+(k==='camera'?(a.get(before[k])?.name||'None'):before[k])+' → '+(k==='camera'?(b.get(after[k])?.name||'None'):after[k]));
  const cuts=(d,map)=>(d.cuts||[]).map(c=>'frame '+c.f+' '+(map.get(c.camera)?.name||'None')).join(', ')||'none';
  if(cuts(before,a)!==cuts(after,b))lines.push('Scene cuts: '+cuts(before,a)+' → '+cuts(after,b));
  return {lines,ids:[...ids]};
}
