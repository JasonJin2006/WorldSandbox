import {MeshoptSimplifier as opt} from '../../../apps/web/node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js';
import {readFileSync,writeFileSync} from 'node:fs';
await opt.ready;
const file=new URL('./extra.json',import.meta.url),parts=JSON.parse(readFileSync(file));
for(const [name,p] of Object.entries(parts)){
 const target=name==='hair_06'?2300:1700;
 if(p.index.length<=target*3)continue;
 const [indices]=opt.simplify(new Uint32Array(p.index),new Float32Array(p.pos),3,target*3,.015,[]);
 const remap=new Map(),vertices=[];
 p.index=Array.from(indices,i=>{if(!remap.has(i)){remap.set(i,remap.size);vertices.push(...p.pos.slice(i*3,i*3+3))}return remap.get(i)});
 p.pos=vertices;console.log(name,p.index.length/3);
}
writeFileSync(file,JSON.stringify(parts));
