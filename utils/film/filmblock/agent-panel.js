import {inspectScene,editScene,diffScene} from './agent-scene.js';
import {modelTurn,checkLighting} from './agent-provider.js';
import {queryEntities,apiSchema} from './entities.js';
import {id} from './model.js';
import {setupApiReference} from './api-reference.js';
import {ReferenceTray} from './references.js';
const $=id=>document.getElementById(id),node=(tag,s)=>{const n=document.createElement(tag);n.textContent=s;return n;};
// The @word being typed at the caret, or null.
const mentionAt=(text,caret)=>{const m=/(?:^|\s)@([\w-]*)$/.exec(text.slice(0,caret));return m?{query:m[1],start:caret-m[1].length-1}:null;};
export class AgentPanel{
  constructor(tx,editor,host){
    this.tx=tx;this.editor=editor;this.host=host;this.session=tx.session;this.history=[];this.open=false;this.after=true;
    $('agent-toggle').onclick=()=>this.toggle(true);$('inspector-tab').onclick=()=>this.toggle(false);
    const overlay=node('span','Unapplied preview');overlay.id='agent-overlay';overlay.hidden=true;$('viewport').append(overlay);
    this.reference=setupApiReference();
    this.refs=new ReferenceTray(this,host);this.setupIndex();
    $('ag-send').onclick=()=>this.send();$('ag-stop').onclick=()=>{this.stop('Stopped','No edit applied.');this.message('');this.render();$('ag-note').focus();};
    $('ag-before').onclick=()=>this.compare(false);$('ag-after').onclick=()=>this.compare(true);$('ag-frame').onclick=()=>this.editor.focus();
    $('ag-apply').onclick=()=>this.apply();$('ag-discard').onclick=()=>this.discard();
    $('ag-note').title='Enter to send · Shift+Enter for a new line';
    const note=$('ag-note'),mention=()=>{const at=mentionAt(note.value,note.selectionStart);this.mention=at;const r=note.getBoundingClientRect();
      host.mention(at&&{query:at.query,left:r.left,top:r.top,width:r.width,choose:word=>{const caret=note.selectionStart;note.setRangeText('@'+word+' ',at.start,caret,'end');this.mention=null;host.mention(null);note.focus();this.refs.add([word]).catch(e=>this.message(e.message,true));}});};
    note.oninput=mention;note.onclick=mention;note.onblur=()=>{this.mention=null;host.mention(null);};
    note.onkeydown=e=>{if(this.mention&&['ArrowDown','ArrowUp','Enter','Tab','Escape'].includes(e.key)&&host.mentionKey(e.key)){e.preventDefault();return;}
      if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();this.send();}};
    this.render();
  }
  setupIndex(){
    const box=node('details','');box.id='ag-entities';const title=node('summary','Scene entities');this.search=node('input','');this.search.placeholder='Find an entity by name or ID';this.search.setAttribute('aria-label','Find a scene entity');
    this.entityRows=node('div','');this.entityInfo=node('pre','');box.append(title,this.search,this.entityRows,this.entityInfo);$('ag-history').before(box);
    this.offset=0;box.ontoggle=()=>{if(box.open)this.drawIndex();};this.search.oninput=()=>{this.offset=0;this.drawIndex();};
  }
  drawIndex(){if(!$('ag-entities')?.open)return;const d=this.pending?.scene||this.tx.scene,ctx=this.editor.context(),params={q:this.search.value,limit:12,offset:this.offset};
    const page=queryEntities(d,ctx,'list',params);this.entityRows.replaceChildren();
    for(const it of page.items){const b=node('button',it.name+' · '+it.kind);b.type='button';b.title=it.ref;b.onclick=()=>{this.entityRef=it.ref;const detail=queryEntities(d,ctx,'get',{ref:it.ref});this.entityInfo.textContent=JSON.stringify(detail,null,2);this.message('Target: '+it.name);};this.entityRows.append(b);}
    for(const [s,n] of [['Previous',this.offset-12],['Next',page.nextOffset]])if(n!==null&&n>=0){const b=node('button',s);b.onclick=()=>{this.offset=n;this.drawIndex();};this.entityRows.append(b);}
    if(!page.items.length)this.entityRows.append(node('small','No matching entities.'));
    if(this.entityRef)try{this.entityInfo.textContent=JSON.stringify(queryEntities(d,ctx,'get',{ref:this.entityRef}),null,2);}catch{this.entityRef=null;this.entityInfo.textContent='';}
  }
  message(s,bad=false){$('ag-status').textContent=s;$('ag-status').dataset.error=String(bad);}
  stop(status='Stopped',message='No edit applied.'){if(this.request){if(this.activeTurn){if(this.activeTurn.committed){this.activeTurn.status='Applied';this.activeTurn.message=this.activeTurn.receipt+' Visual check stopped.';}else Object.assign(this.activeTurn,{status,message});}this.activeTurn=null;clearInterval(this.clock);this.request.abort();this.request=null;}}
  toggle(open){this.open=open;this.render();this.editor.redraw();if(open)$('ag-note').focus();}
  compare(after){this.after=after;this.render();this.editor.redraw();}
  get preview(){return this.open&&this.after&&this.pending&&this.tx.reviewable(this.pending)?this.pending.scene:null;}
  sync(){const {tx}=this;
    if(tx.session!==this.session){
      this.refs.reset();
      this.stop();tx.discard(this.pending);this.pending=null;this.session=tx.session;this.history=[];this.target=null;this.entityRef=null;this.offset=0;this.entityInfo.textContent='';this.changes=null;$('ag-note').value='';this.message('');this.render();
    }else if((this.pending&&!tx.reviewable(this.pending))||(this.request&&this.requestRevision!==tx.revision)){
      this.stop('Outdated','The scene changed before this edit could apply.');this.clearPending('Outdated');this.message('The working scene changed. Send the direction again.',true);this.render();
    }
    if(this.open){const {selection,frame}=this.editor.context(),d=this.preview||tx.scene;
      const target=d.objects.find(o=>o.id===(this.pending?this.target:selection));
      $('ag-context').textContent=(target?target.name:'Whole scene')+' · Frame '+frame;}
  }
  clearPending(status){
    this.tx.discard(this.pending);this.pending=null;this.previewID=null;this.changes=null;this.assetNotes=[];
    for(const item of this.history)if(item.status==='Preview')item.status=status;
  }
  render(){
    const open=this.open,pending=!!this.pending,waiting=!!this.request;
    $('agent-toggle').setAttribute('aria-pressed',open);$('inspector-tab').setAttribute('aria-pressed',!open);$('agent-pane').hidden=!open;$('props').hidden=open;$('otype').hidden=open;
    document.querySelector('.workspace').classList.toggle('agent-open',open);this.drawIndex();
    $('ag-review').hidden=!pending;$('ag-before').setAttribute('aria-pressed',!this.after);$('ag-after').setAttribute('aria-pressed',this.after);
    this.refs.draw(waiting||pending);
    $('ag-send').hidden=waiting;$('ag-send').disabled=waiting||pending||this.refs.loading;$('ag-stop').hidden=!waiting;$('ag-apply').disabled=waiting;
    $('agent-overlay').hidden=!this.preview;
    $('ag-diff').replaceChildren();if(pending){const lines=this.changes.lines;$('ag-count').textContent=lines.length+(lines.length===1?' change':' changes');
      const more=(i=0)=>{for(const line of lines.slice(i,i+100))$('ag-diff').append(node('li',line));if(i+100<lines.length){const b=node('button','Show more changes');b.onclick=()=>{b.remove();more(i+100);};$('ag-diff').append(b);}};more();}
    const list=$('ag-history');for(const d of list.querySelectorAll('details[data-trace]')){if(d.turn)d.turn[d.dataset.trace]=d.open;}list.replaceChildren();
    for(const t of this.history){const a=node('article','');a.append(node('strong',t.note));
      if(t.refs?.length){const media=node('div','');media.className='sent-media';for(const r of t.refs){const img=node('img','');img.src=r.thumb;img.alt='';media.append(img,node('span',r.label));}a.append(media);}
      if(t.comparison){const strip=node('div','');strip.className='compare-light';for(const [label,url] of t.comparison){const f=node('figure',''),im=node('img','');im.src=url;im.alt=label;f.append(im,node('figcaption',label));strip.append(f);}a.append(strip);}
      if(t===this.activeTurn){const state=node('p',t.message);state.className='turn-progress';state.setAttribute('role','status');const elapsed=node('small','');elapsed.id='ag-elapsed';a.append(state,elapsed);}
      else{a.append(node('p',t.message),node('small',t.status==='Applied'?'Applied · ⌘Z undoes it':t.status));if(['Failed','Stopped','Outdated'].includes(t.status)){const edit=node('button','Reuse direction');edit.onclick=()=>{if($('ag-note').value.trim()){this.message('Send or clear your draft before reusing a direction.');return;}$('ag-note').value=t.note;$('ag-note').focus();};a.append(edit);}}
      const trace=(label,payload,key,expanded)=>{const box=node('details','');box.className='agent-trace';box.dataset.trace=key;box.turn=t;
        box.open=t[key]??expanded;box.append(node('summary',label));
        const show=()=>{if(box.open&&!box.querySelector('pre'))box.append(node('pre',JSON.stringify(payload,null,2)));};show();box.ontoggle=show;a.append(box);};
      if(t.lookups?.length)trace('Scene lookups ('+t.lookups.length+')',t.lookups,'readsOpen',false);
      if(t.instructions){const n=t.instructions.ops?.length||0;
        trace(n?'Scene instructions ('+n+')':'Viewport instruction',t.instructions,'opsOpen',t===this.history.at(-1));}
      if(t.filmChecks?.length)trace('Camera verification · '+t.filmChecks.map(r=>r.samples+' frames, '+r.worstErrorPx.toFixed(2)+' px max, '+r.blockedFrames+' occluded').join('; '),t.filmChecks,'filmOpen',false);
      list.append(a);}
    this.tick();
  }
  tick(){const e=$('ag-elapsed');if(e&&this.activeTurn)e.textContent=Math.floor((Date.now()-this.activeTurn.started)/1000)+'s';}
  checkMoves(base,next,item,ops){
    const reports=[];if(item)item.filmChecks=reports;
    for(const o of next.objects){const old=base.objects.find(x=>x.id===o.id);
      const baked=!o.cameraMove&&old?.cameraMove&&ops.some(op=>op.op==='bakeCameraMove'&&[o.id,'object/'+o.id].includes(op.camera)),rig=o.cameraMove||(baked&&old.cameraMove);
      if(!rig)continue;
      const r=this.editor.verifyCamera(next,o.id,rig);reports.push(r);if(!r.passed)throw Error('The move of '+o.name+' does not hold: '+r.problem+'. No edit applied.');
    }return reports;
  }
  async propose(note,ops,frame,prior,message,valid=()=>true){
    const base=prior?.scene||this.tx.scene,working=this.tx.scene;
    const next=this.tx.propose(d=>editScene(d,ops,frame,this.editor),prior);
    try{await this.editor.prepare(base,next.scene);const filmChecks=this.checkMoves(base,next.scene,null,ops);
      if(!valid()||!this.tx.reviewable(next)||prior!==this.pending||this.tx.active)throw Error('Scene or proposal changed. Request a fresh preview.');
      const delta=diffScene(working,next.scene),last=diffScene(base,next.scene);
      if(!delta.lines.length){this.tx.discard(next);this.clearPending('Revised');this.target=null;this.message('Back to the working scene. Nothing to apply.');return;}
      const assetNotes=ops.filter(o=>o.op==='uniqueAsset'||o.op==='samples'||o.op==='write'&&String(o.ref).startsWith('asset/')).map(o=>o.op==='samples'?o.ref+': rows '+o.offset+'–'+(o.offset+o.values.length-1)+' → '+JSON.stringify(o.values).slice(0,240):o.op==='uniqueAsset'?'Make asset private to '+o.target:o.ref+' · '+JSON.stringify(o.set).slice(0,600));
      this.assetNotes=[...(prior?this.assetNotes||[]:[]),...assetNotes];delta.lines.push(...this.assetNotes);
      this.tx.discard(prior);this.pending=next;this.previewID=id();this.changes=delta;this.target=last.ids.find(id=>next.scene.objects.some(o=>o.id===id))||this.editor.context().selection;this.after=true;
      for(const t of this.history)if(t.status==='Preview')t.status='Revised';this.history.push({note,message,status:'Preview'});if(this.history.length>24)this.history.shift();
      this.history.at(-1).filmChecks=filmChecks;this.message('Preview only. Apply to save, or enter a follow-up.');return filmChecks;
    }catch(e){this.tx.discard(next);throw e;}
  }
  async rpc(method,p={}){
    this.sync();const tx=this.tx,status={session:tx.session,revision:tx.revision,preview:this.pending?this.previewID:null};
    if(method==='status')return {...status,name:tx.scene.name,editor:this.editor.context()};
    if(method==='schema')return apiSchema;
    if(p.session!==undefined&&p.session!==tx.session||p.revision!==undefined&&p.revision!==tx.revision)throw Error('Stale scene revision. Inspect again.');
    if(p.preview&&p.preview!==status.preview)throw Error('Stale preview.');
    if(method==='verifyCamera')return {...status,...this.editor.verifyCamera(p.preview?this.pending.scene:tx.scene,p.camera)};
    if(['list','get','samples'].includes(method))return {...status,...queryEntities(p.preview?this.pending.scene:tx.scene,this.editor.context(),method,p)};
    if(this.request||this.tx.active||this.editor.blocked())throw Error('Finish the current edit first.');
    if(p.session!==tx.session||p.revision!==tx.revision)throw Error('Pass session and revision from status.');
    if(method==='navigate'){this.editor.navigate(p.set);return {editor:this.editor.context()};}
    if(method!=='propose')throw Error('Unknown method. Approval belongs to the artist.');
    if(status.preview!==(p.preview||null))throw Error('Another preview is open. Inspect it or discard it first.');
    this.toggle(true);const ctl=new AbortController();this.request=ctl;this.requestRevision=tx.revision;this.render();
    try{const filmChecks=await this.propose(String(p.note||'External agent edit').slice(0,4000),p.ops,this.editor.context().frame,this.pending,'External agent proposal.',()=>!ctl.signal.aborted);
      return {session:tx.session,revision:tx.revision,preview:this.previewID,changes:this.changes?.lines.length||0,filmChecks:filmChecks||[],state:'awaiting artist review'};
    }finally{if(this.request===ctl){this.request=null;this.render();this.editor.redraw();}}
  }
  async send(){
    if(this.request||this.refs.loading)return;
    const note=$('ag-note').value.trim();if(!note){this.message('Say what to build or change first.');$('ag-note').focus();return;}
    if(this.pending){this.message('Apply or discard the preview first.');return;}
    // an @ typed by hand is a reference like one picked from the list
    try{await this.refs.add(this.host.refsIn(note));}catch(e){this.message(e.message,true);return;}
    this.sync();if(this.tx.active||this.editor.blocked()){this.message('Finish the current edit first.',true);return;}
    const base=this.tx.scene,{selection:selected,frame}=this.editor.context(),refs=this.refs.items.slice();
    const recent=this.history.filter(t=>!['Stopped','Failed','Outdated'].includes(t.status)).slice(-8).map(t=>({direction:t.note,reply:t.message,state:t.status,...(t.filmChecks?.length?{cameraVerification:t.filmChecks}:{})}));
    const rev=this.tx.revision,session=this.tx.session,ctl=new AbortController();this.request=ctl;this.requestRevision=rev;
    const item={note,refs:refs.map(r=>({thumb:r.thumb,label:'@'+r.name})),started:Date.now(),message:'Working on it…',status:'In progress'};
    this.activeTurn=item;this.history.push(item);if(this.history.length>24)this.history.shift();
    $('ag-note').value='';$('ag-note').focus();this.message('');this.render();$('ag-history').lastElementChild?.scrollIntoView({block:'nearest'});
    this.clock=setInterval(()=>this.tick(),1000);
    const progress=s=>{if(this.request===ctl){item.message=s;const p=$('ag-history').querySelector('.turn-progress');if(p)p.textContent=s;}};
    const current=this.editor.context(),query=(m,p)=>m==='verifyCamera'?this.editor.verifyCamera(base,p.camera):queryEntities(base,current,m,p);
    const lookup=(method,params)=>{(item.lookups??=[]).push({method,params:structuredClone(params)});this.render();return query(method,params);};
    const stopped=()=>this.request!==ctl||ctl.signal.aborted;
    // An answer is tried on the live scene: it lands as one step that can be undone, or says why not.
    const accept=async turn=>{
      if(stopped()||session!==this.tx.session||rev!==this.tx.revision)return null;
      if(turn.ops.length||turn.navigate){item.instructions=structuredClone({...(turn.ops.length?{ops:turn.ops}:{}),...(turn.navigate?{navigate:turn.navigate}:{})});this.render();}
      if(turn.navigate){if(turn.ops.length)throw Error('Send "navigate" on its own, without operations.');this.editor.navigate(turn.navigate);}
      if(!turn.ops.length)return {turn};
      progress('Checking the edit…');const edit=this.tx.propose(d=>editScene(d,turn.ops,frame,this.editor));
      try{await this.editor.prepare(base,edit.scene);this.checkMoves(base,edit.scene,item,turn.ops);if(stopped())return null;
        const {lines,ids}=diffScene(base,edit.scene);this.tx.approve(edit);this.requestRevision=this.tx.revision;return {turn,lines,ids,scene:edit.scene};
      }finally{this.tx.discard(edit);}
    };
    try{
      const config={words:this.host.words,ask:this.host.ask},before=refs.length&&base.objects.length?this.editor.litEvidence(frame):null;
      const done=await modelTurn(config,{direction:note,current:inspectScene(base,selected,frame),editor:current,tools:apiSchema,target:this.entityRef?query('get',{ref:this.entityRef}):null,recent},{signal:ctl.signal,query:lookup,refs,progress,before,accept});
      if(!done||this.request!==ctl)return;
      const {turn,lines,ids,scene}=done;
      if(!lines){Object.assign(item,{message:turn.message,status:turn.navigate?'View changed':'Reply'});return;}
      const receipt=turn.message||lines.slice(0,3).join('; ')||'Updated the scene.';
      Object.assign(item,{message:receipt,receipt,status:'Applied',committed:true});this.editor.committed(ids.find(id=>scene.objects.some(o=>o.id===id))||selected);
      if(before&&(turn.checkLighting||ids.some(id=>[...scene.objects,...base.objects].some(o=>o.id===id&&o.kind==='Point light'))||base.keyIntensity!==scene.keyIntensity||base.ambientIntensity!==scene.ambientIntensity)){
        try{
          const after=this.editor.litEvidence(frame,before.shot);
          item.comparison=[['Before',before.url],['After',after.url]];this.render();progress('Applied · comparing the light with the reference…');
          const said=await checkLighting(config,note,refs,before,after,ctl.signal);if(this.request===ctl)item.message=said;
        }catch(e){if(this.request===ctl)item.message=item.receipt+' The light could not be compared: '+(e.message||e);}
      }
    }catch(e){if(this.request===ctl)Object.assign(item,{status:'Failed',message:e.message||String(e)});}
    finally{if(this.request===ctl){clearInterval(this.clock);this.activeTurn=null;this.request=null;this.render();this.editor.redraw();}}
  }
  discard(){this.stop();this.clearPending('Discarded');this.target=null;this.message('Discarded. The scene is unchanged.');this.render();this.editor.redraw();}
  apply(){if(!this.pending||this.request)return;
    try{if(this.editor.blocked())throw Error('Finish the current edit first.');
      const changed=this.tx.approve(this.pending),id=this.target;this.clearPending('Applied');this.message(changed?'Applied. Undo reverts the entire edit.':'The scene is unchanged.');
      this.render();this.editor.committed(id);
    }catch(e){this.sync();this.message(e.message,true);this.render();this.editor.redraw();}
  }
}
