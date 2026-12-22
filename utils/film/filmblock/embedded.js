// GLB addresses use glTF table indices, never display names. Keep all other binary
// chunks and references intact. Edits are packed into the proposed scene only.
const err=s=>{throw Error(s);};
const cache=new Map(),jsonType=0x4e4f534a,binType=0x004e4942;
export const bytesOf=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
const align=n=>Math.ceil(n/4)*4;
function parse(s){
  const b=bytesOf(s),v=new DataView(b.buffer);if(b.length<20||v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==b.length)err('This asset is not a complete GLB 2 file.');
  const chunks=[];for(let i=12;i<b.length;){const size=v.getUint32(i,true),kind=v.getUint32(i+4,true);if(size%4||i+8+size>b.length)err('Invalid GLB chunk.');chunks.push({kind,data:b.subarray(i+8,i+8+size)});i+=8+size;}
  if(chunks[0]?.kind!==jsonType)err('Missing glTF document.');return {meta:JSON.parse(new TextDecoder().decode(chunks[0].data)),chunks:chunks.slice(1)};
}
export function embedded(s){if(!cache.has(s)){if(cache.size>=4)cache.delete(cache.keys().next().value);cache.set(s,parse(s));}return cache.get(s);}
function pack(meta,chunks){const j=new TextEncoder().encode(JSON.stringify(meta)),all=[{kind:jsonType,data:j},...chunks],bytes=new Uint8Array(12+all.reduce((n,c)=>n+8+align(c.data.length),0)),v=new DataView(bytes.buffer);
  v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.length,true);let i=12;
  for(const c of all){const len=align(c.data.length);v.setUint32(i,len,true);v.setUint32(i+4,c.kind,true);bytes.set(c.data,i+8);if(c.kind===jsonType)bytes.fill(32,i+8+c.data.length,i+8+len);i+=8+len;}return base64(bytes);}
export const tables={scenes:'assembly',nodes:'node',meshes:'mesh',materials:'importedMaterial',textures:'texture',images:'image',samplers:'textureSampler',cameras:'importedCamera',skins:'skin',animations:'clip',accessors:'accessor',bufferViews:'bufferView',buffers:'buffer'};
export function* resources(m){
  for(const [table,kind] of Object.entries(tables))for(const [i,v] of (m[table]||[]).entries()){
    const path=table+'/'+i;yield {path,kind,name:v.name||kind+' '+i,parent:''};
    if(table==='meshes')for(const [j,p] of v.primitives.entries()){const pr=path+'/primitives/'+j;yield {path:pr,kind:'primitive',name:'Primitive '+j,parent:path};for(let k=0;k<(p.targets||[]).length;k++)yield {path:pr+'/targets/'+k,kind:'morphTarget',name:'Morph '+k,parent:pr};}
    if(table==='animations')for(const k of ['channels','samplers'])for(let j=0;j<v[k].length;j++)yield {path:path+'/'+k+'/'+j,kind:k==='channels'?'clipChannel':'clipSampler',name:k+' '+j,parent:path};
  }
  for(const [i,v] of (m.extensions?.KHR_lights_punctual?.lights||[]).entries())yield {path:'extensions/KHR_lights_punctual/lights/'+i,kind:'importedLight',name:v.name||'Light '+i,parent:''};
}
const safe=k=>k.length>0&&!['__proto__','prototype','constructor','uri','extras','extensionsUsed','extensionsRequired'].includes(k);
function field(o,path){for(const k of path.split('/')){if(!safe(k)||!o||typeof o!=='object'||!Object.hasOwn(o,k))err('Unknown embedded entity.');o=o[k];}return o;}
export function resource(m,path){if(![...resources(m)].some(x=>x.path===path))err('Unknown embedded entity: '+path);return field(m,path);}
// These are authoring fields; glTF storage layout/indices are shown for inspection.
// Structural table indices stay stable across field edits. Numeric data has its own tool.
const writeFields={
  assembly:['name','nodes'],node:['name','translation','rotation','scale','matrix','weights','children','mesh','camera','skin','extensions/KHR_lights_punctual/light'],
  mesh:['name','weights'],primitive:['material','attributes','indices','mode'],morphTarget:['POSITION','NORMAL','TANGENT'],
  importedMaterial:['name','pbrMetallicRoughness','emissiveFactor','emissiveTexture','normalTexture','occlusionTexture','doubleSided','alphaMode','alphaCutoff','extensions'],
  texture:['name','sampler','source'],image:['name','bufferView','mimeType'],textureSampler:['name','minFilter','magFilter','wrapS','wrapT'],
  importedCamera:['name','type','perspective','orthographic'],skin:['name','joints','skeleton','inverseBindMatrices'],clip:['name'],
  clipChannel:['sampler','target'],clipSampler:['input','output','interpolation'],importedLight:['name','type','color','intensity','range','spot'],
  accessor:['name','normalized'],bufferView:['name'],buffer:['name']};
export const writable=kind=>writeFields[kind]||[];
// Convert a generated shape into a private, editable GLB without changing the
// object, its transform tracks or its children. Positions: FilmBlock Z-up → glTF Y-up.
export function packPrimitive(g,name,linearColor,roughness){
  const arrays=[],views=[],accessors=[];let length=0;
  const add=(values,type,componentType,target,extents=false)=>{const width={VEC3:3,VEC2:2,SCALAR:1}[type],min=Array(width).fill(Infinity),max=Array(width).fill(-Infinity);
    if(extents)values.forEach((x,i)=>{min[i%width]=Math.min(min[i%width],x);max[i%width]=Math.max(max[i%width],x);});
    const a=componentType===5126?new Float32Array(values):new Uint32Array(values);length=align(length);const n=views.length;
    views.push({buffer:0,byteOffset:length,byteLength:a.byteLength,target});arrays.push([length,new Uint8Array(a.buffer)]);length+=a.byteLength;
    accessors.push({bufferView:n,componentType,type,count:a.length/width,...(extents?{min,max}:{})});return n;};
  const xyz=a=>{const v=[];for(let i=0;i<a.count;i++)v.push(a.getX(i),a.getZ(i),-a.getY(i));return v;};
  const attrs={POSITION:add(xyz(g.attributes.position),'VEC3',5126,34962,true),NORMAL:add(xyz(g.attributes.normal),'VEC3',5126,34962)};
  if(g.attributes.uv)attrs.TEXCOORD_0=add(g.attributes.uv.array,'VEC2',5126,34962);
  const primitive={attributes:attrs,material:0};if(g.index)primitive.indices=add(g.index.array,'SCALAR',5125,34963);
  const m={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name,mesh:0}],meshes:[{name,primitives:[primitive]}],materials:[{name:name+' material',doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[...linearColor,1],roughnessFactor:roughness,metallicFactor:0}}],buffers:[{byteLength:length}],bufferViews:views,accessors};
  const data=new Uint8Array(length);for(const [at,b] of arrays)data.set(b,at);return pack(m,[{kind:binType,data}]);
}
const count=(n,max)=>{if(!Number.isSafeInteger(n)||n<0||n>max)err('Invalid sample offset or size.');return n;};
const component={5120:['Int8',1,-128,127],5121:['Uint8',1,0,255],5122:['Int16',2,-32768,32767],5123:['Uint16',2,0,65535],5125:['Uint32',4,0,4294967295],5126:['Float32',4,-3.402823466e38,3.402823466e38]};
function layout(a){const c=component[a.componentType],n={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}[a.type];if(!c||!n)err('Unknown accessor layout.');
  const mat=a.type.startsWith('MAT')?Math.sqrt(n):0,cs=mat?align(mat*c[1]):0;
  return {c,n,size:mat?mat*cs:n*c[1],at:j=>mat?Math.floor(j/mat)*cs+(j%mat)*c[1]:j*c[1]};}
function reader(glb,a){
  const {meta:m,chunks}=glb,{c,n,size,at}=layout(a),bin=chunks.find(c=>c.kind===binType)?.data;if(!bin)err('No embedded binary buffer.');
  const view=i=>{const bv=m.bufferViews?.[i];if(!bv||bv.buffer!==0||bv.extensions?.EXT_meshopt_compression||m.buffers[0].uri)err('Only uncompressed embedded accessors support numeric edits.');const v=new DataView(bin.buffer,bin.byteOffset+(bv.byteOffset||0),bv.byteLength);return [v,bv.byteStride||size];};
  const base=a.bufferView===undefined?null:view(a.bufferView),sp=a.sparse,lookup=new Map();let sv;
  if(sp){const [si]=view(sp.indices.bufferView),ic=component[sp.indices.componentType];sv=view(sp.values.bufferView)[0];for(let k=0;k<sp.count;k++)lookup.set(si['get'+ic[0]]((sp.indices.byteOffset||0)+k*ic[1],true),k);}
  return i=>{const sk=lookup.get(i),v=sk===undefined?base?.[0]:sv,start=sk===undefined?(a.byteOffset||0)+i*(base?.[1]||size):(sp.values.byteOffset||0)+sk*size;
    return Array.from({length:n},(_,j)=>v?v['get'+c[0]](start+at(j),true):0);};
}
export function samplePage(glb,i,offset=0,limit=16){const a=glb.meta.accessors?.[i];if(!a)err('Unknown accessor.');count(offset,a.count);count(limit,128);
  const get=reader(glb,a),end=Math.min(a.count,offset+limit);return {offset,total:a.count,componentType:a.componentType,normalized:!!a.normalized,type:a.type,values:Array.from({length:end-offset},(_,j)=>get(j+offset)),nextOffset:end<a.count?end:null};}
function writeSamples(glb,i,offset,values){
  const {meta:m,chunks}=glb,a=m.accessors[i];if(!a||!Array.isArray(values)||!values.length||values.length>4096)err('Write 1–4096 accessor rows at a time.');
  count(offset,a.count);if(offset+values.length>a.count)err('Samples exceed the accessor.');const get=reader(glb,a),{n,c,size,at}=layout(a);
  const chunk=chunks.find(c=>c.kind===binType),length=a.count*size;if(length>64*1024*1024)err('Accessor exceeds the supported edit size.');
  const prior=a.bufferView,src=m.bufferViews?.[prior],start=src?.byteOffset||0;
  const exclusive=src&&!a.sparse&&!a.byteOffset&&!src.byteStride&&src.byteLength===length&&
    m.accessors.filter(x=>x.bufferView===prior||x.sparse?.indices?.bufferView===prior||x.sparse?.values?.bufferView===prior).length===1&&!(m.images||[]).some(x=>x.bufferView===prior)&&
    !m.bufferViews.some((v,j)=>j!==prior&&(v.byteOffset||0)<start+length&&(v.byteOffset||0)+v.byteLength>start);
  const pos=exclusive?start:align(m.buffers[0].byteLength),out=new Uint8Array(Math.max(chunk.data.length,pos+length));
  out.set(chunk.data);const v=new DataView(out.buffer);const min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);
  for(let k=0;k<a.count;k++){const row=k>=offset&&k<offset+values.length?values[k-offset]:get(k);
    if(!Array.isArray(row)||row.length!==n)err('Accessor values must match '+a.type+'.');
    for(let j=0;j<n;j++){const x=row[j];if(!Number.isFinite(x)||x<c[2]||x>c[3]||(a.componentType!==5126&&!Number.isInteger(x)))err('Invalid accessor component.');
      v['set'+c[0]](pos+k*size+at(j),x,true);const actual=v['get'+c[0]](pos+k*size+at(j),true);min[j]=Math.min(min[j],actual);max[j]=Math.max(max[j],actual);}}
  chunk.data=out;if(!exclusive){a.bufferView=m.bufferViews.length;m.bufferViews.push({buffer:0,byteOffset:pos,byteLength:length,...(src?.target?{target:src.target}:{})});delete a.byteOffset;delete a.sparse;m.buffers[0].byteLength=pos+length;}
  if(a.min)a.min=min;if(a.max)a.max=max;
}
export class EmbeddedEdits{
  constructor(doc){this.doc=doc;this.edits=new Map();}
  apply(op){
    const [prefix,id,...parts]=String(op.ref).split('/'),path=parts.join('/');if(prefix!=='asset'||!Object.hasOwn(this.doc.assets,id))err('Choose an embedded asset entity.');
    let data=this.edits.get(id);if(!data){const source=embedded(this.doc.assets[id]);data={meta:structuredClone(source.meta),chunks:source.chunks.map(x=>({...x}))};this.edits.set(id,data);}
    if(!path&&op.op==='write'&&Object.keys(op.set||{}).join()==='defaultScene'){const i=op.set.defaultScene;count(i,data.meta.scenes.length-1);data.meta.scene=i;return;}
    const row=[...resources(data.meta)].find(x=>x.path===path);if(!row)err('Invalid embedded resource.');
    if(op.op==='samples'){if(row.kind!=='accessor')err('Choose a numeric accessor first.');writeSamples(data,+parts[1],op.offset,op.values);return;}
    const target=field(data.meta,path);
    if(!op.set||typeof op.set!=='object'||Array.isArray(op.set))err('Expected embedded fields.');
    for(const [address,v] of Object.entries(op.set)){
      const keys=address.split('/');if(!keys.every(safe)||!writable(row.kind).some(root=>address===root||address.startsWith(root+'/')))err('Unsupported '+row.kind+' property: '+address);
      if(JSON.stringify(v).length>16384)err('Field is too large; use paginated samples for geometry.');
      if(v&&typeof v==='object'){const check=o=>Object.entries(o).forEach(([k,val])=>{if(!safe(k))err('Unsupported field: '+k);if(val&&typeof val==='object')check(val);});check(v);}
      let parent=target;for(const k of keys.slice(0,-1)){if(!Object.hasOwn(parent,k))parent[k]={};parent=parent[k];if(!parent||typeof parent!=='object')err('Invalid embedded property path.');}
      const leaf=keys.at(-1);if(v===null)delete parent[leaf];else parent[leaf]=structuredClone(v);
    }
  }
  finish(){for(const [id,data] of this.edits)this.doc.assets[id]=pack(data.meta,data.chunks);}
}
