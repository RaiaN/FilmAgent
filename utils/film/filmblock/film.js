import {fresh,stretches,subtree} from './model.js';
import {meshKinds} from './entities.js';
// WHAT THE FILM KNOWS OF A BLOCKOUT, and what a blockout is given of the film. No 3D engine here: the
// film tools and the tab read a scene through this.

// A blockout's frame rate, and the longest it runs: what one take can.
export const FPS=24;
export const MAX_SECONDS=30;

// The colours people are told apart by, in the order they are dealt.
export const PEOPLE_COLOURS=[['blue','#3f6fd8'],['red','#d0453e'],['green','#3f9c57'],['yellow','#e3bf3b'],['purple','#8a55c9'],['orange','#e08334'],['pink','#e07fb0'],['teal','#2f9d9d'],['white','#f2f2f0'],['black','#262626']];
// The colour of each person: the one their place in the film's cast gives them, so they keep it from
// shot to shot, or the next free one when somebody else of the shot has it.
export function coloursFor(people,cast=people){
  const n=PEOPLE_COLOURS.length,taken=new Set(),out=new Map();
  for(const [i,name] of people.entries()){const at=cast.indexOf(name);let k=(at<0?cast.length+i:at)%n;if(taken.size<n)while(taken.has(k))k=(k+1)%n;taken.add(k);out.set(name,PEOPLE_COLOURS[k][1]);}
  return out;
}
const NAMES=[...PEOPLE_COLOURS,['grey','#8c9196'],['brown','#7d5a3c']];
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
// The colour word nearest a hex colour.
export const colourWord=hex=>{const a=rgb(hex);return NAMES.map(([n,h])=>[n,rgb(h).reduce((s,v,i)=>s+(v-a[i])**2,0)]).sort((x,y)=>x[1]-y[1])[0][0];};

// Who the scene holds: every human figure, by the object it stands as, and every other thing that
// crosses the ground. `figure` tells the two apart.
export function peopleOf(doc){
  const byId=new Map(doc.objects.map(o=>[o.id,o])),out=new Map();
  for(const o of doc.objects)if(o.kind==='Human figure'){let root=o;while(byId.get(root.parent)&&byId.get(root.parent).category===o.category&&byId.get(root.parent).kind==='Group')root=byId.get(root.parent);
    if(!out.has(root.id))out.set(root.id,{id:root.id,name:root.name,colour:colourWord(o.color),figure:true});}
  const taken=new Set([...out.keys()].flatMap(i=>[...subtree(doc,i)]));
  for(const o of doc.objects){if(taken.has(o.id)||o.kind==='Camera'||o.kind==='Point light'||!['px','py'].some(c=>new Set((o.keys[c]||[]).map(k=>k.v)).size>1))continue;
    const ids=subtree(doc,o.id),part=doc.objects.find(x=>ids.has(x.id)&&meshKinds.includes(x.kind));ids.forEach(i=>taken.add(i));
    if(part)out.set(o.id,{id:o.id,name:o.name,colour:colourWord(part.color),figure:false});}
  return [...out.values()];
}
// A blockout with nothing in it yet.
export const emptyScene=(name,seconds)=>({...fresh(),name:name||'Untitled',fps:FPS,start:1,end:Math.max(2,Math.round(seconds*FPS)),openingView:'activeCamera'});
export const camerasOf=doc=>doc.objects.filter(o=>o.kind==='Camera').map(({id,name})=>({id,name,active:id===doc.camera}));
// What each camera films, in order: { name, from, to } in frames.
export const cutOf=doc=>stretches(doc).map(({camera,from,to})=>({name:doc.objects.find(o=>o.id===camera).name,from,to}));
export const secondsOf=doc=>Math.round((doc.end-doc.start+1)/doc.fps*100)/100;

// A reference as the planner sees it: a picture as it is, a clip as frames across its length.
// `getFrames({ url, timestamps, maxWidth })` answers with [{ t, url }].
const MOMENTS=[.03,.22,.41,.6,.79,.97];
export async function referenceOf({name,type,url,poster='',seconds=0},getFrames){
  if(type==='image')return {name,kind:'image',thumb:url,frames:[{url}]};
  if(type!=='video')throw Error(name+' is neither a picture nor a video.');
  if(!(seconds>0))throw Error(name+' has no length on record, so its frames cannot be read.');
  const {frames}=await getFrames({url,timestamps:MOMENTS.map(k=>Math.round(k*seconds*100)/100),maxWidth:960});
  if(!frames?.length)throw Error('No frames came back from '+name+'.');
  return {name,kind:'video',thumb:poster||frames[0].url,frames:frames.map(f=>({url:f.url,time:f.t}))};
}

// THE BLOCKOUT AS A CLIP runs a little shorter than the take it is a reference for: a clip of the same
// length and shape as the take is taken for a video to edit, and comes back copied. The motion keeps
// its order and is squeezed evenly. Answers with the timeline frame each picture of the clip shows.
// What it can be rendered as, and whether people are told apart by colour in it.
export const CLIP_LOOKS={lit:{colours:true},albedo:{colours:true},clay:{colours:false},depth:{colours:false}};
const SHORTER_S=.5;
export function clipFrames(doc){
  const seconds=secondsOf(doc),n=Math.max(2,Math.round((seconds-SHORTER_S)*FPS));
  return Array.from({length:n},(_,i)=>doc.start+i*(doc.end-doc.start)/(n-1));
}
