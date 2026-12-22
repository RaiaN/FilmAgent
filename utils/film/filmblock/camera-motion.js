import * as T from 'three';
import {value} from './model.js';
import {filmSpec} from './camera-contract.js';
const V=(...v)=>new T.Vector3(...v),Q=()=>new T.Quaternion(),M=()=>new T.Matrix4(),rad=Math.PI/180,up=V(0,0,1);
function authored(o,f){const xyz=c=>['x','y','z'].map(a=>value(o,c+a,f));
  return M().compose(V(...xyz('p')),Q().setFromEuler(new T.Euler(...xyz('r').map(v=>v*rad),'XYZ')),V(...xyz('s')));}
function world(o,by,f){const chain=[];for(let p=o;p;p=by.get(p.parent))chain.push(p);const m=M();for(const p of chain.reverse())m.multiply(authored(p,f));return m;}
const pos=m=>V().setFromMatrixPosition(m);
const forward=V(0,0,-1),rightAxis=V(1,0,0),cache=new WeakMap();
function level(dir,initial){
  let right=dir.clone().cross(up);if(right.lengthSq()<1e-12){right=rightAxis.clone().applyQuaternion(initial);right.addScaledVector(dir,-right.dot(dir));if(right.lengthSq()<1e-12)right=V(0,1,0).cross(dir);}
  right.normalize();return Q().setFromRotationMatrix(M().makeBasis(right,right.clone().cross(dir).normalize(),dir.clone().negate()));
}
const roll=(q,d)=>q.multiply(Q().setFromAxisAngle(forward,d*rad)).normalize();
const localRotation=(o,by,f,q)=>o.parent?Q().setFromRotationMatrix(world(by.get(o.parent),by,f)).invert().multiply(q).normalize():q.clone();
// Head orientation is expressed in world space; rotation channels are local XYZ.
export function orientCamera(o,by,f,op){
  for(let p=o;p;p=by.get(p.parent)){if(p!==o&&p.cameraMove)throw Error('Orient camera requires a parent without a live camera constraint.');if(p.s.some(v=>Math.abs(v-1)>1e-7)||['sx','sy','sz'].some(c=>p.keys[c]?.length))throw Error('Orient camera requires unit scale on the camera and its parent chain.');}
  let q;
  if(op.aim){const m=world(o,by,f),p=V(...op.aim.localOffset).applyMatrix4(world(by.get(op.aim.target),by,f)),dir=p.sub(pos(m));
    if(dir.length()<filmSpec.near)throw Error('Aim point is too close to the lens.');
    const [x,y]=op.aim.screenPosition??[.5,.5],h=filmSpec.sensorWidthMm/(2*o.lens);
    q=level(dir.normalize(),Q().setFromRotationMatrix(m)).multiply(Q().setFromUnitVectors(V((2*x-1)*h,(1-2*y)*h/filmSpec.aspect,-1).normalize(),forward));
  }else q=Q().setFromAxisAngle(up,-op.panDegrees*rad).multiply(Q().setFromAxisAngle(rightAxis,(90+op.tiltDegrees)*rad));
  return new T.Euler().setFromQuaternion(localRotation(o,by,f,roll(q,op.rollDegrees)),'XYZ').toArray().slice(0,3).map(v=>v/rad);
}
function trajectory(o,by){
  const r=o.cameraMove,[a,b]=r.frames,subject=by.get(r.aim.target),anchor=k=>V(...r.aim.localOffset).applyMatrix4(world(subject,by,k));
  const base=world(o,by,a),initial=Q().setFromRotationMatrix(base),origin=pos(base),firstAim=anchor(a),[x,y]=r.aim.screenPosition,h=filmSpec.sensorWidthMm/(2*o.lens);
  const ray=V((2*x-1)*h,(1-2*y)*h/filmSpec.aspect,-1).normalize(),states=[];
  function sample(k,prev){const t=(k-a)/(b-a),u=r.move.ease==='smooth'?t*t*(3-2*t):t,eye=origin.clone(),aim=anchor(k);
    if(r.move.type==='follow')eye.add(aim.clone().sub(firstAim));
    else if(r.move.type==='truck'||r.move.type==='dolly')eye.addScaledVector((r.move.type==='truck'?rightAxis:forward).clone().applyQuaternion(initial),u*r.move.distance);
    const dir=aim.clone().sub(eye);if(dir.length()<filmSpec.near)throw Error('Camera meets its aim point at frame '+k+'.');dir.normalize();
    let rot;if(!prev){rot=roll(level(dir,initial),r.rollDegrees??0).multiply(Q().setFromUnitVectors(ray,forward));}
    else{if(dir.dot(prev.dir)<-1+1e-9)throw Error('Aim reverses 180° at frame '+k+'; choose an intermediate target or change the path.');
      rot=Q().setFromUnitVectors(prev.dir,dir).multiply(prev.rot);}
    return {eye,aim,dir,rot:rot.normalize()};}
  return k=>{const index=Math.floor(k)-a;while(states.length<=index){const i=states.length;states.push(sample(a+i,states[i-1]));}
    return Number.isInteger(k)?states[index]:sample(k,states[index]);};
}
export function solveCamera(o,by,f,immutableDoc=null){
  const [a,b]=o.cameraMove.frames;let curves=immutableDoc&&cache.get(immutableDoc);if(!curves&&immutableDoc){curves=new Map();cache.set(immutableDoc,curves);}
  let evalAt=curves?.get(o.id);if(!evalAt){evalAt=trajectory(o,by);curves?.set(o.id,evalAt);}
  const {eye,rot,aim}=evalAt(Math.min(b,Math.max(a,f))),p=eye.clone();if(o.parent)p.applyMatrix4(world(by.get(o.parent),by,f).invert());
  return {p,q:localRotation(o,by,f,rot),eye,rot,aim};
}
export function bakeCamera(o,by){
  const values=[],scope={};let prev=null;
  for(let f=o.cameraMove.frames[0];f<=o.cameraMove.frames[1];f++){const s=solveCamera(o,by,f,scope);let r=new T.Euler().setFromQuaternion(s.q,'XYZ').toArray().slice(0,3).map(v=>v/rad);
    if(prev){const wrap=e=>e.map((v,i)=>v+360*Math.round((prev[i]-v)/360)),dist=e=>e.reduce((n,v,i)=>n+(v-prev[i])**2,0);r=[wrap(r),wrap([r[0]+180,180-r[1],r[2]+180])].sort((x,y)=>dist(x)-dist(y))[0];}
    prev=r;values.push({f,values:[...s.p.toArray(),...r]});}return values;
}
