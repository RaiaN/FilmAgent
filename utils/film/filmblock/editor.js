import {id,kinds,channels,names,label,value,index,upsert,subtree,clamp,validate,surfaceModes,cameraAt,setCut,stretches} from './model.js';
import {Viewport} from './viewport.js';
import {loadAsset,editablePrimitive} from './stage.js';
import {Timeline} from './timeline.js';
import {SceneTransactions} from './transactions.js';
import {Autosave} from './autosave.js';
import {AgentPanel} from './agent-panel.js';
import {editScene} from './agent-scene.js';
import {editorFields,meshKinds} from './entities.js';
import {checkPass,defaults,shadingControls,unranged} from './passes.js';
import {bakeCamera,orientCamera} from './camera-motion.js';
// FILMBLOCK'S EDITOR: outliner, viewport, inspector and agent, timeline. It runs in a page of its own
// and reaches the film through `host`: save(record, pictures) keeps the scene, words(step, slots) and
// ask(call) are the planner's, pickReference() and refsIn(note) give references of the film, and
// mention(state) shows the film's list while an @ is being typed. It answers with what the film may ask
// of it.
const $=id=>document.getElementById(id),H=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const path={select:'M5 3l13 10-7 1-3 6z',translate:'M12 2v20M2 12h20M9 5l3-3 3 3m-6 14 3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',rotate:'M4 12a8 8 0 1 1 3 6M4 6v6h6',scale:'M4 14V4h10M5 5l14 14m-7 0h7v-7',focus:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',mesh:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',Camera:'M2 6h13v12H2zM15 10l7-4v12l-7-4',Group:'M3 7V4h7l2 3h9v13H3z','Point light':'M9 17c0-2-3-3-3-7a6 6 0 0 1 12 0c0 4-3 5-3 7zm1 3h4',eye:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',hidden:'M3 3l18 18M2 12s4-6 10-6c5 0 10 6 10 6a16 16 0 0 1-3 3M6 16c2 1 4 2 6 2',folder:'M2 6h8l2 3h10v11H2z'};
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path[k]||path.mesh}"/></svg>`;
const el=(tag,txt)=>{const n=document.createElement(tag);n.textContent=txt;return n;};
const bytes64=a=>{let out='';for(let i=0;i<a.length;i+=16384)out+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(out);};
export function startEditor(host){
const writes=new Autosave(r=>host.save(r,pictures()),showSave);
const tx=new SceneTransactions(r=>writes.changed(r));
let doc=tx.scene,frame=1,sel=null,ch='px',keyId=null,tab='timeline',playing=false,space='world',mode='translate',grid=true;
let view=null,timeline=null,agent=null,raf=0,collapsed=new Set(),busy=false,gestureUI=null,following=false;
const find=(d=doc)=>d.objects.find(o=>o.id===sel);
const say=t=>{$('status').textContent=t;};
const num=n=>Math.abs(n)<1e-6?'0':String(+n.toFixed(4));
function showSave(s=writes.state){
  const b=$('autosave');b.textContent=s.error?'Not saved · Save again':s.pending?'Saving…':s.saved?'Saved':'';
  b.title=s.error||'';b.dataset.issue=String(!!s.error);b.disabled=!s.error;
}
// The pictures a scene is kept with. One that cuts: each camera's first and last frame. One that does
// not: its camera at the start, the middle and the end, then every other camera at the middle.
function pictures(){
  if(!view||!doc.camera||!doc.objects.length)return [];
  const mid=Math.round((doc.start+doc.end)/2),others=doc.objects.filter(o=>o.kind==='Camera'&&o.id!==doc.camera).slice(0,5);
  const cut=stretches(doc).slice(0,12);
  return (cut.length>1?cut.flatMap(s=>[[s.camera,s.from],[s.camera,s.to]]):[...[doc.start,mid,doc.end].map(f=>[doc.camera,f]),...others.map(o=>[o.id,mid])])
    .map(([c,f])=>({at:(f-doc.start)/doc.fps,camera:doc.objects.find(o=>o.id===c).name,data:view.takeFrame(f,c).url}));
}
function reconcile(){doc=tx.scene;if(!find())sel=null;frame=clamp(frame,doc.start,doc.end);refresh();}
function change(fn,notice){
  if(agent?.preview){say('Switch to Working or apply the preview before editing.');return false;}
  if(busy||tx.active)return false;pause();const previous=[sel,ch,keyId,frame];
  try{tx.run(fn);reconcile();if(notice)say(notice);return true;}catch(e){[sel,ch,keyId,frame]=previous;reconcile();say(e.message);return false;}
}
function editObj(fn,notice){const id=sel;return change(d=>fn(d.objects.find(o=>o.id===id),d),notice);}
function undoRedo(redo=false){if(busy||tx.active)return;pause();if(tx.history(redo)){keyId=null;reconcile();say(redo?'Redone.':'Undone.');}}
function pick(id){sel=id;keyId=null;const o=find();if(o&&!o.keys[ch]?.length)ch=Object.keys(o.keys).find(k=>o.keys[k].length)||ch;refresh();}
function menu(anchor,items){
  const m=$('menu');m.replaceChildren();for(const item of items){if(!item){m.append(document.createElement('hr'));continue;}
    const [txt,fn,hint,disabled]=item,b=el('button',txt);b.type='button';b.setAttribute('role','menuitem');b.disabled=!!disabled;if(hint)b.append(el('small',hint));b.onclick=()=>{m.hidden=true;fn();};m.append(b);}
  m.hidden=false;const a=anchor.getBoundingClientRect?anchor.getBoundingClientRect():anchor;m.style.left=`${clamp(a.left,4,innerWidth-m.offsetWidth-4)}px`;m.style.top=`${clamp(a.bottom+3,4,innerHeight-m.offsetHeight-4)}px`;m.querySelector('button:not(:disabled)')?.focus();
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menu,#add,#edit-menu'))$('menu').hidden=true;});
function modal(t,body,ok='OK',cancel=true){return new Promise(done=>{
  const d=$('dialog');$('d-title').textContent=t;$('d-body').textContent=body;$('d-buttons').replaceChildren();
  const add=(s,v,primary)=>{const b=el('button',s);b.value=v;if(primary)b.className='bright';$('d-buttons').append(b);};if(cancel)add('Cancel','cancel');add(ok,'ok',true);
  d.returnValue='cancel';d.onclose=()=>done(d.returnValue==='ok');d.showModal();
});}
function unique(s){const used=new Set(doc.objects.map(o=>o.name));if(!used.has(s))return s;let i=2;while(used.has(`${s} ${i}`))i++;return `${s} ${i}`;}
function add(kind,extra={},bytes=null){
  return change(d=>{const set={};if(kind==='Camera'&&view){const cam=view.newCam();for(const c of channels.filter(c=>c[0]!=='s'))set[c]=cam[c[0]][index(c)];}if(kind==='Point light')set.pz=3;
    if(bytes!==null)d.assets[extra.asset]=bytes;editScene(d,[{op:'create',ref:'@new',kind,name:unique(extra.name||kind),asset:extra.asset,set}],frame);sel=d.objects.at(-1).id;keyId=null;
  },`${kind} added.`);
}
const addItems=()=>[...meshKinds.map(k=>[k,()=>add(k)]),null,...kinds.filter(k=>!meshKinds.includes(k)&&k!=='Model').map(k=>[k,()=>add(k)]),null,['Import model…',()=>$('importfile').click(),'.glb']];
function duplicate(){const o=find();if(!o)return;change(d=>{const prev=d.objects.length;editScene(d,[{op:'duplicate',target:o.id,ref:'@copy',name:unique(o.name)}],frame);sel=d.objects.slice(prev).find(x=>x.parent===o.parent).id;keyId=null;},'Selection duplicated.');}
function remove(){const o=find();if(!o)return;change(d=>{editScene(d,[{op:'remove',target:o.id}],frame);sel=null;keyId=null;},`${o.name} removed. Undo restores it.`);}
function selectChannel(c){ch=c;keyId=null;refresh();}
function insert(){if(!find())return;editObj(o=>{const k=upsert(o,ch,frame,value(o,ch,frame));keyId=k.id;},`Keyed ${label(ch)} at frame ${frame}.`);}
const selectedKey=()=>find()?.keys[ch]?.find(k=>k.id===keyId);
function deleteKey(){if(!selectedKey())return;editObj(o=>{const ks=o.keys[ch],i=ks.findIndex(k=>k.id===keyId);if(ks.length===1)o[ch[0]][index(ch)]=ks[i].v;ks.splice(i,1);if(!ks.length)delete o.keys[ch];keyId=null;},'Key removed.');}
function begin(){if(busy||tx.active||agent?.preview)return false;pause();gestureUI=[sel,ch,keyId,frame];tx.begin();return true;}
function stage(fn){if(!tx.active)return;try{tx.stage(fn);doc=tx.preview();lightRefresh();}catch(e){cancel();say(e.message);}}
function cancel(){if(gestureUI)[sel,ch,keyId,frame]=gestureUI;gestureUI=null;tx.cancel();if(view){view.drag=false;if(view.gizmo.dragging)view.gizmo.pointerUp(null);}if(timeline)timeline.drag=null;reconcile();}
function end(){if(!tx.active)return;try{tx.commit();gestureUI=null;reconcile();}catch(e){cancel();say(e.message);}}
// The view 'cut' looks through whichever camera films at the frame.
function setView(v){following=v==='cut'&&!!doc.cuts;view?.setView(v==='cut'?'camera:'+cameraAt(doc,frame):v);$('view').value=viewName();}
const viewName=()=>following?'cut':view?.view||'perspective';
function follow(d){if(!following||!view)return;const c=cameraAt(d,frame);if(!d.cuts||!c){following=false;$('view').value=viewName();return;}if(view.view!=='camera:'+c)view.setView('camera:'+c);}
function setMode(m){mode=m;document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m));if(view){view.mode=m;view.updateGizmo();view.repaint();}}
function sceneViewOptions(){if(following&&!doc.cuts)following=false;const v=viewName();$('view').innerHTML=[...(doc.cuts?[['cut','The cut']]:[]),['perspective','Perspective'],['front','Front'],['back','Back'],['right','Right'],['left','Left'],['top','Top'],['bottom','Bottom'],...doc.objects.filter(o=>o.kind==='Camera').map(o=>[`camera:${o.id}`,`${o.name}${o.id===doc.camera?' · active':''}`])].map(([k,n])=>`<option value="${H(k)}">${H(n)}</option>`).join('');$('view').value=v;}
const classNames={Camera:'Cameras','Point light':'Lights','Human figure':'Human figures',Group:'Groups',Model:'Models',Cube:'Cubes',Sphere:'Spheres',Plane:'Planes',Cylinder:'Cylinders'};
function categoryOf(o,byId){
  if(o.category)return o.category;
  if(o.kind==='Human figure')return 'People';if(o.kind==='Camera')return 'Cameras';if(o.kind==='Point light')return 'Lighting';
  let group=o.kind==='Group'?o:null;
  for(let p=byId.get(o.parent);p;p=byId.get(p.parent)){if(p.category)return p.category;if(p.kind==='Group')group=p;}
  return group?.name||(o.kind==='Model'?'Models':'Geometry');
}
const classFolds=new Map();let treeSession=null,lastSelection=null;
function tree(){
  const list=$('tree'),search=$('tree-search'),mode=$('tree-mode').value,parentMode=mode==='parent';
  const reset=treeSession!==tx.session;if(reset){treeSession=tx.session;classFolds.clear();search.value='';lastSelection=null;}
  const scroll=reset?0:list.scrollTop,oldFocus=document.activeElement?.closest('#tree [data-row]')?.dataset.row;
  const reveal=sel&&lastSelection!==sel;lastSelection=sel;
  const byId=new Map(doc.objects.map(o=>[o.id,o])),children=new Map(),groups=new Map();
  const categories=new Map(doc.objects.map(o=>[o.id,categoryOf(o,byId)])),bucket=o=>mode==='category'?categories.get(o.id):o.kind;
  for(const o of doc.objects){for(const [map,k] of [[children,o.parent],[groups,bucket(o)]]){if(!map.has(k))map.set(k,[]);map.get(k).push(o);}}
  let q=search.value.trim().toLowerCase();
  const matches=o=>[o.name,o.kind,categories.get(o.id),classNames[o.kind],byId.get(o.parent)?.name].some(s=>s?.toLowerCase().includes(q));
  if(reveal&&byId.has(sel)){const o=byId.get(sel);classFolds.set(mode+':'+bucket(o),false);for(let p=o.parent;p;p=byId.get(p)?.parent)collapsed.delete(p);
    if(q&&!matches(o)){search.value='';q='';}}
  const hits=new Set(doc.objects.filter(matches).map(o=>o.id)),shown=new Set(hits);
  if(parentMode&&q)for(const id of hits){for(let p=byId.get(id).parent;p&&!shown.has(p);p=byId.get(p)?.parent)shown.add(p);}
  const frag=document.createDocumentFragment();$('count').textContent=q?`${hits.size} of ${doc.objects.length} objects`:`${doc.objects.length} object${doc.objects.length===1?'':'s'}`;
  function object(o,depth){
    const kids=parentMode&&children.has(o.id),open=q||!collapsed.has(o.id);
    const row=el('div','');row.dataset.row=o.id;row.className=`tree-row${sel===o.id?' on':''}${o.visible?'':' off'}`;row.setAttribute('role','treeitem');row.setAttribute('aria-level',depth+1);row.tabIndex=0;row.setAttribute('aria-selected',sel===o.id);row.style.paddingLeft=`${5+Math.min(depth,4)*9}px`;row.title=o.name+(o.parent?' · '+byId.get(o.parent)?.name:'');
    if(kids)row.setAttribute('aria-expanded',!!open);
    row.innerHTML=`${kids?`<button class="tiny fold" aria-label="Toggle children" ${q?'disabled':''}>${open?'▾':'▸'}</button>`:''}<span class="glyph">${icon(o.kind)}</span><span class="oname">${H(o.name)}</span><button class="tiny eye" aria-label="${o.visible?'Hide':'Show'} ${H(o.name)}">${icon(o.visible?'eye':'hidden')}</button>`;
    row.onclick=e=>{if(e.target.closest('.eye'))change(d=>{const target=d.objects.find(x=>x.id===o.id);target.visible=!target.visible;});else if(e.target.closest('.fold')){collapsed.has(o.id)?collapsed.delete(o.id):collapsed.add(o.id);tree();}else pick(o.id);};
    row.onkeydown=e=>{if(e.target===row&&e.key==='Enter'){e.preventDefault();pick(o.id);}};row.oncontextmenu=e=>{e.preventDefault();pick(o.id);menu({left:e.clientX,bottom:e.clientY},[['Frame selection',()=>view?.focus(),'F'],['Duplicate',duplicate,'⇧D'],['Delete',remove,'⌫']]);};
    frag.append(row);if(kids&&open)for(const child of children.get(o.id))if(shown.has(child.id))object(child,depth+1);
  }
  if(!hits.size){const empty=el('div','');empty.className='empty';empty.append(el('strong',q?'No matching objects':'No objects yet'),document.createTextNode(q?'Try another name or class.':'Add an object or drop a .glb model into the viewport.'));frag.append(empty);}
  else if(parentMode){for(const o of children.get(null)||[])if(shown.has(o.id))object(o,0);}
  else for(const kind of [...groups.keys()].sort((a,b)=>a.localeCompare(b))){const members=groups.get(kind).filter(o=>hits.has(o.id));if(!members.length)continue;
    const name=mode==='category'?kind:classNames[kind],key=mode+':'+kind,folded=!q&&(classFolds.get(key)??(doc.objects.length>24)),b=el('button','');b.className='tree-class';b.dataset.row=key;b.setAttribute('role','treeitem');b.setAttribute('aria-level','1');b.setAttribute('aria-expanded',!folded);b.setAttribute('aria-label',name+', '+members.length);
    b.append(el('span',folded?'▸':'▾'),el('strong',name),el('small',String(members.length)));b.disabled=!!q;b.onclick=()=>{classFolds.set(key,!folded);tree();};frag.append(b);
    if(!folded)for(const o of members)object(o,1);
  }
  list.replaceChildren(frag);list.scrollTop=scroll;
  const locate=id=>id&&list.querySelector('[data-row="'+CSS.escape(id)+'"]');
  locate(oldFocus)?.focus({preventScroll:true});if(reveal)locate(sel)?.scrollIntoView({block:'nearest'});
}
$('tree-search').oninput=()=>{$('tree').scrollTop=0;tree();};
$('tree-mode').onchange=()=>{$('tree').scrollTop=0;if(!$('tree-search').value.trim())lastSelection=null;tree();};
$('tree').onkeydown=e=>{if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();e.stopPropagation();const rows=[...$('tree').querySelectorAll('[data-row]:not(:disabled)')],i=rows.indexOf(e.target.closest('[data-row]'));rows[clamp(i+(e.key==='ArrowDown'?1:-1),0,rows.length-1)]?.focus();};
const field=(txt,html)=>`<label class="line"><span>${txt}</span>${html}</label>`;
const inp=(name,v,rest='')=>`<input id="${name}" type="number" value="${num(v)}" ${rest}>`;
const section=(name,body)=>`<div class="prop-section"><h3>${name}</h3>${body}</div>`;
function props(){
  const o=find(),el=$('props');$('otype').textContent=o?.kind||'Scene';
  if(!o){
    el.innerHTML=section('Document',`<label class="prop-label" for="scname">Scene name</label><input id="scname" class="wide" value="${H(doc.name)}">`)+section('Playback',field('Start frame',inp('start',doc.start,'min="1" max="9999"'))+field('End frame',inp('end',doc.end,'min="2" max="10000"'))+field('Frame rate',inp('fps',doc.fps,'min="1" max="120"')))+section('Camera',`<span class="hinttext">${doc.camera?H(doc.objects.find(x=>x.id===doc.camera)?.name||''): 'No active camera'}</span>`);
    $('scname').onchange=e=>change(d=>d.name=e.target.value.trim()||'Untitled scene');
    for(const c of ['fps','start','end'])$(c).onchange=e=>change(d=>{const v=Math.round(e.target.valueAsNumber);if(!Number.isFinite(v))throw Error('Enter a frame number.');const lo=c==='end'?d.start+1:1,hi=c==='fps'?120:c==='start'?d.end-1:10000;if(v<lo||v>hi)throw Error(`Choose a value from ${lo} to ${hi}.`);d[c]=v;});return;
  }
  const branch=subtree(doc,o.id);
  el.innerHTML=`<div class="prop-section"><input class="wide" id="rename" aria-label="Object name" value="${H(o.name)}">${field('Category',`<input id="object-category" aria-label="Object category" maxlength="64" placeholder="${H(categoryOf(o,new Map(doc.objects.map(n=>[n.id,n]))))}" value="${H(o.category||'')}">`)}</div>`+
    section('Transform',Object.entries(names).map(([a,n])=>`<span class="prop-label">${n}${a==='r'?' · degrees':a==='p'?' · m':''}</span><div class="vectors">${['x','y','z'].map(b=>`<label>${b.toUpperCase()}<input aria-label="${n} ${b.toUpperCase()}" data-chan="${a+b}" type="number" step="${a==='r'?1:.1}" value="${num(value(o,a+b,frame))}"></label>`).join('')}</div>`).join('')+field('Parent',`<select id="parent"><option value="">Scene root</option>${doc.objects.filter(n=>!branch.has(n.id)).map(n=>`<option value="${n.id}" ${n.id===o.parent?'selected':''}>${H(n.name)}</option>`).join('')}</select>`))+
    (meshKinds.includes(o.kind)?section('Material',field('Surface',`<select id="surface">${surfaceModes.map(s=>`<option value="${s}" ${s===(o.surface??'standard')?'selected':''}>${s}</option>`).join('')}</select>`)+field('Base color',`<input id="color" type="color" value="${o.color}">`)+
      (!o.surface||o.surface==='standard'?field('Roughness',inp('roughness',o.roughness,'min="0" max="1" step=".05"')):field('Strength',inp('strength',o.strength??1,'min="0" max="4" step=".05"'))+
      (o.surface==='bubble'?'':field('Pattern scale',inp('frequency',o.frequency??1.5,'min=".05" max="20" step=".1"'))+field('Flow speed',inp('speed',o.speed??1,'min="0" max="8" step=".1"'))))):
    o.kind==='Camera'?section('Camera',field('Lens · mm',inp('lens',o.lens,'min="5" max="300" step="1"'))+`<button class="action" id="camview">Look through camera</button><button class="action" id="bind" ${doc.camera===o.id?'disabled':''}>${doc.camera===o.id?'Active scene camera':'Set as active camera'}</button>${doc.camera?'<button class="action" id="cut-here">Cut to this camera here</button>':''}`):
    o.kind==='Point light'?section('Point light',field('Color',`<input id="color" type="color" value="${o.color}">`)+field('Power · lm',inp('power',o.power,'min="0" step="10"'))):o.kind==='Model'?section('Model','<p class="hinttext">Embedded geometry and materials. The first imported animation plays with the timeline.</p>'):'');
  const set=(fields,notice)=>change(d=>{editScene(d,[{op:'set',target:o.id,set:fields}],frame);const c=Object.keys(fields)[0];if(channels.includes(c)){ch=c;keyId=find(d)?.keys[c]?.find(k=>k.f===frame)?.id||null;}},notice);
  $('rename').onchange=e=>set({name:e.target.value.trim()||o.kind});
  $('object-category').onchange=e=>set({category:e.target.value.trim()});
  el.querySelectorAll('[data-chan]').forEach(i=>i.onchange=()=>set({[i.dataset.chan]:i.valueAsNumber}));
  $('parent').onchange=e=>set({parent:e.target.value||null},'Parent changed. Transform values are local to the parent.');
  if($('color'))$('color').onchange=e=>set({color:e.target.value});
  if($('surface'))$('surface').onchange=e=>set({surface:e.target.value});
  for(const c of ['roughness','lens','power','strength','frequency','speed'])if($(c))$(c).onchange=e=>set({[c]:e.target.valueAsNumber});
  if($('camview'))$('camview').onclick=()=>setView(`camera:${o.id}`);
  if($('bind'))$('bind').onclick=()=>change(d=>d.camera=o.id,'Active scene camera set.');
  if($('cut-here'))$('cut-here').onclick=()=>{if(cameraAt(doc,frame)===o.id){say(o.name+' is filming at frame '+frame+' already. Move the playhead to where it takes over.');return;}
    if(change(d=>setCut(d,frame,o.id),'The film cuts to '+o.name+' at frame '+frame+'.'))setView('cut');};
}
function propValues(){const o=find();if(o)document.querySelectorAll('[data-chan]').forEach(i=>{if(document.activeElement!==i)i.value=num(value(o,i.dataset.chan,frame));});}
function lightRefresh(){agent?.sync();const preview=agent?.preview;if(view){view.previewing=!!preview;follow(preview||doc);view.sync(preview||doc,preview?agent.target:sel,frame);}
  $('frame').value=frame;timeline?.draw();propValues();}
function refresh(){sceneViewOptions();tree();props();$('insert').disabled=!find();$('channel').disabled=!find();$('channel').value=ch;lightRefresh();showSave();}
function seek(f){frame=clamp(Math.round(f)||doc.start,doc.start,doc.end);lightRefresh();}
function pause(){playing=false;cancelAnimationFrame(raf);$('play').textContent='▶';$('play').setAttribute('aria-label','Play');if(view){view.playing=false;view.updateGizmo();view.repaint();}}
function play(){if(playing){pause();return;}playing=true;if(view){view.playing=true;view.updateGizmo();}if(frame===doc.end)seek(doc.start);
  $('play').textContent='Ⅱ';$('play').setAttribute('aria-label','Pause');const at=performance.now(),initial=frame;
  const tick=now=>{if(!playing)return;const f=doc.start+(initial-doc.start+Math.floor((now-at)*doc.fps/1000))%(doc.end-doc.start+1);if(f!==frame)seek(f);raf=requestAnimationFrame(tick);};raf=requestAnimationFrame(tick);}
async function replace(next,session){
  validate(next);await view?.prepare(next);pause();tx.reset(next,session);doc=tx.scene;sel=null;ch='px';keyId=null;frame=doc.start;collapsed.clear();setView('perspective');if(view){view.orbit.target.set(0,0,0);view.camera.position.set(7,-9,6);view.orbit.update();}refresh();if(doc.openingView==='activeCamera'&&doc.camera)setView(doc.cuts?'cut':'camera:'+doc.camera);
}
async function importModel(f){
  if(!f)return;if(f.size>64*1024*1024){say('Choose a file smaller than 64 MB.');return;}if(busy||tx.active)return;busy=true;
  try{const bytes=bytes64(new Uint8Array(await f.arrayBuffer()));await loadAsset(bytes);busy=false;if(add('Model',{name:f.name.replace(/\.glb$/i,''),asset:id()},bytes))view?.focus();}
  catch(e){say(e.message);}finally{busy=false;}
}
const cmd={undo:()=>undoRedo(),redo:()=>undoRedo(true)};
$('importfile').onchange=async e=>{await importModel(e.target.files[0]);e.target.value='';};
$('viewport').ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();};
$('viewport').ondrop=async e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(!f)return;if(/\.glb$/i.test(f.name))await importModel(f);else say('Drop a .glb model.');};
$('edit-menu').onclick=e=>menu(e.currentTarget,[['Undo',cmd.undo,'⌘Z',!tx.canUndo],['Redo',cmd.redo,'⇧⌘Z',!tx.canRedo],null,['Duplicate',duplicate,'⇧D',!find()],['Delete object',remove,'⌫',!find()],null,['Shortcuts',()=>$('help').click(),'?'],['API reference',()=>agent.reference()]]);
$('autosave').onclick=()=>writes.changed(tx.record(),true);
$('add').onclick=e=>menu(e.currentTarget,addItems());
$('channel').innerHTML=channels.map(c=>`<option value="${c}">${label(c)}</option>`).join('');$('channel').onchange=e=>selectChannel(e.target.value);
$('frame').onchange=e=>{pause();seek(Number(e.target.value));};$('first').onclick=()=>{pause();seek(doc.start);};$('last').onclick=()=>{pause();seek(doc.end);};$('play').onclick=play;$('insert').onclick=insert;
for(const b of document.querySelectorAll('[data-mode]')){b.innerHTML=icon(b.dataset.mode);b.onclick=()=>setMode(b.dataset.mode);}
$('focus').innerHTML=icon('focus');$('focus').onclick=()=>view?.focus();$('view').onchange=e=>setView(e.target.value);$('compass').onclick=e=>{const v=e.target.closest('g')?.dataset.view;if(v)setView(v);};
$('space').onclick=()=>{space=space==='world'?'local':'world';$('space').textContent=space==='local'?'Local':'World';view?.gizmo.setSpace(space);view?.repaint();};
$('grid').onclick=()=>{grid=!grid;$('grid').setAttribute('aria-pressed',grid);if(view){view.grid=grid;view.repaint();}};
$('help').onclick=()=>modal('Viewport shortcuts','Drag to orbit. Shift-drag to pan. Scroll to zoom. V selects; G, R and S switch transform tools. F frames the selection. Shift A adds an object. I keys the selected channel. Space plays or pauses. In Curves, drag a key or either Bézier handle.','Done',false);
// Panels close to give the others the room; which are closed is kept in this browser.
const CLOSED='filmblock.closed',folds=[...document.querySelectorAll('[data-fold]')],panelOf=b=>document.querySelector('.'+b.dataset.fold);
const fold=(b,closed)=>{panelOf(b).classList.toggle('closed',closed);b.setAttribute('aria-expanded',!closed);b.title=closed?'Open this panel':'Close this panel';b.setAttribute('aria-label',(closed?'Open ':'Close ')+{outliner:'Scene',inspector:'Inspector and Agent',timeline:'Timeline'}[b.dataset.fold]);};
const foldTo=(b,closed)=>{fold(b,closed);localStorage.setItem(CLOSED,folds.filter(x=>panelOf(x).classList.contains('closed')).map(x=>x.dataset.fold).join());};
const closedAtFirst=(localStorage.getItem(CLOSED)||'').split(',');
for(const b of folds){fold(b,closedAtFirst.includes(b.dataset.fold));b.onclick=()=>foldTo(b,!panelOf(b).classList.contains('closed'));}
for(const [k,t] of [['time-tab','timeline'],['curve-tab','curves']])$(k).onclick=()=>{foldTo(folds.find(b=>b.dataset.fold==='timeline'),false);tab=t;$('time-tab').setAttribute('aria-pressed',tab==='timeline');$('curve-tab').setAttribute('aria-pressed',tab==='curves');timeline.draw();};
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(k==='escape'){$('menu').hidden=true;if(tx.active)cancel();return;}
  if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
  let fn;if(mod){fn=({s:()=>writes.flush(),z:e.shiftKey?cmd.redo:cmd.undo,y:cmd.redo})[k];}
  else if(e.shiftKey){fn=({a:()=>$('add').click(),d:duplicate})[k];}
  else fn=({v:()=>setMode('select'),g:()=>setMode('translate'),r:()=>setMode('rotate'),s:()=>setMode('scale'),f:()=>view?.focus(),i:insert,' ':play,arrowleft:()=>{pause();seek(frame-1);},arrowright:()=>{pause();seek(frame+1);},delete:()=>selectedKey()?deleteKey():remove(),backspace:()=>selectedKey()?deleteKey():remove()})[k];
  if(fn){e.preventDefault();fn();}
});
const withKey=fn=>d=>{const keys=find(d).keys[ch],k=keys.find(k=>k.id===keyId);if(!k)throw Error('Select a key first.');fn(k,keys);};
timeline=new Timeline({state:()=>{const p=agent?.preview;return {doc:p||doc,frame,o:p?p.objects.find(o=>o.id===agent.target):find(),ch,k:p?null:selectedKey(),tab,readOnly:!!p};},seek:f=>{pause();seek(f);},
  cut:(f,to)=>{let moved=false;stage(d=>{const i=d.cuts.findIndex(c=>c.f===f);if(i>=0&&to>(d.cuts[i-1]?.f??d.start)&&to<(d.cuts[i+1]?.f??d.end+1)){d.cuts[i].f=to;moved=true;}});return moved;},uncut:f=>change(d=>{d.cuts=d.cuts.filter(c=>c.f!==f);},'Cut removed.'),look:f=>{pause();seek(f);setView('cut');},
  select:(c,k)=>{ch=c;keyId=k?.id||null;if(k)frame=clamp(Math.round(k.f),doc.start,doc.end);refresh();},
  begin,end,cancel,stage:fn=>stage(withKey(fn)),change:fn=>change(withKey(fn)),remove:deleteKey,error:say});
try{view=new Viewport($('viewport'),{select:pick,begin,end,cancel,view:setView,gesture:tr=>stage(d=>{const o=find(d);if(!o)return;const a={translate:'p',rotate:'r',scale:'s'}[mode];if(!a)return;
  for(const c of channels.filter(c=>c.startsWith(a))){const v=tr[a][index(c)];if(Math.abs(value(o,c,frame)-v)<1e-7)continue;if(o.keys[c]?.length)upsert(o,c,frame,v);else o[a][index(c)]=v;}})});}
catch(e){$('viewerror').hidden=false;$('viewerror').textContent=`The 3D viewport could not start: ${e.message}`;say('WebGL 2 is required.');}
window.addEventListener('blur',()=>{if(tx.active)cancel();});
let passUI=null;
function editorContext(){return {selection:sel,channel:ch,key:keyId,frame,tab,playing,space,tool:mode,grid,...view?.guides,view:viewName(),eye:view?.newCam().p,lookAt:view?.orbit.target.toArray(),zoom:view?.activeCamera().zoom};}
function navigate(set){
  if(!set||typeof set!=='object'||Array.isArray(set)||Object.keys(set).some(k=>!editorFields.includes(k)))throw Error('Unknown editor control.');
  const next={...editorContext(),...set};if(Object.hasOwn(set,'selection')){next.selection=next.selection?.replace(/^object\//,'')??null;if(!('key' in set))next.key=null;}
  if(view&&Object.keys(set).every(k=>Object.hasOwn(view.guides,k))){checkPass(next);Object.assign(view.guides,set);passUI?.sync();view.repaint();return editorContext();}
  if('channel' in set&&!('key' in set))next.key=null;
  const o=doc.objects.find(o=>o.id===next.selection),camera=next.view==='cut'?!!doc.cuts:doc.objects.find(o=>'camera:'+o.id===next.view&&o.kind==='Camera');
  if(next.selection!==null&&!o||!channels.includes(next.channel)||next.key!==null&&!o?.keys[next.channel]?.some(k=>k.id===next.key)||
    !Number.isInteger(next.frame)||next.frame<doc.start||next.frame>doc.end||!['timeline','curves'].includes(next.tab)||!['world','local'].includes(next.space)||
    !['select','translate','rotate','scale'].includes(next.tool)||![next.playing,next.grid].every(v=>typeof v==='boolean')||
    !camera&&!['perspective','front','back','right','left','top','bottom'].includes(next.view)||'focus' in set&&typeof set.focus!=='boolean')throw Error('Invalid editor navigation target.');
  if(('eye' in set||'lookAt' in set)&&next.view!=='perspective'||'zoom' in set&&camera)throw Error('Use the free viewport to navigate. Edit a film camera through a proposal.');
  for(const k of ['eye','lookAt'])if(k in set&&(!Array.isArray(set[k])||set[k].length!==3||!set[k].every(x=>Number.isFinite(x)&&Math.abs(x)<1e7)))throw Error('Expected a finite XYZ vector.');
  if('zoom' in set&&(!Number.isFinite(next.zoom)||next.zoom<=0||next.zoom>1000))throw Error('Invalid zoom.');
  if(view)checkPass(next);pause();sel=next.selection;ch=next.channel;keyId=next.key;tab=next.tab;frame=next.frame;grid=next.grid;space=next.space;
  $('curve-tab').setAttribute('aria-pressed',tab==='curves');$('time-tab').setAttribute('aria-pressed',tab==='timeline');$('space').textContent=space==='world'?'World':'Local';$('grid').setAttribute('aria-pressed',grid);
  setMode(next.tool);if(view){view.grid=grid;view.gizmo.setSpace(space);if(next.view!==viewName())setView(next.view);
    for(const k of Object.keys(view.guides))view.guides[k]=next[k];passUI?.sync();
    if(set.eye)view.camera.position.fromArray(set.eye);if(set.lookAt)view.orbit.target.fromArray(set.lookAt);if(set.zoom){view.activeCamera().zoom=set.zoom;view.activeCamera().updateProjectionMatrix();}
    if(set.eye||set.lookAt)view.orbit.update();}
  refresh();if(set.focus)view?.focus();if(next.playing)play();return editorContext();
}
agent=new AgentPanel(tx,{context:editorContext,navigate,bake:editablePrimitive,prepare:async(a,b)=>{if(view)await view.prepareReview(a,b);else if(Object.keys(b.assets).some(k=>b.assets[k]!==a.assets[k]))throw Error('A working 3D viewport is required to validate embedded asset edits.');},blocked:()=>busy,redraw:lightRefresh,focus:()=>view?.focus(),
  bakeCamera,orientCamera,verifyCamera:(doc,id,rig)=>{if(!view)throw Error('A working viewport is needed to verify camera moves.');return view.verifyCamera(doc,String(id).replace(/^object\//,''),rig);},
  litEvidence:(frame,shot)=>view?.litEvidence(frame,shot),committed:id=>{pause();if(tx.scene.objects.some(o=>o.id===id))sel=id;keyId=null;reconcile();say('Agent edit applied.');}},host);
// The depth range of the frames given, else of the whole scene as it cuts.
function filmRange(frames=Array.from({length:12},(_,i)=>Math.round(doc.start+i*(doc.end-doc.start)/11)),cameraId=null){return view.clipRange(frames,f=>cameraId||cameraAt(doc,f))||{};}
if(view)passUI=shadingControls(view,navigate,say,()=>filmRange());
setMode(mode);refresh();
window.addEventListener('beforeunload',e=>{if(writes.state.pending||writes.state.error){e.preventDefault();e.returnValue='';}});
const api={
  // Another scene: what is unsaved of this one goes first. `session` is the name the film knows it by.
  open:async(scene,session)=>{if(tx.active)cancel();await writes.flush();if(writes.state.error)throw Error(writes.state.error);busy=true;try{await replace(scene,session);if(view){const {depthNear,depthFar}=defaults();Object.assign(view.guides,{depthNear,depthFar});if(view.guides.pass==='depth')Object.assign(view.guides,filmRange());passUI.sync();view.repaint();}}finally{busy=false;}writes.clear();showSave();agent.toggle(!scene.objects.length);},
  flush:async()=>{await writes.flush();if(writes.state.error)throw Error(writes.state.error);},
  save:()=>writes.changed(tx.record(),true),
  scene:()=>tx.scene,
  // What the viewport is shaded as, which is what a clip of the scene is rendered as.
  look:()=>view?.guides.pass||'lit',
  // One JPEG for each frame of the timeline asked for, through a camera, or as the scene cuts.
  frames:async function*(cameraId,frames){if(!view)throw Error('WebGL 2 is required.');if(tx.active||agent.preview)throw Error('Finish the edit in FilmBlock first.');pause();
    if(view.guides.pass==='depth'&&unranged(view.guides)){Object.assign(view.guides,filmRange(frames.filter((_,i)=>i%Math.ceil(frames.length/12)===0),cameraId));passUI.sync();}
    for(const [i,f] of frames.entries()){yield view.takeFrame(f,cameraId||cameraAt(doc,f)).url;if(i%8===7)await new Promise(r=>setTimeout(r));}},
  pictures,
  request:(method,params)=>agent.rpc(method,params),
};
window.filmblock=Object.freeze({request:api.request});
return api;
}
