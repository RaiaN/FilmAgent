import {cameraAt,stretches,subtree} from './model.js';
import {SceneTransactions} from './transactions.js';
import {inspectScene,editScene,diffScene} from './agent-scene.js';
import {queryEntities,apiSchema,meshKinds} from './entities.js';
import {bakeCamera,orientCamera} from './camera-motion.js';
import {Stage,editablePrimitive} from './stage.js';
import {modelTurn} from './agent-provider.js';
import {coloursFor} from './film.js';

// THE BLOCKOUT, on the server: the same turn as the tab's agent pane, on a new scene or one that
// exists, with code checking what must hold: a camera to film from, every camera aimed, everyone the
// shot has, by name, and each of them in the picture at some point. Everything wrong with an answer
// goes back once, together. What is still wrong then refuses the blockout; an operation that
// still does not work, fewer cameras than the shot has, someone out of the picture and a subject hidden for a while are reported.
const LOOK_AT=[0,.25,.5,.75,1];

const same=(a,b)=>String(a).trim().toLowerCase()===String(b).trim().toLowerCase();
// A person's colour goes on their figure; on the whole of a mover built from other shapes.
const paint=(doc,root,color)=>{const ids=subtree(doc,root.id),parts=doc.objects.filter(o=>ids.has(o.id)&&meshKinds.includes(o.kind)),figures=parts.filter(o=>o.kind==='Human figure');for(const o of figures.length?figures:parts)o.color=color;};

export async function planBlockout({scene,isNew=true,direction,people=[],cast=people,cameras=0,refs=[],words,ask}){
  const tx=new SceneTransactions();tx.reset(scene);const base=tx.scene,stage=new Stage(),session={selection:null,frame:base.start};
  // in a new scene a camera is aimed at where its subject is halfway through what it films
  const aims=new Map(),turned=new Set(),colours=coloursFor(people,cast),services={bakeCamera,orientCamera,bake:editablePrimitive,aimed:(camera,aim)=>aims.set(camera,aim),turned:camera=>turned.add(camera),...(isNew?{aimFrame:(d,o)=>{const s=stretches(d).find(x=>x.camera===o.id);return s?Math.round((s.from+s.to)/2):base.start;}}:{})};let left=[],hidden=[],floating=[],leftOut=[],fewer=null;
  // the names of people the film never has in its picture, looking through the camera that films
  const outOfPicture=(doc,parts=stretches(doc))=>{const at=[...new Set(parts.flatMap(s=>LOOK_AT.map(k=>Math.round(s.from+k*(s.to-s.from)))))];
    const seen=new Set();for(const f of at){stage.sync(doc,null,f);for(const name of people){const p=stage.inPicture(cameraAt(doc,f),doc.objects.find(x=>same(x.name,name)).id,[0,0,1.2]);if(p.ahead&&p.x>0&&p.x<1&&p.y>0&&p.y<1)seen.add(name);}}
    return people.filter(n=>!seen.has(n));};
  // the figures a camera shows over what it films
  const filmed=(doc,camera)=>{const figures=doc.objects.filter(o=>o.kind==='Human figure'),out=new Set();
    for(const s of stretches(doc).filter(x=>x.camera===camera))for(const k of LOOK_AT){stage.sync(doc,null,Math.round(s.from+k*(s.to-s.from)));for(const o of figures)if(!out.has(o)&&stage.shows(camera,o.id))out.add(o);}
    return [...out];};
  // A camera that looks straight down has no rotation at all, so only one the answer never turned counts.
  const unaimed=o=>o.kind==='Camera'&&!turned.has(o.id)&&!o.cameraMove&&!o.parent&&o.r.every(v=>v===0)&&!['rx','ry','rz'].some(c=>o.keys[c]?.length);
  const accept=async(answer,last)=>{
    if(!answer.ops.length)throw Error(answer.message||await words('nothing-built'));
    aims.clear();turned.clear();leftOut=[];fewer=null;
    const edit=tx.propose(d=>{editScene(d,structuredClone(answer.ops),base.start,{...services,loose:true,...(last?{leaveOut:line=>leftOut.push(line)}:{})});
      if(!isNew)return;
      // the place of a group written again on something inside it is the group's place, not a second step
      for(const o of d.objects){const p=o.parent&&d.objects.find(x=>x.id===o.parent)?.p;if(p&&(p[0]||p[1])&&Math.hypot(o.p[0]-p[0],o.p[1]-p[1])<.01)o.p=[0,0,o.p[2]-p[2]];}
      for(const name of people){const o=d.objects.find(x=>same(x.name,name));if(o)paint(d,o,colours.get(name));}});
    const next=edit.scene,wrong=[],doubts=[];hidden=[];left=[];floating=[];
    if(!next.camera)wrong.push(await words('no-camera'));
    const filming=next.camera?new Set(stretches(next).map(s=>s.camera)).size:0;
    if(filming&&filming<cameras){fewer={planned:cameras,built:filming};doubts.push(await words('fewer-cameras',fewer));}
    const missing=people.filter(n=>!next.objects.some(o=>same(o.name,n)));
    if(missing.length)wrong.push(await words('missing-people',{names:missing.join(', ')}));
    const blind=next.objects.filter(unaimed);
    if(blind.length)wrong.push(await words('not-aimed',{cameras:blind.map(o=>o.name).join(', ')}));
    for(const o of next.objects)if(o.cameraMove){const r=stage.verifyCamera(next,o.id);
      if(!r.passed)(r.steady?doubts:wrong).push(await words('camera-move',{camera:o.name,problem:r.problem}));
      if(r.blockedFrames)hidden.push({camera:o.name,subject:next.objects.find(x=>x.id===o.cameraMove.aim.target).name,by:r.firstBlocker.name,seconds:Math.round(r.blockedFrames/next.fps*10)/10});}
    const named=id=>next.objects.find(x=>x.id===id);
    for(const s of next.camera?stretches(next):[]){const o=named(s.camera),aim=aims.get(o.id);if(o.cameraMove)continue;
      if(aim){const r=stage.watch(next,o.id,aim,s.from,s.to);if(r.blocked)hidden.push({camera:o.name,subject:named(aim.target).name,by:r.by,seconds:r.seconds});
        if(r.mostly)doubts.push(await words('camera-blocked',{camera:o.name,thing:r.by,subject:named(aim.target).name}));}
      else if(isNew){stage.sync(next,null,Math.round((s.from+s.to)/2));const thing=stage.filledBy(o.id);if(thing)doubts.push(await words('camera-against',{camera:o.name,thing}));
        else if(people.length&&!missing.length&&outOfPicture(next,[s]).length===people.length)doubts.push(await words('camera-empty',{camera:o.name,from:s.from,to:s.to}));}}
    // a changed scene keeps people in the picture of every camera that had them
    if(!isNew&&next.camera)for(const id of new Set(stretches(next).map(s=>s.camera))){const o=named(id),had=stretches(base).some(s=>s.camera===id)?filmed(base,id):[];
      const still=had.filter(f=>named(f.id));if(!still.length||filmed(next,id).length)continue;
      const s=stretches(next).find(x=>x.camera===id),subject=still.map(f=>f.name).join(', ');stage.sync(next,null,s.from);const by=stage.between(id,still[0].id,[0,0,1.2])||'';
      hidden.push({camera:o.name,subject,by,seconds:Math.round((s.to-s.from+1)/next.fps*10)/10});doubts.push(await words('camera-lost',{camera:o.name,names:subject}));}
    if(isNew&&!missing.length){stage.sync(next,null,next.start);
      for(const name of people){const root=next.objects.find(x=>same(x.name,name)),inside=subtree(next,root.id),figure=next.objects.find(x=>inside.has(x.id)&&x.kind==='Human figure');const gap=figure&&stage.footing(figure.id,root.id);
        if(gap){floating.push(name);doubts.push(await words('not-standing',{name,feet:gap.feet.toFixed(1),thing:gap.name,top:gap.z.toFixed(1)}));}}}
    if(next.camera&&!missing.length){left=outOfPicture(next);if(left.length)doubts.push(await words('out-of-picture',{names:left.join(', ')}));}
    if(wrong.length||doubts.length&&!last)throw Error([...wrong,...doubts].join('\n'));
    return {message:answer.message,edit};
  };
  const {message,edit}=await modelTurn({words,ask},{direction,current:inspectScene(base,null,base.start),editor:session,tools:apiSchema},{query:(m,p)=>queryEntities(base,session,m,p),refs,accept});
  tx.approve(edit);
  return {scene:tx.scene,message,changes:diffScene(base,tx.scene).lines.length,not_in_picture:left,hidden,floating,leftOut,fewer};
}
