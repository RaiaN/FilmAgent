import {validate} from './model.js';
// A SCENE AS FILES of the media store: one JSON document, and each model it holds as a GLB file of its
// own, which the document names by address. `put(dataUrl)` stores a file and answers with its address;
// `getText(url)` and `getBase64(url)` read one back.
const isFile=s=>s.startsWith('/')||/^https?:/.test(s);
const base64=s=>{const bytes=new TextEncoder().encode(s);let out='';for(let i=0;i<bytes.length;i+=16384)out+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(out);};
export async function packScene(scene,put){
  const assets=Object.fromEntries(await Promise.all(Object.entries(scene.assets).map(async([k,s])=>[k,isFile(s)?s:await put('data:model/gltf-binary;base64,'+s)])));
  return put('data:application/json;base64,'+base64(JSON.stringify({...scene,assets})));
}
export async function unpackScene(url,{getText,getBase64}){
  const scene=JSON.parse(await getText(url));if(!scene?.assets||typeof scene.assets!=='object')throw Error('This file is not a FilmBlock scene.');
  scene.assets=Object.fromEntries(await Promise.all(Object.entries(scene.assets).map(async([k,s])=>[k,isFile(s)?await getBase64(s):s])));
  return validate(scene);
}
