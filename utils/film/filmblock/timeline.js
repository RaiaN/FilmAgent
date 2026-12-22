import {clamp,channels,label,value,moveKey,handles,stretches} from './model.js';
const $=id=>document.getElementById(id),fmt=n=>String(+n.toFixed(3));
// The strip of cameras under the ruler, there when the scene cuts.
const STRIP=22,esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const accent='#ff9626',play='#efb57c';
export class Timeline{
  constructor(cb){
    this.cb=cb;this.area=$('trackarea');
    this.area.addEventListener('pointerdown',e=>this.down(e));
    this.area.addEventListener('pointermove',e=>this.move(e));
    for(const event of ['pointerup','pointercancel','lostpointercapture'])this.area.addEventListener(event,()=>{if(this.drag&&this.drag.type!=='scrub')(event==='pointerup'?this.cb.end:this.cb.cancel)();this.drag=null;this.draw();});
    new ResizeObserver(()=>this.draw()).observe($('trackscroll'));
  }
  draw(){
    const {doc,frame,ch,o,k,tab}=this.cb.state(),w=Math.max(200,this.area.clientWidth),left=w<560?84:122,right=w-18,top=25+(doc.cuts?STRIP:0);
    const xs=f=>left+(f-doc.start)*(right-left)/(doc.end-doc.start),fs=x=>doc.start+(x-left)*(doc.end-doc.start)/(right-left);
    const rows=o?channels.filter(c=>o.keys[c]?.length||c===ch):[],curve=tab==='curves';
    const h=curve?Math.max(72,$('trackscroll').clientHeight):Math.max($('trackscroll').clientHeight,top+rows.length*24+4);
    const ks=o?.keys[ch]||[];
    const vs=ks.flatMap(a=>[a.v,a.v+a.l[1],a.v+a.r[1]]);
    let lo=vs.length?Math.min(...vs):0,hi=vs.length?Math.max(...vs):1,pad=Math.max(.5,(hi-lo)*.18);lo-=pad;hi+=pad;
    if(this.drag?.type==='curve'||this.drag?.type==='handle'){lo=this.drag.lo;hi=this.drag.hi;}
    const ys=v=>h-9-(v-lo)*(h-top-16)/(hi-lo),vsAt=y=>lo+(h-9-y)*(hi-lo)/(h-top-16);
    this.map={xs,fs,ys,vsAt,lo,hi,top,left,right,h};const total=doc.end-doc.start;
    const target=(70/(right-left))*total,base=10**Math.floor(Math.log10(target));const tick=([1,2,5,10].find(s=>s*base>=target)||10)*base;
    let s=`<svg viewBox="0 0 ${w} ${h}" style="height:${h}px" role="group" aria-label="${curve?'Animation curve':'Animation timeline'}"><defs><clipPath id="plot"><rect x="${left-5}" y="${top}" width="${right-left+10}" height="${h-top}"/></clipPath></defs><rect width="${w}" height="${top}" fill="#1b1e23"/><path d="M${left-1} 0v${h}" stroke="#363b44"/><text x="12" y="16">${curve?'VALUE':'CHANNEL'}</text>`;
    const ticks=[doc.start];for(let v=Math.ceil(doc.start/tick)*tick;v<doc.end;v+=tick)if(v>doc.start&&xs(v)-left>26&&right-xs(v)>25)ticks.push(v);ticks.push(doc.end);
    for(const f of ticks){const x=xs(f);s+=`<path d="M${x} 20V${h}" stroke="#262a31"/><text x="${x}" y="14" text-anchor="middle">${fmt(f)}</text>`;}
    if(!o||curve&&!ks.length)s+=`<text x="${left+14}" y="${top+24}" class="rowtext">${!o?'Select an object to animate it.':'Insert a key to edit this curve.'}</text>`;
    if(doc.cuts){s+=`<text x="12" y="40">CUT</text>`;stretches(doc).forEach((c,i)=>{const x=xs(i?c.from:doc.start),x2=c.to===doc.end?xs(doc.end):xs(c.to+1),name=doc.objects.find(o=>o.id===c.camera).name,on=frame>=c.from&&frame<=c.to;
      s+=`<g data-look="${c.from}" style="cursor:pointer"><rect x="${x+1}" y="27" width="${Math.max(2,x2-x-2)}" height="17" rx="3" fill="${on?'#4a3620':'#2a2e36'}"/><text x="${x+8}" y="39.5" class="rowtext" clip-path="inset(0)">${esc(name.slice(0,Math.max(0,Math.floor((x2-x-14)/6.6))))}</text></g>`;
      if(i)s+=`<rect data-cut="${c.from}" x="${x-5}" y="25" width="10" height="20" fill="transparent" style="cursor:ew-resize"><title>Drag to move the cut, double-click to remove it</title></rect><path d="M${x} 25v20" stroke="${accent}" stroke-width="1.5" pointer-events="none"/>`;});}
    const diamond=(x,y,c,id,sel)=>`<g data-key="${id}" data-channel="${c}" style="cursor:grab"><rect x="${x-7}" y="${y-8}" width="14" height="16" fill="transparent"/><path d="m${x} ${y-4.5} 4.5 4.5 -4.5 4.5 -4.5 -4.5z" fill="${sel?play:accent}" stroke="#17191e"/></g>`;
    if(!curve)rows.forEach((c,i)=>{const y=top+i*24;s+=`<rect x="0" y="${y}" width="${w}" height="24" fill="${ch===c?'#2a2318':'transparent'}" fill-opacity=".6" data-row="${c}"/><path d="M0 ${y+24}h${w}" stroke="#262a31"/><text data-row="${c}" x="12" y="${y+16}" class="rowtext">${label(c)}</text>`;
      for(const key of o.keys[c]||[])if(key.f>=doc.start&&key.f<=doc.end)s+=diamond(xs(key.f),y+12,c,key.id,k===key);
    });
    if(curve&&ks.length){
      for(let i=0;i<3;i++){const n=lo+(hi-lo)*(i+.5)/3,y=ys(n);s+=`<path d="M${left} ${y}H${right}" stroke="#363b44"/><text x="12" y="${y+3}">${fmt(n)}</text>`;}
      let d=`M${xs(doc.start)} ${ys(value(o,ch,doc.start))} L${xs(ks[0].f)} ${ys(ks[0].v)}`;
      for(let i=1;i<ks.length;i++){const a=ks[i-1],b=ks[i],[r,l]=handles(a,b);if(a.interp==='STEP')d+=`H${xs(b.f)}V${ys(b.v)}`;else if(a.interp==='LINEAR')d+=`L${xs(b.f)} ${ys(b.v)}`;else d+=`C${xs(r[0])} ${ys(r[1])} ${xs(l[0])} ${ys(l[1])} ${xs(b.f)} ${ys(b.v)}`;}
      d+=`H${xs(doc.end)}`;s+=`<g clip-path="url(#plot)"><path d="${d}" fill="none" stroke="${accent}" stroke-width="1.8"/>`;
      if(k){for(const side of ['l','r']){
        const i=ks.indexOf(k);if(side==='l'?(i===0||ks[i-1].interp!=='BEZIER'):(i===ks.length-1||k.interp!=='BEZIER'))continue;
        const x=xs(k.f+k[side][0]),y=ys(k.v+k[side][1]);s+=`<path d="M${xs(k.f)} ${ys(k.v)}L${x} ${y}" stroke="#f9cc44" stroke-dasharray="2 2"/><circle data-handle="${side}" cx="${x}" cy="${y}" r="6" stroke="${play}" fill="#3d3020" style="cursor:grab"/>`;}}
      for(const a of ks)s+=diamond(xs(a.f),ys(a.v),ch,a.id,k===a);s+='</g>';
    }
    const x=xs(frame);s+=`<g pointer-events="none"><path d="M${x} 19V${h}" stroke="${play}" stroke-width="1.25"/><path d="M${x-4} 16h8v4l-4 4-4-4z" fill="${play}"/></g></svg>`;
    this.area.innerHTML=s;
    const bar=$('keybar');bar.hidden=!k;if(!k){bar.replaceChildren();this.barId='';return;}
    const barId=`${k.id}|${k.f}|${k.v}|${k.interp}|${doc.start}|${doc.end}`;
    if(this.barId===barId)return;this.barId=barId;
    bar.innerHTML=`<strong>Key</strong><label>Frame <input id="key-f" type="number" aria-label="Key frame" step="any" value="${fmt(k.f)}"></label><label>Value <input id="key-v" type="number" aria-label="Key value" step="any" value="${fmt(k.v)}"></label><select id="interp" aria-label="Interpolation"><option value="BEZIER">Bézier</option><option value="LINEAR">Linear</option><option value="STEP">Constant</option></select><button id="del-key">Delete key</button>`;
    $('interp').value=k.interp;$('interp').onchange=e=>this.cb.change(key=>key.interp=e.target.value);
    $('key-f').onchange=e=>{const n=e.target.valueAsNumber;if(this.cb.change((key,keys)=>{if(!Number.isFinite(n)||n<doc.start||n>doc.end)throw Error('Choose a frame inside the playback range.');moveKey(keys,key,n);}))this.cb.seek(Math.round(n));};
    $('key-v').onchange=e=>this.cb.change(key=>{const n=e.target.valueAsNumber;if(!Number.isFinite(n))throw Error('Enter a key value.');key.v=n;});
    $('del-key').onclick=this.cb.remove;
  }
  pos(e){const r=this.area.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  down(e){
    if(e.button!==0)return;const [x,y]=this.pos(e),a=e.target.closest('[data-key]'),side=e.target.dataset.handle;
    const {doc,o,ch,k,tab,readOnly}=this.cb.state();const {fs,vsAt,lo,hi,top}=this.map,cut=e.target.closest('[data-cut]'),look=e.target.closest('[data-look]');this.area.setPointerCapture(e.pointerId);
    if(readOnly){if(x>=this.map.left){this.drag={type:'scrub'};this.cb.seek(Math.round(fs(x)));}return;}
    if(cut){const f=Number(cut.dataset.cut),again=this.lastCut?.f===f&&e.timeStamp-this.lastCut.at<400;this.lastCut={f,at:e.timeStamp};if(again){this.cb.uncut(f);return;}if(this.cb.begin())this.drag={type:'cut',f};return;}
    if(look){this.cb.look(clamp(Math.round(fs(x)),doc.start,doc.end));this.drag={type:'scrub'};return;}
    if(a){const c=a.dataset.channel,key=o.keys[c].find(p=>p.id===a.dataset.key);this.cb.select(c,key);if(this.cb.begin())this.drag={type:tab==='curves'?'curve':'key',x0:x,y0:y,f:key.f,v:key.v,lo,hi};}
    else if(side&&k){if(this.cb.begin())this.drag={type:'handle',side,lo,hi};}
    else if(x<this.map.left&&e.target.dataset.row)this.cb.select(e.target.dataset.row,null);
    else if(x>=this.map.left&&!(y>top&&tab==='curves'&&k&&e.shiftKey)){this.drag={type:'scrub'};this.cb.seek(clamp(Math.round(fs(x)),doc.start,doc.end));}
  }
  move(e){
    const d=this.drag;if(!d)return;const [x,y]=this.pos(e),{doc}=this.cb.state(),{fs,vsAt}=this.map;
    if(d.type==='scrub'){this.cb.seek(Math.round(fs(x)));return;}
    if(d.type==='cut'){const f=Math.round(fs(x));if(f!==d.f&&this.cb.cut(d.f,f))d.f=f;return;}
    this.cb.stage((key,keys)=>{if(d.type==='handle'){const dx=fs(x)-key.f;key[d.side]=[d.side==='l'?Math.min(0,dx):Math.max(0,dx),vsAt(y)-key.v];}
      else{const f=clamp(Math.round(d.f+fs(x)-fs(d.x0)),doc.start,doc.end);moveKey(keys,key,f);
        if(d.type==='curve')key.v=d.v+vsAt(y)-vsAt(d.y0);}});
  }
}
