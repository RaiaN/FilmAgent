import * as T from 'three';

// A procedural light projection onto submerged receivers, not a screen overlay.
// Metric coordinates keep the ripples the same size on the floor and on the walls.
const vertex=`varying vec3 wp,wn;varying vec2 localP;
void main(){vec4 p=modelMatrix*vec4(position,1.);wp=p.xyz;localP=position.xy;
wn=transpose(mat3(viewMatrix))*normalMatrix*normal;
gl_Position=projectionMatrix*viewMatrix*p;}`;
const common=`uniform vec3 tint; uniform float seconds,frequency,strength,speed;
varying vec3 wp,wn;varying vec2 localP;
vec2 rnd(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
float caustic(vec2 p,float t){
  p+=.29*vec2(sin(p.y*1.6+t)*.7+sin(p.x*.9-t*.8)*.35,cos(p.x*1.5-t)*.65+sin(p.y*.8+t)*.4);
  vec2 cell=floor(p),uv=fract(p);float first=8.,second=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j));
    vec2 seed=.5+.32*sin(6.283185*rnd(cell+g)+t);
    float d=length(g+seed-uv);second=min(second,max(first,d));first=min(first,d);}
  float edge=second-first,aa=max(.008,fwidth(edge));
  return (1.-smoothstep(.012,.075+aa,edge))*.85+.19*exp(-edge*8.);
}
vec2 slope(vec2 p,float t){return vec2(.072*cos(2.3*p.x+1.6*p.y+t)+.035*cos(-1.1*p.x+5.1*p.y-2.*t),
 .052*cos(2.3*p.x+1.6*p.y+t)+.086*cos(4.1*p.y-.9*p.x-t)+.032*sin(p.x*4.7+t));}
void main(){vec3 N=normalize(wn),V=normalize(cameraPosition-wp);float t=seconds*speed*1.256637;
vec3 col;float alpha=1.;`;
const parts={
  ripple:`float r=length(localP);if(r>=1.) discard;
    float phase=(r+.015*sin(localP.x*10.+t)*sin(localP.y*12.-t))*frequency*12.-t*3.;
    float ridge=pow(.5+.5*cos(phase),11.);float envelope=smoothstep(.045,.22,r)*(1.-smoothstep(.44,1.,r));
    col=mix(tint,vec3(.83,.97,.93),.57);alpha=clamp(ridge*envelope*.50*strength,0.,.85);`,
  caustics:`vec2 p=(wp.xy+wp.z*vec2(.47,.68))*frequency;
    float a=caustic(p,t),b=caustic(p*1.06+vec2(.13,-.11),-t);
    vec2 tile=abs(fract((wp.xy+wp.z*vec2(1.0,.7))*2.6+.5)-.5);
    float grout=1.-smoothstep(.009,.033,min(tile.x,tile.y));
    col=tint*(.78+.23*max(N.z,0.))*(1.-.20*grout)+vec3(.26,.63,.53)*strength*(.62*a+.44*a*b+.13*b);
  `,
  water:`vec2 p=wp.xy*frequency,ds=slope(p,t)*strength;N=normalize(N+vec3(ds,0.));
    float fres=.025+.975*pow(1.-clamp(dot(N,V),0.,1.),4.);
    vec3 R=reflect(-V,N);float flash=pow(max(dot(R,normalize(vec3(-.38,-.36,.85))),0.),95.);
    col=mix(tint,vec3(.66,.88,.98),fres*.93)+vec3(.98,.86,.55)*flash*strength;
    alpha=clamp(.12+.53*fres+.29*flash,.09,.87);
  `,
  bubble:`float rim=pow(1.-abs(dot(N,V)),2.0);float glint=pow(max(dot(reflect(-V,N),normalize(vec3(-.55,-.4,.72))),0.),22.);
    col=mix(tint,vec3(.80,.99,1.),rim)+vec3(1.,.95,.82)*glint*strength;
    alpha=clamp(.12+.75*rim+.88*glint,.10,.97);
  `
};
export function makeSurface(kind){
  if(!Object.hasOwn(parts,kind))return new T.MeshStandardMaterial({side:T.DoubleSide});
  return new T.ShaderMaterial({uniforms:{tint:{value:new T.Color()},seconds:{value:0},speed:{value:1},frequency:{value:1},strength:{value:1}},
    vertexShader:vertex,fragmentShader:common+parts[kind]+`gl_FragColor=vec4(col,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`,transparent:kind!=='caustics',depthWrite:kind==='caustics',side:kind==='bubble'?T.FrontSide:T.DoubleSide});
}
export function syncSurface(m,o,seconds){
  if(!m.isShaderMaterial){m.color.set(o.color);m.roughness=o.roughness;return;}
  m.uniforms.tint.value.set(o.color);m.uniforms.seconds.value=seconds;m.uniforms.speed.value=o.speed??1;
  m.uniforms.frequency.value=o.frequency??1.5;m.uniforms.strength.value=o.strength??1;
}
