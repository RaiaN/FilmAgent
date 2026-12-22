import {apiSchema,family} from './entities.js';
import {objectTypes,surfaceModes} from './model.js';
import {tables,writable} from './embedded.js';
import {passes} from './passes.js';

const entry=(title,signature,description,example)=>({title,signature,description,example});
const methods={
  verifyCamera:['{camera, preview?}','Evaluate each shot frame through the film camera. Reports framing error, travel, rotation continuity and opaque geometry on the sightline to the aim point.'],
  status:['{}','Read the current session, document revision, preview token, scene name and editor state.'],
  schema:['{}','Read the API version, methods, operation signatures and coordinate conventions.'],
  list:['{kind?, type?, parent?, q?, offset?, limit?}','Find entities by kind, object type, parent or name/ref substring. Returns items and nextOffset. Default 32; maximum 100 per page.'],
  get:['{ref, path?, offset?, limit?}','Inspect an entity by stable reference. Returns metadata, writable fields and values. Use path for nested properties; array pages have at most 100 items.'],
  samples:['{ref, offset?, limit?}','Read raw numeric rows from an embedded accessor. Returns component type, values, total and nextOffset. Maximum 128 rows per page.'],
  navigate:['{session, revision, set}','Change temporary editor controls, including camera view, selection, playhead or shading. Returns the updated editor state.'],
  propose:['{session, revision, note?, ops, preview?}','Submit 1–128 operations together. External clients receive a preview token for artist review. Pass that token to refine the same candidate.']
};
const methodExamples={verifyCamera:{camera:'CAMERA_ID'},list:{kind:'object',type:'Camera'},get:{ref:'editor'},samples:{ref:'asset/ASSET_ID/accessors/0',limit:4},navigate:{session:'SESSION',revision:4,set:{pass:'depth'}},propose:{session:'SESSION',revision:4,ops:[{op:'create',ref:'@box',kind:'Cube',name:'Block'}]}};
const ops={
  orientCamera:['Set world-space film angles at the playhead: pan right from +Y, tilt up from horizontal, bank clockwise. Alternatively aim at a subject point.',{camera:'CAMERA_ID',panDegrees:30,tiltDegrees:-12,rollDegrees:0}],
  cameraMove:['Create a live target lock. hold stays put; truck uses rightMetres; dolly uses forwardMetres; follow preserves the starting world offset to the moving subject. One move per camera.',apiSchema.cinematography.example],
  bakeCameraMove:['Replace the live move with editable local position/rotation keys at each integer shot frame.',{camera:'CAMERA_ID'}],
  clearCameraMove:['Remove the constraint and reveal the underlying camera transforms.',{camera:'CAMERA_ID'}],
  cut:['Cut to a camera at a frame: it films from there to the next cut. At the first frame it becomes the scene camera.',{camera:'CAMERA_ID',frame:97}],
  uncut:['Take a cut out: the camera before it films on.',{frame:97}],
  write:['Change only the named properties on a referenced entity.',{ref:'material/OBJECT_ID',set:{roughness:.3}}],
  samples:['Replace a range of raw numeric rows in an embedded accessor.',{ref:'asset/ASSET_ID/accessors/0',offset:0,values:[[0,1,0]]}],
  create:['Create an object. A Model also needs an existing asset. Later operations in this batch can use its @alias.',{ref:'@box',kind:'Cube',name:'Block',set:{pz:1}}],
  duplicate:['Duplicate an object and its descendants with new IDs.',{target:'OBJECT_ID',ref:'@copy',name:'Copy'}],
  uniqueAsset:['Give one model instance a private asset before editing its internals.',{target:'OBJECT_ID',ref:'@private'}],
  set:['Edit object properties. On an animated transform channel this sets a key at the playhead.',{target:'OBJECT_ID',set:{px:2}}],
  remove:['Remove the object and its descendants.',{target:'OBJECT_ID'}],
  key:['Insert or update a key. Interpolation: BEZIER, LINEAR or STEP. Handles are relative [frame, value] offsets.',{target:'OBJECT_ID',channel:'px',frame:24,value:2,interp:'LINEAR'}],
  face:['Turn a figure or thing so its front looks at a point or at another object.',{target:'OBJECT_ID',at:[2,0]}],
  path:['Move a figure or thing along points, straight and even between them, looking where it goes.',{target:'OBJECT_ID',points:[{frame:1,at:[0,0]},{frame:49,at:[3,1]}]}],
  retime:['Move a key to an unoccupied frame and preserve its handles.',{target:'OBJECT_ID',channel:'px',from:24,to:32}],
  unkey:['Remove one key from the given channel.',{target:'OBJECT_ID',channel:'px',frame:24}],
  scene:['Set document properties, including playback range, frame rate and camera.',{set:{fps:24,end:120}}],
  makeEditable:['Convert a standard primitive to an editable mesh; retain its ID, children and keys.',{target:'OBJECT_ID',ref:'@mesh'}]
};
function catalog(){
  const names=[...apiSchema.read,apiSchema.session,apiSchema.proposal.method];
  const methodRows=names.map(k=>entry(k,...methods[k],JSON.stringify({method:k,params:methodExamples[k]||{}},null,2)));
  const edits=[...apiSchema.writes,...apiSchema.cameraOps,apiSchema.primitiveVertices].map(sig=>{const k=sig.split(' ')[0];return entry(k,sig,ops[k][0],JSON.stringify({op:k,...ops[k][1]},null,2));});
  const paths={scene:'scene',editor:'editor',material:'material/ID',geometry:'geometry/ID',track:'track/ID/CHANNEL',key:'key/ID/CHANNEL/KEY_ID',asset:'asset/ID'};
  const entities=Object.entries(paths).map(([k,ref])=>entry(k,ref,'Writable: '+family[k].join(', ')+(k==='editor'?'. Shading: '+Object.keys(passes).join(', '):k==='material'?'. Surfaces: '+surfaceModes.join(', '):'')));
  for(const [k,t] of Object.entries(objectTypes))entities.push(entry(k,'object/ID','Writable: '+[...family.object,...t.fields].join(', ')));
  const embedded=[...Object.entries(tables).map(([table,k])=>[table+'/N',k]),['meshes/N/primitives/P','primitive'],['meshes/N/primitives/P/targets/T','morphTarget'],['animations/N/channels/C','clipChannel'],['animations/N/samplers/S','clipSampler'],['extensions/KHR_lights_punctual/lights/N','importedLight']].map(([ref,k])=>entry(k,'asset/ID/'+ref,'Writable: '+writable(k).join(', ')));
  const shaders=[entry('shader','shader/OBJECT_ID','Find shaders with list({kind:"shader"}), optionally filter by type. Use get for current parameters and write to change them. Applies to native primitives. Imported GLB materials use importedMaterial; custom GLSL source is not exposed.',JSON.stringify(apiSchema.shader.example,null,2)),
    ...Object.entries(apiSchema.shader.modes).map(([surface,{fields,description}])=>entry(surface,'shader/OBJECT_ID',description+' Parameters: '+fields.map(k=>k+' ('+apiSchema.shader.parameters[k]+')').join(', '),JSON.stringify({op:'write',ref:'shader/OBJECT_ID',set:{surface,...(surface==='standard'?{roughness:.3}:{strength:1.2})}},null,2)))];
  return [['Methods',methodRows],['Edit operations',edits],['Shaders',shaders],['Scene and editor entities',entities],['Embedded model entities',embedded]];
}
// Everything window.filmblock.request can do, searchable, in a dialog. Answers with what opens it.
export function setupApiReference(){
  const $=id=>document.getElementById(id),dlg=$('api-dialog'),search=$('api-search'),result=$('api-list'),groups=catalog();
  const make=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  function draw(){result.replaceChildren();const terms=search.value.trim().toLowerCase().split(/\s+/);let count=0;
    for(const [group,entries] of groups){const hits=entries.filter(e=>terms.every(t=>[group,e.title,e.signature,e.description,e.example||''].join(' ').toLowerCase().includes(t)));if(!hits.length)continue;
      count+=hits.length;result.append(make('h3',group+' · '+hits.length));
      for(const e of hits){const item=make('details',''),summary=make('summary',e.title);item.append(summary,make('code',e.signature),make('p',e.description));if(e.example)item.append(make('pre',e.example));result.append(item);}
    }if(!count)result.append(make('p','Nothing matches.'));
  }
  search.oninput=draw;$('api-done').onclick=()=>dlg.close();
  return ()=>{draw();dlg.showModal();search.focus();};
}
