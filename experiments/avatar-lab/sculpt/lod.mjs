import {MeshoptSimplifier as simplifier} from '../../../apps/web/node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js';
import {readFileSync,writeFileSync} from 'node:fs';
await simplifier.ready;
for(const id of ['866','1760']){
 const path=new URL(`data/${id}-styles.json`,import.meta.url);
 const {parts,points}=JSON.parse(readFileSync(path));
 const lod={};
 for(const [slot,p] of Object.entries(parts)){
  const position=new Float32Array(p.ids.flatMap(i=>(p.points||points)[i]));
  const uv=new Float32Array(p.uv),indices=new Uint32Array(p.index);
  // Collapse edges to existing vertices only, retaining the native morph / clothing bindings.
  const ratios=slot==='skin'?[.74,.35,.16]:slot==='hair_short04'?[1,1,1]:slot.startsWith('hair_')?[.82,.54,.32]:slot.startsWith('eye')?[.68,.43,.28]:[.55,.24,.11];
  lod[slot]=ratios.map(r=>{
   const [out]=simplifier.simplifyWithAttributes(indices,position,3,uv,2,[.03,.03],null,3*Math.floor(indices.length/3*r),.08,[]);
   if(!out.length||out.some(i=>i>=p.ids.length))throw Error(slot);
   return Array.from(out);
  });
  console.log(id,slot,[p.index,...lod[slot]].map(a=>a.length/3));
 }
 writeFileSync(new URL(`data/${id}-lod.json`,import.meta.url),JSON.stringify(lod));
}
