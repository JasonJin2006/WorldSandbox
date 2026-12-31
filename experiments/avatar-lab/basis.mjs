import {models,heights,warp,defaults,panels,classify} from './warp.mjs'
import {GLTFLoader} from '../../apps/web/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {Vector3,Box3} from '../../apps/web/node_modules/three/build/three.module.js'
import fs from 'node:fs'
const keys=Object.keys({...panels.身体,...panels.面部}).slice(1)
const params=[defaults(),...keys.map(k=>({...defaults(),[k]:1}))]
const out=[]
for(const [i,name] of models.entries()){
 const b=fs.readFileSync('../../apps/web/public/models/humans/'+name+'.glb')
 const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
 scene.updateMatrixWorld(true)
 const box=new Box3().setFromObject(scene), scale=heights[i]/(box.max.y-box.min.y)
 const pieces=[]
 scene.traverse(m=>{
  if(!m.isSkinnedMesh)return
  const g=m.geometry, part=classify(m)
  const head=m.name.includes('Head')
  if(head&&part!=='skin')return
  const a=g.attributes.position, v=new Vector3()
  const xyz=params.map(p=>Array.from({length:a.count},(_,j)=>{
    warp(v.fromBufferAttribute(a,j),p,part);v.y-=box.min.y
    return v.multiplyScalar(scale).toArray()
  }))
  pieces.push({head,xyz,idx:g.index?Array.from(g.index.array):Array.from({length:a.count},(_,i)=>i)})
 })
 out.push(pieces)
}
process.stdout.write(JSON.stringify({keys,out}))
