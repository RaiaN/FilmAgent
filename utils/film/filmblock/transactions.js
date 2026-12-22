import {fresh,id,tidyCuts,validate} from './model.js';

// Only a transaction owns mutable scene data. Assets are immutable base64 strings:
// the draft copies their index, not the bytes. Old revisions can safely share them.
function copy(d){return {...structuredClone({...d,assets:undefined}),assets:{...d.assets}};}
function freeze(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;}
function seal(d){
  const needed=new Set(d.objects.map(o=>o.asset).filter(Boolean));
  for(const a of Object.keys(d.assets))if(!needed.has(a))delete d.assets[a];
  return freeze(validate(tidyCuts(d)));
}
function same(a,b){
  return JSON.stringify({...a,assets:undefined})===JSON.stringify({...b,assets:undefined})&&
    Object.keys(a.assets).length===Object.keys(b.assets).length&&Object.keys(a.assets).every(k=>a.assets[k]===b.assets[k]);
}
export class SceneTransactions {
  #scene; #draft=null; #undo=[]; #redo=[]; #notify; #id; #revision; #proposals=new WeakSet();
  constructor(notify=()=>{}){this.#notify=notify;this.reset(fresh());}
  get scene(){return this.#scene;}
  get session(){return this.#id;}
  get revision(){return this.#revision;}
  get active(){return this.#draft!==null;}
  get canUndo(){return !!this.#undo.length;}
  get canRedo(){return !!this.#redo.length;}
  record(){return Object.freeze({session:this.#id,revision:this.#revision,scene:this.#scene,time:Date.now()});}
  reset(input,session=id()){
    const next=seal(copy(input));this.#draft=null;this.#scene=next;this.#id=session;this.#revision=0;this.#undo=[];this.#redo=[];
  }
  begin(){if(this.active)throw Error('Finish the current edit first.');this.#draft=copy(this.#scene);}
  stage(fn){if(!this.active)throw Error('No edit is active.');try{return fn(this.#draft);}catch(e){this.cancel();throw e;}}
  // A fresh immutable read view is needed only while displaying a gesture preview.
  preview(){return this.active?freeze(copy(this.#draft)):this.#scene;}
  cancel(){this.#draft=null;}
  #publish(next){this.#scene=next;this.#revision++;this.#notify(this.record());return true;}
  commit(){
    if(!this.active)return false;const draft=this.#draft;this.#draft=null;const next=seal(draft);
    return this.#accept(next);
  }
  #accept(next){
    if(same(this.#scene,next))return false;
    this.#undo.push(this.#scene);if(this.#undo.length>70)this.#undo.shift();this.#redo=[];return this.#publish(next);
  }
  run(fn){this.begin();try{this.stage(fn);return this.commit();}catch(e){this.cancel();throw e;}}
  reviewable(p){return !!p&&this.#proposals.has(p)&&p.session===this.#id&&p.revision===this.#revision;}
  propose(fn,prior=null){
    if(this.active)throw Error('Finish the current edit first.');
    if(prior&&!this.reviewable(prior))throw Error('The scene changed. Start a new preview.');
    const base=prior?.scene||this.#scene,d=copy(base);fn(d);const next=seal(d);
    if(same(base,next))throw Error('This edit would leave the scene unchanged.');
    const p=Object.freeze({scene:next,session:this.#id,revision:this.#revision});this.#proposals.add(p);return p;
  }
  approve(p){
    if(this.active)throw Error('Finish the current edit first.');
    if(!this.reviewable(p))throw Error('The scene changed. Start a new preview.');
    this.#proposals.delete(p);return this.#accept(p.scene);
  }
  discard(p){this.#proposals.delete(p);}
  history(redo=false){
    if(this.active)throw Error('Finish the current edit first.');
    const from=redo?this.#redo:this.#undo,to=redo?this.#undo:this.#redo;
    if(!from.length)return false;to.push(this.#scene);return this.#publish(from.pop());
  }
}
