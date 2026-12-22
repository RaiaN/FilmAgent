// THE REFERENCES a direction goes with: pictures and clips of the film, picked from its list or its
// drawer, or named with an @ in the direction. Each is { name, kind, thumb, frames: [{ url, time? }] };
// they stay attached for the directions that follow, until taken off.
export const referenceLimit=4;
export class ReferenceTray{
  constructor(agent,host){
    this.agent=agent;this.host=host;this.items=[];this.token=0;this.loading=false;
    const row=document.querySelector('.agent-compose .agent-row');this.button=document.createElement('button');this.button.id='ag-attach';this.button.textContent='Add a reference';row.prepend(this.button);
    this.tray=document.createElement('div');this.tray.id='ag-attachments';row.before(this.tray);
    this.button.onclick=()=>this.host.pickReference(ref=>this.add([ref]));
  }
  reset(){this.token++;this.loading=false;this.items=[];}
  // `refs` are the film's words for them; what the planner sees of each is made here.
  async add(words){
    const fresh=words.filter(w=>!this.items.some(r=>r.name===w));if(this.loading||!fresh.length)return;
    if(fresh.length+this.items.length>referenceLimit)throw Error('A direction takes up to '+referenceLimit+' references.');
    const token=++this.token;this.loading=true;this.agent.message('Getting '+fresh.map(w=>'@'+w).join(', ')+'…');this.agent.render();
    try{const next=await Promise.all(fresh.map(w=>this.host.reference(w)));if(token===this.token){this.items.push(...next.filter(n=>!this.items.some(r=>r.name===n.name)));this.agent.message('');}}
    finally{if(token===this.token){this.loading=false;this.agent.render();}}
  }
  draw(disabled){
    this.button.hidden=!!this.agent.activeTurn;this.button.disabled=disabled||this.loading||this.items.length>=referenceLimit;this.tray.replaceChildren();
    if(this.agent.activeTurn)return;
    for(const [i,ref] of this.items.entries()){const chip=document.createElement('div'),im=document.createElement('img'),label=document.createElement('span'),remove=document.createElement('button');
      im.src=ref.thumb;im.alt='';label.textContent='@'+ref.name+(ref.kind==='video'?' · '+ref.frames.length+' frames':'');remove.textContent='×';remove.setAttribute('aria-label','Take off '+ref.name);remove.disabled=disabled||this.loading;
      remove.onclick=()=>{this.items.splice(i,1);this.agent.render();};chip.append(im,label,remove);this.tray.append(chip);}
  }
}
