import * as T from 'three';
import {Stage,V,rad,loadAsset} from './stage.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {validateBytes} from 'gltf-validator';
import {bytesOf} from './embedded.js';
import {RenderPasses,defaults} from './passes.js';

function floor(){
  const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{stepSize:{value:1}},vertexShader:`varying vec3 point;void main(){point=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);}`,
  fragmentShader:`varying vec3 point;uniform float stepSize;
    float grid(vec2 xy){vec2 a=abs(fract(xy-.5)-.5)/max(fwidth(xy),vec2(.00001));return 1.-min(min(a.x,a.y),1.);}
    void main(){vec2 p=point.xy/stepSize;float d=length(cameraPosition-point);float fade=1.-smoothstep(23.,110.,d/stepSize);
    float major=grid(p*.2),minor=grid(p);float ax=1.-smoothstep(.3,1.4,abs(p.y)/max(fwidth(p.y),.00001));
    float ay=1.-smoothstep(.3,1.4,abs(p.x)/max(fwidth(p.x),.00001));vec3 col=mix(vec3(.39,.44,.48),vec3(.66,.39,.40),ax);col=mix(col,vec3(.39,.60,.43),ay);
    gl_FragColor=vec4(col,fade*max(max(minor*.26,major*.45),max(ax,ay)*.83));}`});
  const mesh=new T.Mesh(new T.PlaneGeometry(20000,20000),mat);mesh.renderOrder=-1;return mesh;
}
export class Viewport extends Stage{
  constructor(host,cb){
    super();this.host=host;this.cb=cb;this.world.background=new T.Color('#2b2f36');
    this.floor=floor();this.world.add(this.floor);this.camera=new T.PerspectiveCamera(40,1,.025,10000);this.camera.position.set(7,-9,6);this.camera.lookAt(0,0,0);
    this.ortho=new T.OrthographicCamera(-6,6,5,-5,.01,10000);
    this.render=new T.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});this.render.setPixelRatio(Math.min(devicePixelRatio,2));
    this.render.outputColorSpace=T.SRGBColorSpace;host.prepend(this.render.domElement);this.render.domElement.tabIndex=0;
    this.orbit=new OrbitControls(this.camera,this.render.domElement);this.orbit.maxDistance=5000;this.orbit.minDistance=.08;
    this.orbit.maxPolarAngle=Math.PI;this.orbit.update();this.orbit.addEventListener('change',()=>{this.repaint();});
    this.overlay=new T.Scene();this.gizmo=new TransformControls(this.camera,this.render.domElement);this.gizmo.setSize(.78);this.overlay.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('mouseDown',()=>{this.drag=this.cb.begin();});
    this.gizmo.addEventListener('dragging-changed',e=>{this.orbit.enabled=!e.value&&!this.film();});
    this.gizmo.addEventListener('objectChange',()=>{if(this.drag&&this.gizmo.object)this.cb.gesture(this.transform(this.gizmo.object));this.repaint();});
    this.gizmo.addEventListener('mouseUp',()=>{this.cb.end();this.drag=false;this.justDragged=true;});
    this.outline=new T.Box3Helper(new T.Box3(),0xff9626);this.outline.material.transparent=true;this.outline.material.opacity=.78;this.outline.visible=false;this.overlay.add(this.outline);
    this.mode='translate';this.grid=true;this.guides=defaults();this.passes=new RenderPasses();
    const canvas=this.render.domElement;let down;
    canvas.addEventListener('pointercancel',()=>{if(this.drag)this.cb.cancel();},true);
    canvas.addEventListener('pointerdown',e=>{this.justDragged=false;if(e.button===0)down=[e.clientX,e.clientY];});
    canvas.addEventListener('pointerup',e=>{if(!down||this.justDragged||this.drag||this.gizmo.axis||e.button!==0)return;
      if(Math.hypot(e.clientX-down[0],e.clientY-down[1])<4)this.pick(e);down=null;});
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(host);this.resize();
  }
  transform(root){return {p:root.position.toArray(),r:[root.rotation.x/rad,root.rotation.y/rad,root.rotation.z/rad],s:root.scale.toArray()};}
  newCam(){
    const c=this.activeCamera();const q=c.getWorldQuaternion(new T.Quaternion()),r=new T.Euler().setFromQuaternion(q);
    return {p:c.getWorldPosition(V()).toArray(),r:[r.x/rad,r.y/rad,r.z/rad]};
  }
  dropped(root){if(this.gizmo.object===root)this.gizmo.detach();}
  synced(){this.updateGizmo();this.repaint();}
  activeCamera(){return this.film()?this.roots?.get(this.view.slice(7))?.userData.camera||this.camera:this.view==='perspective'?this.camera:this.ortho;}
  async prepare(doc){for(const o of doc.objects)if(o.kind==='Model')await loadAsset(doc.assets[o.asset]);}
  async prepareReview(before,after){const seen=new Set(Object.values(before.assets));for(const bytes of new Set(Object.values(after.assets)))if(!seen.has(bytes)){
    const report=await validateBytes(bytesOf(bytes),{maxIssues:0,externalResourceFunction:()=>Promise.reject(Error('Embed all resources.'))});
    if(report.issues.numErrors){const first=report.issues.messages.find(m=>m.severity===0);throw Error('Invalid embedded edit: '+(first?.pointer||'')+' '+(first?.message||'Invalid glTF.'));}
    await loadAsset(bytes);
  }}
  updateGizmo(){
    const root=this.roots.get(this.selected);let visible=!!root;
    for(let p=root;p;p=p.parent)visible=visible&&p.visible;
    const enabled=visible&&!this.film()&&!this.playing&&!this.previewing;
    if(enabled&&this.mode!=='select'){this.gizmo.setMode(this.mode);if(this.gizmo.object!==root)this.gizmo.attach(root);}
    else if(this.gizmo.object)this.gizmo.detach();
    this.outline.visible=enabled;
  }
  resize(){const w=this.host.clientWidth,h=this.host.clientHeight;if(!w||!h)return;this.render.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    this.ortho.left=-this.ortho.top*w/h;this.ortho.right=-this.ortho.left;this.ortho.updateProjectionMatrix();this.repaint();}
  setView(view){
    this.view=view;const c=this.activeCamera();
    if(!this.film()&&view!=='perspective'){
      const pos={front:[0,-1,0],back:[0,1,0],right:[1,0,0],left:[-1,0,0],top:[0,0,1],bottom:[0,0,-1]}[view]||[0,-1,0];
      const d=this.camera.position.distanceTo(this.orbit.target);this.ortho.position.copy(this.orbit.target).addScaledVector(V(...pos),d);
      this.ortho.up.set(...(pos[2]?[0,pos[2],0]:[0,0,1]));this.ortho.lookAt(this.orbit.target);this.ortho.top=d*.36;this.ortho.bottom=-this.ortho.top;this.ortho.zoom=1;
    }
    this.orbit.object=c;this.orbit.enabled=!this.film();this.orbit.enableRotate=view==='perspective';this.gizmo.camera=c;
    if(!this.film())this.orbit.update();
    for(const r of this.roots.values())if(r.userData.marker)r.userData.marker.visible=!this.film();
    this.updateGizmo();this.resize();
    document.getElementById('view-label').textContent=this.film()?'Camera view · 16:9':view==='perspective'?'User perspective':`${view[0].toUpperCase()+view.slice(1)} orthographic`;
  }
  focus(){
    if(this.film())this.cb.view('perspective');
    const root=this.roots.get(this.selected)||this.content,box=new T.Box3().setFromObject(root),center=box.isEmpty()?V():box.getCenter(V()),size=box.isEmpty()?3:Math.max(.3,box.getSize(V()).length());
    const c=this.activeCamera(),dir=c.position.clone().sub(this.orbit.target).normalize();this.orbit.target.copy(center);c.position.copy(center).addScaledVector(dir,size*1.5);
    if(c.isOrthographicCamera){c.top=size*.63;c.bottom=-c.top;c.zoom=1;this.resize();}this.orbit.update();this.repaint();
  }
  pick(e){
    if(this.film()||this.previewing)return;const r=this.render.domElement.getBoundingClientRect();
    const ray=new T.Raycaster();ray.params.Line.threshold=.15;ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),this.activeCamera());
    for(const hit of ray.intersectObject(this.content,true)){
      let p=hit.object,selected=null,ok=true;while(p){if(!selected&&p.userData.id)selected=p.userData.id;ok=ok&&p.visible;p=p.parent;}
      if(ok&&selected){this.cb.select(selected);return;}
    }this.cb.select(null);
  }
  repaint(){
    if(!this.render||!this.roots||this.queued)return;this.queued=true;requestAnimationFrame(()=>{this.queued=false;this.paint();});
  }
  // The depth range of a clip's frames, each through its camera: one for all of them, so a thing that
  // stands still keeps its grey. Null when no frame shows a surface.
  clipRange(frames,cameraOf){
    const {doc,selected,frame:previous}=this,met=[];
    try{for(const f of frames){this.sync(doc,selected,f);this.world.updateMatrixWorld(true);const c=this.roots.get(cameraOf(f))?.userData.camera,r=c&&this.passes.range(this,c);if(r)met.push(r);}}
    finally{this.sync(doc,selected,previous);}
    return met.length?{depthNear:Math.min(...met.map(r=>r.depthNear)),depthFar:Math.max(...met.map(r=>r.depthFar))}:null;
  }
  takeFrame(frame,cameraId){
    const {doc,selected,frame:previous}=this;
    if(!cameraId||!this.roots.get(cameraId)?.userData.camera)throw Error('Choose an existing scene camera.');
    try{if(frame!==previous)this.sync(doc,selected,frame);return this.litEvidence(frame,null,false,1280,cameraId,.92,this.guides);}
    finally{if(frame!==previous)this.sync(doc,selected,previous);}
  }
  litEvidence(frame,shot=null,useViewport=false,size=640,explicitCamera=null,quality=.70,guides=null){
    const doc=this.doc,sel=this.selected,f=this.frame,r=this.render;
    if(!doc?.objects.length)return null;
    const cameraId=explicitCamera??(this.film()?this.view.slice(7):useViewport?null:doc.camera),source=this.roots.get(cameraId)?.userData.camera||this.activeCamera();
    this.world.updateMatrixWorld(true);source.updateWorldMatrix(true,false);
    if(!shot){const c=source.clone(false);source.matrixWorld.decompose(c.position,c.quaternion,c.scale);c.updateMatrixWorld(true);
      const ratio=source.isPerspectiveCamera?source.aspect:(source.right-source.left)/(source.top-source.bottom);
      shot={camera:c,label:doc.objects.find(o=>o.id===cameraId)?.name||this.view,frame,w:Math.max(1,Math.round(size*Math.min(1,ratio))),h:Math.max(1,Math.round(size*Math.min(1,1/ratio)))};}
    const {w,h}=shot,target=new T.WebGLRenderTarget(w,h);target.texture.colorSpace=T.SRGBColorSpace;
    const prev=r.getRenderTarget(),vp=r.getViewport(new T.Vector4()),sc=r.getScissor(new T.Vector4()),st=r.getScissorTest(),hidden=[];
    try{if(f!==shot.frame)this.sync(doc,sel,shot.frame);
      for(const obj of [this.floor,...Array.from(this.roots.values(),o=>o.userData.marker)])if(obj?.visible){hidden.push(obj);obj.visible=false;}
      let shown=target;
      if(guides&&guides.pass!=='lit')shown=this.passes.image(this,shot.camera,guides,w,h);
      else{r.setRenderTarget(target);r.clear();r.render(this.world,shot.camera);}
      const raw=new Uint8Array(w*h*4);r.readRenderTargetPixels(shown,0,0,w,h,raw);
      const cv=document.createElement('canvas');cv.width=w;cv.height=h;const ctx=cv.getContext('2d'),d=ctx.createImageData(w,h);
      for(let y=0;y<h;y++)d.data.set(raw.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4);ctx.putImageData(d,0,0);
      return {shot,url:cv.toDataURL('image/jpeg',quality)};
    }finally{for(const obj of hidden)obj.visible=true;r.setRenderTarget(prev);r.setViewport(vp);r.setScissor(sc);r.setScissorTest(st);target.dispose();if(f!==shot.frame)this.sync(doc,sel,f);}
  }
  paint(){
    const c=this.activeCamera(),w=this.host.clientWidth,h=this.host.clientHeight;if(!w||!h)return;
    const dist=this.film()?10:c.position.distanceTo(this.orbit.target)/(c.zoom||1);
    const step=10**Math.floor(Math.log10(Math.max(.001,dist)/3.5));
    this.floor.material.uniforms.stepSize.value=step;this.floor.visible=this.grid&&!this.film();
    document.getElementById('view-meta').textContent=this.film()?'16:9':`${+step.toPrecision(3)} m grid`;
    this.world.updateMatrixWorld(true);const root=this.roots.get(this.selected);
    if(root&&this.outline.visible){this.outline.box.setFromObject(root);if(this.outline.box.isEmpty())this.outline.box.setFromCenterAndSize(root.getWorldPosition(V()),V(.35,.35,.35));}
    this.render.setScissorTest(false);this.render.setViewport(0,0,w,h);
    if(this.film()){
      const ww=Math.min(w,h*16/9),hh=ww*9/16;this.render.setClearColor(0x171a1e);this.render.clear();
      this.render.setViewport((w-ww)/2,(h-hh)/2,ww,hh);this.render.setScissor((w-ww)/2,(h-hh)/2,ww,hh);this.render.setScissorTest(true);
    }if(this.guides.pass==='lit')this.render.render(this.world,c);
    else{const vw=this.film()?Math.min(w,h*16/9):w,vh=this.film()?vw*9/16:h,dpr=this.render.getPixelRatio();
      const target=this.passes.image(this,c,this.guides,Math.max(1,Math.round(vw*dpr)),Math.max(1,Math.round(vh*dpr)));this.passes.blit(this.render,target.texture);}
    if(!this.film()&&(this.outline.visible||this.gizmo.object)){this.render.autoClear=false;try{this.render.clearDepth();this.render.render(this.overlay,c);}finally{this.render.autoClear=true;}}
    this.render.setScissorTest(false);
    const q=c.getWorldQuaternion(new T.Quaternion()).invert();
    const list=[['X','right',V(1,0,0),'#d28c8e'],['Y','back',V(0,1,0),'#9fcb92'],['Z','top',V(0,0,1),'#92bce4']].map(([name,view,v,color])=>({name,view,v:v.applyQuaternion(q),color})).sort((a,b)=>a.v.z-b.v.z);
    document.getElementById('compass').innerHTML=`<svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="3" fill="#bfc6cb"/>${list.map(({name,view,v,color})=>`<g data-view="${view}"><path d="M36 36L${36+v.x*24} ${36-v.y*24}" stroke="${color}" stroke-width="1.6"/><circle cx="${36+v.x*24}" cy="${36-v.y*24}" r="7" fill="${color}"/><text x="${36+v.x*24}" y="${36-v.y*24}">${name}</text></g>`).join('')}</svg>`;
  }
}
