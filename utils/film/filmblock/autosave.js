// AUTOSAVE: an edit is kept a moment after the last one, one save at a time, always the newest scene.
// A save that fails says so and waits for the next edit or for Save again.
const IDLE_MS=2500;
export class Autosave{
  constructor(save,report=()=>{}){this.save=save;this.report=report;this.next=null;this.running=null;this.state={};}
  #say(s){this.state=s;this.report(s);}
  changed(record,now=false){this.next=record;this.#say({pending:true});clearTimeout(this.timer);if(now)return this.flush();this.timer=setTimeout(()=>this.flush(),IDLE_MS);return null;}
  clear(){clearTimeout(this.timer);this.next=null;this.#say({});}
  async flush(){clearTimeout(this.timer);
    if(this.running){await this.running;return this.next?this.flush():undefined;}
    const r=this.next;if(!r)return undefined;this.next=null;
    this.running=(async()=>{try{await this.save(r);if(!this.next)this.#say({saved:true});}catch(e){this.next??=r;this.#say({error:e.message||String(e)});}})();
    await this.running;this.running=null;return this.next&&!this.state.error?this.flush():undefined;
  }
}
