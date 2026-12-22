import {channels,index,label,value,kinds,objectTypes,shaderModes} from './model.js';
import {embedded,resources,writable as assetFields,resource,samplePage} from './embedded.js';
import {filmSpec} from './camera-contract.js';
export const meshKinds=kinds.filter(k=>objectTypes[k].role==='primitive');
export const editorFields=['selection','frame','channel','key','tab','playing','view','grid','space','tool','focus','eye','lookAt','zoom','pass','depthNear','depthFar','depthCurve','throughGlass'];
const objectFields=['name','category','visible','parent',...channels];
export const family={
  scene:['name','start','end','fps','camera','openingView','ambientIntensity','keyIntensity'],editor:editorFields,object:objectFields,
  material:objectTypes.Cube.fields,geometry:['kind'],track:['value'],key:['frame','value','interp','left','right'],asset:['defaultScene']};
const row=(ref,kind,name,parent,writes,extra={})=>({ref,kind,name,parent,writable:writes,...extra});
function* rows(d,frame,session){
  yield [row('scene','scene',d.name,null,family.scene),()=>({name:d.name,start:d.start,end:d.end,fps:d.fps,camera:d.camera,cuts:d.cuts??[],openingView:d.openingView??'perspective',ambientIntensity:d.ambientIntensity??1.8,keyIntensity:d.keyIntensity??2})];
  yield [row('editor','editor','Editor session',null,family.editor),()=>session];
  for(const o of d.objects){const ref='object/'+o.id,isMesh=meshKinds.includes(o.kind);
    const writes=[...objectFields,...objectTypes[o.kind].fields];
    yield [row(ref,'object',o.name,o.parent?'object/'+o.parent:'scene',writes,{type:o.kind}),()=>Object.fromEntries([['id',o.id],['kind',o.kind],...writes.map(k=>[k,channels.includes(k)?value(o,k,frame):k==='clip'?(o.clip??0):o[k]])])];
    if(o.kind==='Camera')yield [row('shot/'+o.id,'shot',o.name+' trajectory',ref,[]),()=>({lensMm:o.lens,rig:o.cameraMove??null,authorWith:'cameraMove'})];
    if(isMesh){yield [row('geometry/'+o.id,'geometry',o.name+' shape',ref,family.geometry),()=>({kind:o.kind})];
      const surface=o.surface??'standard',values={color:o.color,roughness:o.roughness,surface,strength:o.strength??1,frequency:o.frequency??1.5,speed:o.speed??1};
      const material='material/'+o.id,fields=['surface',...shaderModes[surface].fields];
      yield [row(material,'material',o.name+' material',ref,family.material),()=>values];
      yield [row('shader/'+o.id,'shader',o.name+' · '+surface+' shader',material,fields,{type:surface}),()=>Object.fromEntries(fields.map(k=>[k,values[k]]))];}
    for(const c of channels){const track='track/'+o.id+'/'+c,ks=o.keys[c]||[];
      yield [row(track,'track',o.name+' · '+label(c),ref,family.track),()=>({channel:c,base:o[c[0]][index(c)],value:value(o,c,frame),keys:ks.length})];
      for(const k of ks)yield [row('key/'+o.id+'/'+c+'/'+k.id,'key',label(c)+' · frame '+k.f,track,family.key),()=>({frame:k.f,value:k.v,interp:k.interp,left:k.l,right:k.r})];
    }
  }
  for(const [id,bytes] of Object.entries(d.assets)){
    const ref='asset/'+id,users=d.objects.filter(o=>o.asset===id),name=users[0]?.name||id;
    let glb,error;try{glb=embedded(bytes);}catch(e){error=e.message;}
    yield [row(ref,'asset',name+' · embedded GLB','scene',error?[]:family.asset),()=>({users:users.map(o=>o.id),defaultScene:glb?.meta.scene??0,error})];
    if(glb)for(const r of resources(glb.meta))yield [row(ref+'/'+r.path,r.kind,r.name,r.parent?ref+'/'+r.parent:ref,assetFields(r.kind)),()=>resource(glb.meta,r.path)];
  }
}
export const apiSchema=Object.freeze({version:1,read:['status','schema','list','get','samples','verifyCamera'],session:'navigate',cinematography:filmSpec,
  cameraOps:['orientCamera {camera,panDegrees,tiltDegrees,rollDegrees?} or {camera,aim:{target,localOffset?,screenPosition?},rollDegrees?}','cameraMove {camera,frames,move,aim,requireVisible?,rollDegrees?}','bakeCameraMove {camera}','clearCameraMove {camera}','cut {camera,frame}: the film cuts to this camera at the frame','uncut {frame}'],
  shader:{ref:'shader/OBJECT_ID',kind:'shader',appliesTo:meshKinds,modes:shaderModes,parameters:{color:'#RRGGBB',roughness:'0–1',strength:'0–4',frequency:'0.05–20',speed:'0–8'},example:{op:'write',ref:'shader/OBJECT_ID',set:{surface:'caustics',strength:1.4,speed:.5}}},
  proposal:{method:'propose',params:{session:'from status',revision:'from status',note:'artist-facing reason',ops:'array of operations'}},
  list:{kind:'optional entity kind',type:'optional object kind',parent:'optional exact parent ref',q:'name or ref substring',offset:0,limit:'1–100'},
  get:{ref:'from list',path:'optional slash-separated property path',offset:0,limit:'1–100'},samples:{ref:'asset/ID/accessors/N',offset:0,limit:'1–128'},
  writes:['write {ref,set:{property:value}}','samples {ref,offset,values:[[...],...]}','create {ref:"@alias",kind,name,set?}; Model needs asset','duplicate {target,ref,name?}','uniqueAsset {target,ref} → @ref is a new private asset','set {target,set}','face {target,at}; at is [x,y] or an object ID: turns a figure or thing so its front looks there','path {target,points:[{frame,at:[x,y],face?}]}: moves a figure or thing along the points, looking where it goes; face, [x,y] or an object ID, says what it looks at from that point on','remove {target}','key {target,channel,frame,value,interp?,left?,right?}','retime {target,channel,from,to}','unkey {target,channel,frame}','scene {set}'],
  primitiveVertices:'makeEditable {target,ref:"@mesh"} converts a primitive in place to an embedded mesh with its original object ID and animation. Position rows are at asset/@mesh/accessors/0. Use samples for vertex edits.',
  units:'Object transforms: local metres, Euler degrees, Z up. Embedded glTF: native Y up, unit quaternions, raw accessor components. Editor navigation is temporary.'});
function clip(v,depth=0){
  if(typeof v==='string')return v.startsWith('data:')?'[embedded data]':v.slice(0,1200);
  if(!v||typeof v!=='object')return v;
  if(depth>=4)return Array.isArray(v)?{length:v.length}:Object.keys(v);
  if(Array.isArray(v))return v.length>48?{length:v.length,first:v.slice(0,8).map(x=>clip(x,depth+1))}:v.map(x=>clip(x,depth+1));
  return Object.fromEntries(Object.entries(v).filter(([k])=>!['extras','uri'].includes(k)).map(([k,x])=>[k,clip(x,depth+1)]));
}
function page(n,def,min,max){n=n??def;if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Invalid page range.');return n;}
export function queryEntities(d,session,method,p={}){
  if(method==='schema')return apiSchema;
  const offset=page(p.offset,0,0,Number.MAX_SAFE_INTEGER),limit=page(p.limit,32,1,method==='samples'?128:100);
  if(method==='samples'){const m=String(p.ref).match(/^asset\/([\w-]+)\/accessors\/(\d+)$/);if(!m||!Object.hasOwn(d.assets,m[1]))throw Error('Use an accessor reference from list.');return samplePage(embedded(d.assets[m[1]]),+m[2],offset,limit);}
  if(!['list','get'].includes(method))throw Error('Unknown entity query.');
  let n=0;const out=[],q=String(p.q||'').toLowerCase();
  for(const [r,details] of rows(d,session.frame,session)){
    if(method==='get'){if(r.ref!==p.ref)continue;let v=details();
      for(const k of String(p.path||'').split('/').filter(Boolean)){if(['uri','extras','__proto__','constructor','prototype'].includes(k)||!v||typeof v!=='object'||!Object.hasOwn(v,k))throw Error('Unknown property.');v=v[k];}
      return Array.isArray(v)?{...r,values:v.slice(offset,offset+limit).map(x=>clip(x)),total:v.length,nextOffset:offset+limit<v.length?offset+limit:null}:{...r,values:clip(v)};
    }
    if(p.parent!==undefined&&p.parent!==r.parent||p.kind&&p.kind!==r.kind||p.type&&p.type!==r.type||q&&!(r.name+' '+r.ref).toLowerCase().includes(q))continue;
    if(n++<offset)continue;if(out.length===limit)return {items:out,nextOffset:offset+limit};const {writable,...brief}=r;out.push(brief);
  }
  if(method==='get')throw Error('No entity at '+p.ref);return {items:out,nextOffset:null};
}
