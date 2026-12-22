export const filmSpec={modes:['hold','truck','dolly','follow'],maxFrames:360,sensorWidthMm:36,aspect:16/9,near:.025,far:10000,
  coordinates:'Z up, camera local +X right, +Y up, -Z forward. Distances in metres. Screen XY 0..1 from top left.',
  orientation:'orientCamera uses world-space pan (0 faces +Y, +90 faces +X), tilt (+90 straight up), clockwise camera bank, all degrees. For subjects use aim instead of pan/tilt. Live cameraMove starts level with optional rollDegrees and transports that frame without adding twist, including through overhead shots.',
  example:{op:'cameraMove',camera:'CAMERA_ID',frames:[1,73],move:{type:'truck',rightMetres:1.2,ease:'smooth'},aim:{target:'SUBJECT_ID',localOffset:[0,0,1.4],screenPosition:[.5,.5]},requireVisible:true}};
export function checkRig(o,byId){
  const r=o.cameraMove;if(r==null)return;
  const bad=m=>{throw Error('Camera move: '+m);},vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
  if(o.kind!=='Camera'||!Array.isArray(r.frames)||r.frames.length!==2||!r.frames.every(Number.isInteger)||r.frames[0]<1||r.frames[1]>10000||r.frames[1]<=r.frames[0]||r.frames[1]-r.frames[0]>=filmSpec.maxFrames)bad('choose 2–360 frames.');
  if(!filmSpec.modes.includes(r.move?.type)||!['linear','smooth'].includes(r.move.ease)||typeof r.requireVisible!=='boolean')bad('invalid move or easing.');
  if(r.rollDegrees!==undefined&&!Number.isFinite(r.rollDegrees))bad('roll must be finite.');
  if(['truck','dolly'].includes(r.move.type)&&(!Number.isFinite(r.move.distance)||Math.abs(r.move.distance)>10000))bad('invalid travel distance.');
  if(!byId.has(r.aim?.target)||!vec(r.aim.localOffset,3)||!vec(r.aim.screenPosition,2)||r.aim.screenPosition.some(x=>x<0||x>1))bad('invalid subject or framing.');
  for(let p=byId.get(r.aim.target);p;p=byId.get(p.parent))if(p.kind==='Camera')bad('choose a subject outside camera hierarchies.');
  for(let p=o;p;p=byId.get(p.parent)){
    if(p!==o&&p.kind==='Camera')bad('nested cameras are not supported.');
    if(p.s.some(x=>Math.abs(x-1)>1e-7)||['sx','sy','sz'].some(k=>p.keys[k]?.length))bad('camera and its parents need unit scale.');
  }
}
