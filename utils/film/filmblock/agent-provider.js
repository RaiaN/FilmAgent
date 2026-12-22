// THE SCENE AGENT'S TURN: a direction, the live scene and its references go to the film's planner, which
// may look things up in the scene first and answers with scene operations. The tab and the server's
// blockout tool run this same turn. `config` brings what each of them has:
//   words(step, slots)                → a step of skills/tools/filmblock/SKILL.md
//   ask({ system, prompt, images })   → the planner's answer, as text
// Every picture rides as "Image 1", "Image 2"… in the order it is attached.
const LOOKUPS=12,LOOKUP_CHARS=18000,KEPT_TURNS=4;
// The reply as JSON. A quote mark left behind a closing bracket is dropped where the parser stops at it.
function readJson(text){
  for(let slips=0;;slips++)try{return JSON.parse(text);}catch(e){
    const at=Number(/position (\d+)/.exec(e.message)?.[1]);
    if(slips>=16||text[at]!=='"'||!/[\]}]\s*$/.test(text.slice(0,at)))throw Error('The reply is not one JSON object: '+e.message);
    text=text.slice(0,at)+text.slice(at+1);}
}
export function parseReply(raw){
  if(typeof raw!=='string'||raw.length>180000)throw Error('The planner returned an unreadable reply.');
  const result=readJson(raw.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));
  if(typeof result?.message!=='string'||!Array.isArray(result.ops)||result.ops.length>128)throw Error('The reply needs "message" as text and "ops" as a list of at most 128 operations.');
  if(result.read!==undefined&&(!Array.isArray(result.read)||result.read.length>6))throw Error('"read" is a list of at most 6 lookups.');
  if(result.read?.length&&(result.ops.length||result.navigate))throw Error('Send lookups on their own, before any edit.');
  return {message:result.message.slice(0,2400),ops:result.ops,read:result.read,navigate:result.navigate,checkLighting:result.checkLighting===true};
}
function gallery(){
  const images=[],lines=[];
  return {images,lines,add:(label,url)=>{images.push(url);lines.push(JSON.stringify({['Image '+images.length]:label}));}};
}
const attach=(g,refs)=>refs.forEach((r,i)=>r.frames.forEach(f=>g.add({reference:i+1,name:r.name,kind:r.kind,...(f.time===undefined?{}:{seconds:f.time})},f.url)));
// `accept(answer, last)` tries the answer: it returns what came of it, or throws an Error whose message
// says what is wrong. A refused answer goes back once with that reason; `last` says it has been.
export async function modelTurn(config,context,{signal,query,refs=[],before=null,progress=()=>{},accept=a=>a}){
  const g=gallery();attach(g,refs);if(before)g.add({render:'now',camera:before.shot.label,frame:before.shot.frame},before.url);
  const system=(await Promise.all(['edit',...(refs.length?['references']:[]),...(before?['render-now']:[])].map(s=>config.words(s)))).join('\n\n');
  const turns=[];let asked=0,refused=false;
  for(;;){
    const raw=await config.ask({system,prompt:[JSON.stringify(context),...g.lines,...turns.slice(-KEPT_TURNS)].join('\n\n'),images:g.images});
    if(signal?.aborted)throw Error('Stopped.');
    try{
      const answer=parseReply(raw);
      if(!answer.read?.length)return await accept(answer,refused);
      if(++asked>LOOKUPS)throw Object.assign(Error('The planner reached its lookup limit. Name what to change more closely.'),{final:true});
      progress('Looking through the scene…');
      const results=answer.read.map(r=>{try{const v=query(r.method,r.params||{});if(JSON.stringify(v).length>LOOKUP_CHARS)throw Error('Ask for a smaller page or a specific property path.');return v;}catch(e){return {error:e.message};}});
      turns.push(JSON.stringify({your_reply:{read:answer.read}}),JSON.stringify({results}));
    }catch(e){
      if(refused||e.final||signal?.aborted)throw e;
      refused=true;progress('Correcting the edit…');
      turns.push(JSON.stringify({your_reply:raw}),await config.words('fix',{problem:e.message}));
    }
  }
}
// What the light of the scene did against the reference, before and after an edit.
export async function checkLighting(config,note,refs,before,after,signal){
  const g=gallery();attach(g,refs);g.add({render:'before'},before.url);g.add({render:'after'},after.url);
  const raw=await config.ask({system:await config.words('compare-lighting'),prompt:[JSON.stringify({direction:note,camera:before.shot.label,frame:before.shot.frame}),...g.lines].join('\n\n'),images:g.images});
  if(signal?.aborted)throw Error('Stopped.');
  const answer=parseReply(raw);if(answer.ops.length||answer.read||answer.navigate||!answer.message.trim())throw Error('The comparison came back unreadable.');return answer.message;
}
