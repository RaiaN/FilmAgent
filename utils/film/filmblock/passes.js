import * as T from 'three';
import {subtree} from './model.js';

export const passes={lit:'Lit',depth:'Depth',ids:'Object IDs',matte:'Selection matte',albedo:'Base color',clay:'Clay'};
export const defaults=()=>({pass:'lit',depthNear:.1,depthFar:60,depthCurve:'linear',throughGlass:false});
export function checkPass(s){
  if(!Object.hasOwn(passes,s.pass)||!['linear','inverse'].includes(s.depthCurve)||typeof s.throughGlass!=='boolean'||!Number.isFinite(s.depthNear)||!Number.isFinite(s.depthFar)||s.depthNear<.001||s.depthFar<=s.depthNear||s.depthFar>100000)throw Error('Choose a valid pass and a depth range with 0 < near < far (metres).');
}
export function palette(objects){
  const used=new Set([0]),map=new Map();for(const o of [...objects].sort((a,b)=>a.id.localeCompare(b.id))){
    let h=2166136261;for(const c of o.id)h=Math.imul(h^c.charCodeAt(0),16777619);let n=(h>>>0)&0xffffff;while(used.has(n))n=(n+1)&0xffffff;
    used.add(n);map.set(o.id,n);}return map;
}
const uvVert='varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}';
const copyFrag='varying vec2 coord;uniform sampler2D img;void main(){gl_FragColor=vec4(texture2D(img,coord).rgb,1.);}';
const modeIndex={depth:1,ids:3,matte:4,albedo:5,clay:6,fit:7};
const finish=`
if(fMode==1){float d=clamp(fZ,fRange.x,fRange.y);
 float x=fInverse?(1./d-1./fRange.y)/(1./fRange.x-1./fRange.y):1.-(d-fRange.x)/(fRange.y-fRange.x);
 gl_FragColor=vec4(vec3(x),1.);}
else if(fMode==3){gl_FragColor=vec4(fID,1.);}
else if(fMode==4){gl_FragColor=vec4(vec3(fSelected),1.);}
else if(fMode==5){gl_FragColor=sRGBTransferOETF(vec4(diffuseColor.rgb,1.));}
else if(fMode==6){vec3 n=normalize(fNormal)*(gl_FrontFacing?1.:-1.);float l=.28+.53*max(0.,dot(n,normalize(vec3(-.45,.68,.68))))+.12*max(0.,n.y);gl_FragColor=vec4(vec3(l),1.);}
else{float q=floor(clamp(fZ/fClip,0.,1.)*16777215.+.5);gl_FragColor=vec4(floor(q/65536.),mod(floor(q/256.),256.),mod(q,256.),255.)/255.;}
}`;
export class RenderPasses{
  constructor(){
    this.geom=new T.WebGLRenderTarget(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,depthBuffer:true});this.cache=new WeakMap();
    this.global={fMode:{value:1},fRange:{value:new T.Vector2()},fInverse:{value:false},fClip:{value:10000}};
    this.copy=new T.ShaderMaterial({uniforms:{img:{value:null}},vertexShader:uvVert,fragmentShader:copyFrag,depthTest:false,depthWrite:false});
    this.screen=new T.Scene();this.quad=new T.Mesh(new T.PlaneGeometry(2,2),this.copy);this.screen.add(this.quad);this.cam=new T.Camera();
  }
  material(src,owner,tint,id,selected,skip){
    let by=this.cache.get(src);if(!by)this.cache.set(src,by=new Map());let m=by.get(owner);
    if(!m){
      m=new T.MeshBasicMaterial({side:src.side,vertexColors:!!src.vertexColors,map:src.map||null,alphaMap:src.alphaMap||null,alphaTest:src.alphaTest||0,toneMapped:false});
      const uniforms={...this.global,fID:{value:new T.Vector3()},fSelected:{value:0}};
      m.onBeforeCompile=s=>{
        Object.assign(s.uniforms,uniforms);
        s.vertexShader='varying vec3 fNormal; varying float fZ;\n'+s.vertexShader.replace('#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )','#if 1').replace('#include <project_vertex>','#include <project_vertex>\nfNormal=transformedNormal;fZ=-mvPosition.z;');
        s.fragmentShader='varying vec3 fNormal; varying float fZ; uniform vec2 fRange; uniform bool fInverse; uniform int fMode; uniform float fClip,fSelected;uniform vec3 fID;\n'+s.fragmentShader.split('vec3 outgoingLight =')[0]+finish;
      };m.customProgramCacheKey=()=>'form-guide-v1';m.userData.passUniforms=uniforms;by.set(owner,m);
    }
    m.color.copy(src.color||src.uniforms?.tint?.value||tint);m.opacity=src.opacity??1;
    m.visible=src.visible!==false&&!skip;m.userData.passUniforms.fSelected.value=selected?1:0;
    m.userData.passUniforms.fID.value.set((id>>16&255)/255,(id>>8&255)/255,(id&255)/255);return m;
  }
  blit(renderer,texture){this.copy.uniforms.img.value=texture;this.quad.material=this.copy;renderer.render(this.screen,this.cam);}
  image(v,c,s,w,h){
    const r=v.render,world=v.world,original=r.getRenderTarget(),clear=r.getClearColor(new T.Color()),alpha=r.getClearAlpha(),oldBg=world.background;
    const vp=r.getViewport(new T.Vector4()),sc=r.getScissor(new T.Vector4()),scTest=r.getScissorTest(),hidden=[],changed=[],white=new T.Color(1,1,1);
    const hide=o=>{if(o&&o.visible){hidden.push(o);o.visible=false;}};
    const pass=s.pass,target=this.geom;target.setSize(w,h);const selection=pass==='matte'&&v.selected?subtree(v.doc,v.selected):new Set();
    if(this.doc!==v.doc){this.doc=v.doc;this.ids=palette(v.doc.objects);}
    this.global.fMode.value=modeIndex[pass]||0;this.global.fRange.value.set(s.depthNear,s.depthFar);this.global.fInverse.value=s.depthCurve==='inverse';this.global.fClip.value=c.far;
    try{
      hide(v.gizmo.getHelper());hide(v.outline);hide(v.floor);
      const walk=(node,id,surface)=>{if(v.roots.get(node.userData.id)===node){id=node.userData.id;surface=node.userData.surface;hide(node.userData.marker);}
        if(!node.visible)return;
        if(pass!=='lit'&&node.isMesh){const src=node.material,one=m=>this.material(m,id,white,this.ids.get(id)||0,selection.has(id),surface==='ripple'||(s.throughGlass&&(m.transparent||m.transmission>0||surface==='water'||surface==='bubble')));
          changed.push([node,src]);node.material=Array.isArray(src)?src.map(one):one(src);}
        if(pass!=='lit'&&(node.isLine||node.isPoints)){hide(node);return;}
        for(const child of node.children)walk(child,id,surface);
      };walk(v.content,null,null);
      if(pass!=='lit'){world.background=null;r.setClearColor(0,0);}
      r.setRenderTarget(target);r.clear();r.render(world,c);
      return target;
    }finally{
      for(const [mesh,src] of changed)mesh.material=src;for(const o of hidden)o.visible=true;world.background=oldBg;
      r.setClearColor(clear,alpha);r.setRenderTarget(original);r.setViewport(vp);r.setScissor(sc);r.setScissorTest(scTest);
    }
  }
  // How near and far the surfaces in a camera's picture are, in metres: null when there are none.
  range(v,c){
    const t=this.image(v,c,{...v.guides,pass:'fit'},192,108),pixels=new Uint8Array(192*108*4);v.render.readRenderTargetPixels(t,0,0,192,108,pixels);
    const ds=[];for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>127)ds.push((pixels[i]*65536+pixels[i+1]*256+pixels[i+2])*c.far/16777215);
    if(!ds.length)return null;ds.sort((a,b)=>a-b);const near=ds[Math.floor((ds.length-1)*.005)],far=ds[Math.ceil((ds.length-1)*.995)],pad=Math.max(.05,(far-near)*.04);
    return {depthNear:Math.max(.001,Math.floor((near-pad)*100)/100),depthFar:Math.ceil((far+pad)*100)/100};
  }
  fit(v){const r=this.range(v,v.activeCamera());if(!r)throw Error('No visible surfaces to fit.');return r;}
}
// Depth opens with the range of the whole film, measured by `filmRange`, until a range is set by hand.
export const unranged=s=>{const d=defaults();return s.depthNear===d.depthNear&&s.depthFar===d.depthFar;};
export function shadingControls(v,set,say,filmRange){
  const $=id=>document.getElementById(id),menu=$('render-pass');for(const [k,name] of Object.entries(passes))menu.add(new Option(name,k));
  const sync=()=>{const s=v.guides;menu.value=s.pass;$('depth-tools').hidden=s.pass!=='depth';$('depth-near').value=s.depthNear;$('depth-far').value=s.depthFar;$('depth-curve').value=s.depthCurve;$('depth-glass').checked=s.throughGlass;};
  const apply=fn=>{try{set(fn());v.render.domElement.focus({preventScroll:true});}catch(e){say(e.message);sync();}};
  menu.onchange=()=>{apply(()=>({pass:menu.value,...(menu.value==='depth'&&unranged(v.guides)?filmRange():{})}));if(menu.value==='matte'&&!v.selected)say('Select an object or group to see its matte.');};
  $('depth-fit').onclick=()=>apply(()=>v.passes.fit(v));$('depth-curve').onchange=e=>apply(()=>({depthCurve:e.target.value}));
  $('depth-glass').onchange=e=>apply(()=>({throughGlass:e.target.checked}));
  for(const [id,key] of [['depth-near','depthNear'],['depth-far','depthFar']])$(id).onchange=e=>apply(()=>({[key]:e.target.valueAsNumber}));
  sync();return {sync};
}
