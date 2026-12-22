// THE STAGE: a scene's objects, lights and cameras as a three.js world, posed at any frame. It needs no
// screen, so the server checks a camera against the same world the editor draws.
import * as T from 'three';
import {solveCamera} from './camera-motion.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {cameraAt,channels,value,index} from './model.js';
import {packPrimitive} from './embedded.js';
import {makeSurface,syncSurface} from './water.js';

T.Object3D.DEFAULT_UP.set(0,0,1);
export const V=(x,y,z)=>new T.Vector3(x,y,z);
export const rad=Math.PI/180;
const shared={Cube:new T.BoxGeometry(1,1,1),Sphere:new T.SphereGeometry(.5,32,24),Cylinder:new T.CylinderGeometry(.5,.5,1,32).rotateX(Math.PI/2),Plane:new T.PlaneGeometry(2,2)};
export const editablePrimitive=o=>packPrimitive(shared[o.kind],o.name,new T.Color(o.color).toArray(),o.roughness);
// Standing mannequin: Z up, feet at the object origin, front faces -Y.
function humanFigure(){
  const parts=[],ball=(x,y,z,rx,ry,rz)=>parts.push(new T.SphereGeometry(1,18,14).scale(rx,ry,rz).translate(x,y,z));
  function limb(a,b,r1,r2){a=V(...a);b=V(...b);const delta=b.clone().sub(a),q=new T.Quaternion().setFromUnitVectors(V(0,1,0),delta.clone().normalize()),m=a.clone().lerp(b,.5);
    parts.push(new T.CylinderGeometry(r2,r1,delta.length(),14).applyQuaternion(q).translate(m.x,m.y,m.z));}
  ball(0,0,1.635,.098,.105,.115);limb([0,.008,1.46],[0,.008,1.56],.062,.054);ball(0,0,1.29,.207,.124,.235);ball(0,.006,1.09,.15,.096,.19);ball(0,.006,.939,.164,.105,.127);
  for(const s of [-1,1]){const hip=[s*.087,.005,.922],knee=[s*.103,-.015,.525],ankle=[s*.115,.012,.105],shoulder=[s*.182,.005,1.424],elbow=[s*.240,.017,1.151],wrist=[s*.256,-.035,.93];
    limb(hip,knee,.092,.066);ball(...knee,.067,.068,.073);limb(knee,ankle,.066,.043);ball(ankle[0],-.057,.068,.066,.127,.068);
    ball(...shoulder,.074,.076,.079);limb(shoulder,elbow,.069,.048);ball(...elbow,.05,.05,.052);limb(elbow,wrist,.049,.032);ball(wrist[0],wrist[1]-.01,.871,.036,.049,.081);}
  const g=mergeGeometries(parts);parts.forEach(p=>p.dispose());return g;
}
shared['Human figure']=humanFigure();
const marks={};
function wire(points,color){
  const g=new T.BufferGeometry().setFromPoints(points.map(p=>V(...p)));
  return new T.LineSegments(g,new T.LineBasicMaterial({color}));
}
marks.Camera=wire([[-.42,-.27,-.65],[.42,-.27,-.65],[.42,-.27,-.65],[.42,.27,-.65],[.42,.27,-.65],[-.42,.27,-.65],[-.42,.27,-.65],[-.42,-.27,-.65],...[[-.42,-.27],[.42,-.27],[.42,.27],[-.42,.27]].flatMap(([x,y])=>[[0,0,0],[x,y,-.65]]),[-.15,.27,-.65],[0,.43,-.65],[0,.43,-.65],[.15,.27,-.65]],0xa8b9c9);
marks.Group=wire([[-.28,0,0],[.28,0,0],[0,-.28,0],[0,.28,0],[0,0,-.28],[0,0,.28]],0xc2b88f);
const rings=[];for(let a=0;a<3;a++)for(let i=0;i<32;i++)for(const j of [i,i+1]){const p=[0,0,0];p[(a+1)%3]=.22*Math.cos(j*Math.PI/16);p[(a+2)%3]=.22*Math.sin(j*Math.PI/16);rings.push(p);}
marks['Point light']=wire(rings,0xf4ce89);
const cache=new Map();
export async function loadAsset(bytes){
  if(cache.has(bytes))return cache.get(bytes);
  const a=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
  if(a.length<20||new DataView(a.buffer).getUint32(0,true)!==0x46546c67)throw Error('Choose a binary glTF (.glb) model.');
  const manager=new T.LoadingManager();
  manager.setURLModifier(u=>{if(u.startsWith('blob:')||u.startsWith('data:'))return u;throw Error('Embed textures and buffers in the GLB before importing.');});
  const gltf=await new GLTFLoader(manager).parseAsync(a.buffer,'');
  if(!gltf.scene.getObjectByProperty('isMesh',true))throw Error('This GLB contains no meshes.');
  cache.set(bytes,gltf);return gltf;
}
// Something passing in front of a moving camera is a picture like any other. A move that asks to see its
// subject fails only when the subject is hidden for more than this share of it.
const MOSTLY_HIDDEN=.34;
// A camera with one thing over its whole picture this near, in metres, is standing against it.
const CLOSE=1.5;
// Feet this far from a surface, in metres, still stand on it: a step, a kerb, a pedal.
const STEP=.4;
export class Stage{
  constructor(){
    this.world=new T.Scene();this.content=new T.Group();this.world.add(this.content);
    this.ambient=new T.HemisphereLight(0xe4ecff,0xa4a29a,1.8);
    const key=this.fillKey=new T.DirectionalLight(0xffefd7,2.0);key.position.set(4,-6,9);this.world.add(this.ambient,key);
    this.roots=new Map();this.selected=null;this.view='perspective';
  }
  film(){return this.view?.startsWith('camera:');}
  setView(view){this.view=view;}
  dropped(){}
  synced(){}
  sync(doc,sel,frame,strictRig=false){
    this.ambient.intensity=doc.ambientIntensity??1.8;this.fillKey.intensity=doc.keyIntensity??2;
    this.doc=doc;this.frame=frame;this.selected=sel;
    const byId=new Map(doc.objects.map(o=>[o.id,o]));
    for(const [id,root] of this.roots)if(root.userData.kind!==byId.get(id)?.kind||root.userData.surface!==byId.get(id)?.surface||root.userData.asset!==byId.get(id)?.asset||root.userData.bytes!==doc.assets[byId.get(id)?.asset]){
      this.dropped(root);
      root.removeFromParent();if(root.userData.ownedMaterial)root.userData.ownedMaterial.dispose();this.roots.delete(id);
    }
    for(const o of doc.objects){
      if(this.roots.has(o.id))continue;
      const root=new T.Group();root.userData.id=o.id;root.userData.kind=o.kind;root.userData.asset=o.asset;root.userData.bytes=doc.assets[o.asset];
      if(shared[o.kind]){
        const m=makeSurface(o.surface),mesh=new T.Mesh(shared[o.kind],m);mesh.renderOrder=o.surface==='ripple'?4:o.surface==='water'?3:o.surface==='bubble'?2:0;root.add(mesh);root.userData.surface=o.surface;root.userData.ownedMaterial=m;
      }else if(o.kind==='Model'){
        const gltf=cache.get(doc.assets[o.asset]);
        if(gltf){const group=new T.Group();const replica=cloneSkeleton(gltf.scene);group.rotation.x=Math.PI/2;group.add(replica);root.add(group);
          if(gltf.animations[0]){root.userData.clips=gltf.animations;root.userData.mixer=new T.AnimationMixer(replica);}}
      }else{
        const helper=marks[o.kind].clone();root.add(helper);root.userData.marker=helper;
        if(o.kind==='Camera'){const c=new T.PerspectiveCamera(40,16/9,.025,10000);root.add(c);root.userData.camera=c;}
        if(o.kind==='Point light'){const l=new T.PointLight();root.add(l);root.userData.light=l;}
      }this.roots.set(o.id,root);
    }
    for(const o of doc.objects){
      const root=this.roots.get(o.id),parent=this.roots.get(o.parent)||this.content;if(root.parent!==parent)parent.add(root);
      const props={p:[],r:[],s:[]};channels.forEach(c=>{props[c[0]][index(c)]=value(o,c,frame);});
      root.position.fromArray(props.p);root.rotation.set(...props.r.map(x=>x*rad));root.scale.fromArray(props.s);root.visible=o.visible;
      const u=root.userData;if(u.ownedMaterial)syncSurface(u.ownedMaterial,o,(frame-doc.start)/doc.fps);
      if(u.light){u.light.color.set(o.color);u.light.power=o.power;}
      if(u.camera){u.camera.fov=2*Math.atan(36/(16/9)/(2*o.lens))/rad;u.camera.updateProjectionMatrix();}
      if(u.marker)u.marker.visible=!this.film();if(u.mixer){const clip=o.clip??0;if(clip!==u.currentClip){u.mixer.stopAllAction();if(u.clips[clip])u.mixer.clipAction(u.clips[clip]).play();u.currentClip=clip;}u.mixer.setTime((frame-doc.start)/doc.fps);}
    }
    for(const o of doc.objects)if(o.cameraMove){try{const s=solveCamera(o,byId,frame,Object.isFrozen(doc)?doc:null),root=this.roots.get(o.id);root.position.copy(s.p);root.quaternion.copy(s.q);}catch(e){if(strictRig)throw e;}}
    if(this.film()&&!this.roots.has(this.view.slice(7)))this.setView('perspective');this.synced();
  }
  verifyCamera(doc,id,bakedRig=null){
    const o=doc.objects.find(o=>o.id===id),r=o?.cameraMove||bakedRig;if(!o||!r)throw Error('Choose a camera with a live cameraMove.');
    const original=this.doc,sel=this.selected,f=this.frame,v=this.view;
    const report={camera:id,frames:r.frames,resolution:[1920,1080],samples:0,worstErrorPx:0,worstFrame:r.frames[0],blockedFrames:0,firstBlocker:null,peakDegreesPerFrame:0,travelMetres:0,passed:true};
    report.maxTwistErrorDeg=0;const targetId=r.aim.target;let last=null,orientation=null,previousDirection=null;
    try{for(let k=r.frames[0];k<=r.frames[1];k++){
      this.sync(doc,null,k,true);this.world.updateMatrixWorld(true);const cam=this.roots.get(id).userData.camera,subject=this.roots.get(targetId),p=subject.localToWorld(V(...r.aim.localOffset)),eye=cam.getWorldPosition(V()),ndc=p.clone().project(cam);
      const error=Math.hypot((ndc.x*.5+.5-r.aim.screenPosition[0])*1920,(.5-ndc.y*.5-r.aim.screenPosition[1])*1080);
      if(!Number.isFinite(error)||ndc.z < -1||ndc.z>1)throw Error('Subject outside the camera clipping range at frame '+k+'.');
      if(error>report.worstErrorPx){report.worstErrorPx=error;report.worstFrame=k;}report.samples++;
      const q=cam.getWorldQuaternion(new T.Quaternion()).normalize(),direction=p.clone().sub(eye).normalize();
      if(last){report.travelMetres+=last.distanceTo(eye);report.peakDegreesPerFrame=Math.max(report.peakDegreesPerFrame,orientation.angleTo(q)/rad);
        const expected=new T.Quaternion().setFromUnitVectors(previousDirection,direction).multiply(orientation).normalize();
        report.maxTwistErrorDeg=Math.max(report.maxTwistErrorDeg,expected.angleTo(q)/rad);}
      last=eye;orientation=q;previousDirection=direction;
      const blocker=this.between(id,targetId,r.aim.localOffset);
      if(blocker){report.blockedFrames++;report.firstBlocker??={frame:k,name:blocker};}
    }}finally{if(original){this.sync(original,sel,f);if(v!==this.view)this.setView(v);}}
    // `problem` says what is wrong with the move itself, and what stands in its way when the move asks to see its subject.
    report.steady=report.worstErrorPx<=1&&report.peakDegreesPerFrame<90&&report.maxTwistErrorDeg<.1;report.passed=report.steady&&(!r.requireVisible||report.blockedFrames<=report.samples*MOSTLY_HIDDEN);
    report.problem=report.passed?'':report.peakDegreesPerFrame>=90?'it turns '+report.peakDegreesPerFrame.toFixed(1)+'° in one frame':report.maxTwistErrorDeg>=.1?'it twists by '+report.maxTwistErrorDeg.toFixed(2)+'°':!report.steady?'its subject is '+report.worstErrorPx.toFixed(2)+' px off its place in the picture at frame '+report.worstFrame:report.firstBlocker.name+' hides its subject from frame '+report.firstBlocker.frame+', for '+report.blockedFrames+' of '+report.samples+' frames';
    return report;
  }
  // What a ray meets, nearest first: solid things only, each with the object it belongs to and whether
  // that is `own` or a part of it.
  *solids(from,direction,near,far,own){
    const ray=new T.Raycaster(from,direction,near,far);
    for(const hit of ray.intersectObject(this.content,true)){if(!hit.object.isMesh)continue;let owner=null,visible=true,mine=false;
      for(let parent=hit.object;parent;parent=parent.parent){visible=visible&&parent.visible;if(parent===own)mine=true;if(!owner&&this.roots.get(parent.userData.id)===parent)owner=parent.userData.id;}
      const mat=Array.isArray(hit.object.material)?hit.object.material[hit.face?.materialIndex||0]:hit.object.material;
      if(visible&&mat?.visible&&!mat.transparent&&!(mat.transmission>0))yield {name:this.doc.objects.find(o=>o.id===owner)?.name||'geometry',mine,distance:hit.distance,z:hit.point.z};}
  }
  // The name of what stands between a camera and a point of an object at the frame last posed.
  between(cameraId,objectId,offset){
    this.world.updateMatrixWorld(true);const cam=this.roots.get(cameraId).userData.camera,subject=this.roots.get(objectId),p=subject.localToWorld(V(...offset)),eye=cam.getWorldPosition(V());
    for(let parent=subject;parent;parent=parent.parent)if(!parent.visible)return 'hidden subject';
    const {value:hit}=this.solids(eye,p.clone().sub(eye).normalize(),cam.near,eye.distanceTo(p)-.001,subject).next();
    return hit&&!hit.mine?hit.name:null;
  }
  // A camera that stands still, over the frames it films: for how much of the time its subject is in the
  // picture something hides it, and what.
  watch(doc,cameraId,{target,localOffset},from,to){
    const step=Math.max(1,Math.round((to-from)/24)),out={samples:0,blocked:0,by:'',seconds:0};
    for(let f=from;f<=to;f+=step){this.sync(doc,null,f);const p=this.inPicture(cameraId,target,localOffset);if(!p.ahead||p.x<0||p.x>1||p.y<0||p.y>1)continue;
      out.samples++;const by=this.between(cameraId,target,localOffset);if(by){out.blocked++;out.by||=by;}}
    out.seconds=Math.round(out.blocked*step/doc.fps*10)/10;out.mostly=out.blocked>out.samples*MOSTLY_HIDDEN;return out;
  }
  // How an object shows in a camera's picture at the frame last posed: null when no part of it is seen,
  // else the side a figure shows, 'front', 'back', 'left' or 'right' as it faces in the picture.
  shows(cameraId,objectId){
    this.world.updateMatrixWorld(true);const cam=this.roots.get(cameraId).userData.camera,root=this.roots.get(objectId),eye=cam.getWorldPosition(V()),box=new T.Box3().setFromObject(root),size=box.getSize(V());
    let seen=false;for(const z of [.08,.3,.5,.7,.93])for(const x of [.5,.3,.7]){if(seen)break;const p=box.min.clone().add(V(size.x*x,size.y*.5,size.z*z)),q=p.clone().project(cam);if(Math.abs(q.x)>.98||Math.abs(q.y)>.98||q.z<-1||q.z>1)continue;
      const {value:hit}=this.solids(eye,p.clone().sub(eye).normalize(),cam.near,eye.distanceTo(p)+size.length(),root).next();seen=!!hit?.mine;}
    if(!seen)return null;
    const at=root.getWorldPosition(V()),front=root.localToWorld(V(0,-1,0)).sub(at).setZ(0).normalize(),to=eye.clone().sub(at).setZ(0).normalize(),turn=front.dot(to);
    if(turn>.7)return 'front';if(turn<-.7)return 'back';return front.dot(V(1,0,0).applyQuaternion(cam.getWorldQuaternion(new T.Quaternion())))<0?'left':'right';
  }
  // Who a clip shows, by where they stand in it: the fewest moments that hold everyone it shows, each
  // with its people from left to right. `at` is how far into the clip, 0 to 1.
  lineup(doc,people,cameraId=null){
    const step=Math.max(1,Math.round(doc.fps/2)),moments=[],out=[];
    for(let f=doc.start;f<=doc.end;f+=step){this.sync(doc,null,f);const id=cameraId||cameraAt(doc,f),cam=this.roots.get(id).userData.camera;
      const names=people.filter(p=>this.shows(id,p.id)).map(p=>({name:p.name,x:new T.Box3().setFromObject(this.roots.get(p.id)).getCenter(V()).project(cam).x})).sort((a,b)=>a.x-b.x).map(p=>p.name);
      moments.push({at:(f-doc.start)/(doc.end-doc.start),names});}
    const left=new Set(moments.flatMap(m=>m.names));
    while(left.size){let best=null,most=0;for(const m of moments){const n=m.names.filter(x=>left.has(x)).length;if(n>most||(n===most&&n&&m.names.length>best.names.length)){best=m;most=n;}}out.push(best);best.names.forEach(n=>left.delete(n));}
    return out.sort((a,b)=>a.at-b.at);
  }
  // The one thing close to a camera that fills its picture at the frame last posed.
  filledBy(cameraId){
    this.world.updateMatrixWorld(true);const cam=this.roots.get(cameraId).userData.camera,eye=cam.getWorldPosition(V()),met=new Map();let rays=0;
    for(const x of [-.8,-.4,0,.4,.8])for(const y of [-.8,-.4,0,.4,.8]){rays++;const {value:hit}=this.solids(eye,V(x,y,.5).unproject(cam).sub(eye).normalize(),cam.near,CLOSE,null).next();if(hit)met.set(hit.name,(met.get(hit.name)||0)+1);}
    return [...met].find(([,n])=>n>=rays*.9)?.[0]||null;
  }
  // Whether feet stand on something at the frame last posed: null when they do or nothing is there at
  // all, else the closest surface above or below them. `own` is what moves with them.
  footing(objectId,own){
    this.world.updateMatrixWorld(true);const feet=this.roots.get(objectId).getWorldPosition(V());let best=null;
    for(const hit of this.solids(feet.clone().add(V(0,0,1.2)),V(0,0,-1),0,1000,this.roots.get(own))){if(hit.mine)continue;const off=Math.abs(hit.z-feet.z);if(off<=STEP)return null;if(!best||off<best.off)best={off,name:hit.name,z:hit.z,feet:feet.z};}
    return best;
  }
  // Where a point of an object stands in a camera's picture at the frame last posed: x and y from the
  // top left, 0 to 1, and whether the camera sees that far.
  inPicture(cameraId,objectId,offset=[0,0,0]){
    this.world.updateMatrixWorld(true);const p=this.roots.get(objectId).localToWorld(V(...offset)).project(this.roots.get(cameraId).userData.camera);
    return {x:p.x*.5+.5,y:.5-p.y*.5,ahead:p.z>-1&&p.z<1};
  }
}
