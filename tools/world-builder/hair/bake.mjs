// Bake masks in GLB bind coordinates. Runtime never raycasts or touches source files.
import * as T from '../../../apps/web/node_modules/three/build/three.module.js';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const models=new URL('../../../apps/web/public/models/humans/',import.meta.url);
const styles=JSON.parse(readFileSync(new URL('styles.json',import.meta.url)));
const fit={
 Female:[1.13,1.15,1.29,0,-.172,.100], Male:[1.36,1.28,1.49,0,-.451,.055],
 short_messy:[.125,.114,.142,0,.949,-.007],straight_bangs:[.133,.113,.139,0,.941,-.013],
 bob_inverted_bangs:[.137,.117,.146,0,.90,-.013],hair_bun_brown:[.143,.122,.147,0,.864,-.006],
 bob_blunt:[.138,.121,.15,0,.876,-.01],
};
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
function geometry(pos,index){
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(index);return g;
}
function readHead(variant){
 const bytes=readFileSync(new URL(variant+'.glb',models));const end=20+bytes.readUInt32LE(12);
 const doc=JSON.parse(bytes.subarray(20,end));
 const node=doc.nodes.find(n=>n.name?.endsWith('_Head')&&n.mesh!==undefined);
 const skin=doc.meshes[node.mesh].primitives.find(p=>doc.materials[p.material].name==='Skin');
 function read(i){
  const a=doc.accessors[i],v=doc.bufferViews[a.bufferView];
  const type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
  if(!type||v.byteStride||a.sparse)throw Error('Unsupported accessor '+variant);
  return new type(bytes.buffer,bytes.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1));
 }
 return geometry(read(skin.attributes.POSITION),Array.from(read(skin.indices)));
}
function bake(variant,skin,key,p){
 const female=variant.startsWith('woman_'),native=/^(man|woman)_/.test(key);
 const center=new T.Vector3(0,female?1.705:1.71,.057),ray=new T.Raycaster();
 const hair=geometry(p.pos,p.index),pos=hair.attributes.position;
 const [sx,sy,sz,x,y,z]=fit[key]||p.fit||[1,1,1,0,0,0];hair.scale(sx,sy,sz);hair.translate(x,y,z);
 if(native&&key.startsWith('woman_')!==female){hair.translate(0,-1.7,-.055);hair.scale(female?.98:1.04,female?.93:1.07,female?1:1.08);hair.translate(0,female?1.689:1.714,.055)}
 if(!native&&!female){hair.translate(0,-1.7,-.05);hair.scale(1.04,1.06,1.075);hair.translate(0,1.714,.049)}
 const head=new T.Mesh(skin,material),v=new T.Vector3();
 if(!native||key.startsWith('woman_')!==female)for(let i=0;i<pos.count;i++){
  v.fromBufferAttribute(pos,i);if(v.y<1.602)continue;
  const length=v.distanceTo(center);ray.set(center,v.clone().sub(center).normalize());
  const hit=ray.intersectObject(head,false).filter(h=>h.distance<.146).at(-1);
  if(!hit)continue;
  const offset=Math.min(v.z>.095&&v.y<1.727?.004:.002,hit.distance+.001-length);
  if(offset>0){v.sub(center).setLength(length+offset).add(center);pos.setXYZ(i,v.x,v.y,v.z)}
 }
 const probe=new T.Mesh(hair,material),samples=new Map();
 const src=skin.index.array,attr=skin.attributes.position;
 const vertices=Array.from({length:attr.count},(_,i)=>new T.Vector3().fromBufferAttribute(attr,i));
 function depth(v){
  if(v.y<=1.635||(v.y<=1.727&&v.z>=.085))return null;
  const key=v.toArray().join(',');if(samples.has(key))return samples.get(key);
  const dir=v.clone().sub(center),r=dir.length();ray.set(center,dir.normalize());
  const hit=ray.intersectObject(probe,false).filter(h=>h.distance>r-.018&&h.distance<r+.064).at(-1);
  const d=hit?hit.distance-r:null;samples.set(key,d);return d;
 }
 const keep=[];
 for(let i=0;i<src.length;i+=3){
  const ids=src.slice(i,i+3),tri=Array.from(ids,j=>vertices[j]);
  const covered=[...tri,...tri.map((a,j)=>a.clone().lerp(tri[(j+1)%3],.5)),tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3)].every(v=>{
   const d=depth(v);return d!==null&&d>.002;
  });
  if(!covered)keep.push(...ids);
 }
 const shifts=[];
 vertices.forEach((v,i)=>{const d=depth(v);if(d===null||d>.002)return;
  v.lerp(center,Math.min(.013,.003-d)/v.distanceTo(center));shifts.push(i,v.x,v.y,v.z);
 });
 const points=Array.from(pos.array),indices=Array.from(hair.index.array);
 if(['Male','Female','short_messy','hair_bun_brown'].includes(key)){
  const cap=new T.SphereGeometry(1,24,14),a=cap.attributes.position;
  for(const idx of cap.index.array)indices.push(idx+pos.count);
  for(let i=0;i<a.count;i++)points.push(a.getX(i)*(female?.096:.102),1.718+a.getY(i)*.093+a.getZ(i)*.043+(female?0:.012),.043+a.getZ(i)*(female?.112:.119));
 }
 // Aligned float arrays followed by compact indices. Keep original skin weights and UVs.
 const arrays=[new Uint32Array([attr.count,points.length,shifts.length,keep.length]),new Float32Array(points),new Float32Array(shifts),new Uint16Array(keep),new Uint16Array(indices)];
 if(points.length/3>=65536||!points.every(Number.isFinite)||Math.max(...indices)>=points.length/3||!keep.length)throw Error(key);
 writeFileSync(new URL(`hair/${variant}/${key}.bin`,models),Buffer.concat(arrays.map(a=>Buffer.from(a.buffer))));
}
for(const variant of ['man_casual','man_casual2','man_suit','woman_casual','woman_formal','woman_suit']){
 const skin=readHead(variant);mkdirSync(new URL(`hair/${variant}/`,models),{recursive:true});
 for(const [key,p] of Object.entries(styles))bake(variant,skin,key,p);
 console.log(variant,Object.keys(styles).length);
}
