import * as T from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'

import {warp,classify,defaults,heights} from './warp.mjs'
// Frontmost triangle hit along +Z in the deformed bind pose.
function surface(face,x,y){
 const a=face.attributes.position, index=face.index
 let z=-Infinity
 for(let n=0;n<(index?.count??a.count);n+=3){
   const i=index?index.getX(n):n,j=index?index.getX(n+1):n+1,k=index?index.getX(n+2):n+2
   const ax=a.getX(i),ay=a.getY(i),bx=a.getX(j)-ax,by=a.getY(j)-ay,cx=a.getX(k)-ax,cy=a.getY(k)-ay
   const det=bx*cy-cx*by
   if(Math.abs(det)<1e-10)continue
   const u=((x-ax)*cy-(y-ay)*cx)/det,v=((y-ay)*bx-(x-ax)*by)/det
   if(u>=0&&v>=0&&u+v<=1)z=Math.max(z,a.getZ(i)*(1-u-v)+u*a.getZ(j)+v*a.getZ(k))
 }
 return z
}

export function actor(src,id,clips,hairBank){
 const root=clone(src), group=new T.Group()
 root.updateMatrixWorld(true)
 const bones=[], meshes=[],skels=new Set(),palette={}
 root.traverse(o=>{
   if(o.isBone)bones.push({o,pos:o.getWorldPosition(new T.Vector3()),rot:o.quaternion.clone()})
   if(!o.isSkinnedMesh)return
   o.geometry=o.geometry.clone();o.material=o.material.clone()
   o.material.flatShading=true;o.material.roughness=.86
   const part=classify(o)
   palette[part]??='#'+o.material.color.getHexString()
   meshes.push({o,part,base:o.geometry.attributes.position.array.slice(),color:o.material.color.clone()})
   skels.add(o.skeleton)
 })
 for(const sk of skels)sk.boneInverses=sk.boneInverses.map(m=>m.clone())
 const head=root.getObjectByName('mixamorigHead')
 const frames=new T.Group(), dark=new T.MeshBasicMaterial({color:0x26232a})
 for(const sign of [-1,1]){
   const ring=new T.Mesh(new T.TorusGeometry(.031,.0026,6,24),dark)
   ring.position.x=sign*.037; ring.scale.y=.83; frames.add(ring)
 }
 frames.add(new T.Mesh(new T.BoxGeometry(.016,.003,.003),dark))
 root.add(frames)
 const mixer=new T.AnimationMixer(root)
 const actions=clips.map(clip=>mixer.clipAction(clip))
 let current
 const baseH=heights[id]
 const soles=meshes.filter(m=>m.part==='shoes')
 const box=new T.Box3().setFromObject(root)
 const scale=baseH/(box.max.y-box.min.y)
 const point=new T.Vector3()
 const face=meshes.find(m=>m.part==='skin'&&m.o.name.includes('Head')).o.geometry
 const natural=meshes.find(m=>m.part==='hair')
 const formalBrow=new Set()
 if(id===3){
   const g=meshes.find(m=>m.part==='eye').o.geometry
   const a=g.attributes.position
   for(let i=0;i<a.count;i++)if(a.getY(i)>1.706)formalBrow.add(i)
   for(let n=0;n<a.count;n++)for(let j=0;j<g.index.count;j+=3){
     const ids=[g.index.getX(j),g.index.getX(j+1),g.index.getX(j+2)]
     if(ids.some(k=>formalBrow.has(k)))ids.forEach(k=>formalBrow.add(k))
   }
 }
 let replacement,style
 function changeHair(p){
   natural.o.visible=!p.style
   if(style!==p.style){
     if(replacement){
       replacement.removeFromParent()
       replacement.geometry.dispose()
       replacement=null
     }
     style=p.style
     if(style){
       replacement=new T.Mesh(hairBank[style-1].clone(),natural.o.material)
       replacement.frustumCulled=false
     }
   }
   if(!replacement)return
   root.add(replacement)
   replacement.position.set(0,0,0);replacement.quaternion.identity();replacement.scale.setScalar(1)
   const src=hairBank[style-1].attributes.position, dst=replacement.geometry.attributes.position
   for(let i=0;i<src.count;i++){
     point.fromBufferAttribute(src,i)
     if((style-1)%2!==id%2){
       const factor=id%2 ? -.027 : .027
       point.y+=factor*T.MathUtils.smoothstep(point.y,1.705,1.8)
       point.x*=id%2?1.03:1.09
       point.z=.05+(point.z-.05)*(id%2?1.105:1.07)
       point.y+=.006
     }
     warp(point,p,'hair').toArray(dst.array,i*3)
   }
   dst.needsUpdate=true;replacement.geometry.computeVertexNormals()
   head.attach(replacement)
 }
 function apply(p){
   group.remove(root)
   root.position.y=0
   const time=current?.time||0
   mixer.stopAllAction()
   for(const {o,pos,rot} of bones){
     o.quaternion.copy(rot)
     o.position.copy(o.parent.worldToLocal(warp(point.copy(pos),p)))
     o.updateWorldMatrix(false,false)
   }
   root.updateMatrixWorld(true)
   for(const sk of skels)sk.calculateInverses()
   for(const {o,part,base,color} of meshes){
     const g=o.geometry, a=g.attributes.position
     for(let i=0;i<a.count;i++){
       point.fromArray(base,i*3)
       // Formal model packs the 80 eyebrow vertices and 48 eye vertices together.
       const kind=id===3&&part==='eye'&&formalBrow.has(i)?'brow':part
       warp(point,p,kind).toArray(a.array,i*3)
     }
     a.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere()
     o.boundingSphere=null;o.boundingBox=null
     o.material.color.copy(color)
     if(typeof p[part]==='string')o.material.color.set(p[part])
     if(part==='brow'&&p.hair)o.material.color.set(p.hair).multiplyScalar(.7)
   }
   // Keep eyebrow geometry in front of the actual skin, including between vertices.
   for(const {part,o} of meshes){
     if(part!=='brow'&&part!=='eye')continue
     const a=o.geometry.attributes.position
     for(let i=0;i<a.count;i++){
       const x=a.getX(i),y=a.getY(i),z=surface(face,x,y)
       const gap=(part==='brow'||formalBrow.has(i)) ? .004 : .002
       a.setZ(i,Math.max(z+gap,a.getZ(i)))
     }
     o.geometry.computeVertexNormals()
   }
   changeHair(p)
   root.add(frames)
   frames.visible=p.glasses>0
   frames.position.copy(warp(point.set(0,1.693,.181),p))
   for(const [i,sign] of [-1,1].entries())frames.children[i].position.x=sign*(.037+.008*p.spacing)
   frames.children[2].scale.x=1+p.spacing
   frames.quaternion.identity()
   frames.scale.setScalar(1+.125*p.head+.14*p.width+.22*p.glasses)
   head.attach(frames)
   group.scale.setScalar(scale*(1+.105*p.height))
   group.position.y=-box.min.y*group.scale.y
   group.add(root)
   if(current){current.play();current.time=time;mixer.update(0)}
 }
 apply(defaults())
 return {group,head,palette,apply,play(i){mixer.stopAllAction();current=actions[i];current.play();mixer.update(0)},
 update(dt,ground=true){
   mixer.update(dt)
   if(!ground)return
   // Project the animated shoe vertices onto the studio floor, without changing the bind pose.
   root.position.y=0
   group.updateWorldMatrix(true,false)
   root.updateMatrixWorld(true)
   let low=Infinity
   for(const {o} of soles){
     for(let i=0;i<o.geometry.attributes.position.count;i+=3){
       o.getVertexPosition(i,point).applyMatrix4(o.matrixWorld)
       low=Math.min(low,point.y)
     }
   }
   const lift=current.getClip().name==='jump' ? .42*Math.max(0,Math.sin(Math.PI*2*(current.time/current.getClip().duration-.22)))**2 : 0
   root.position.y=(lift-low)/group.scale.y
 },dispose(){replacement?.geometry.dispose();for(const {o} of meshes){o.geometry.dispose();o.material.dispose()}frames.children.forEach(o=>o.geometry.dispose());dark.dispose()}}
}

