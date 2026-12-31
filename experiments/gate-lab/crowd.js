import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// One shared silhouette, a single draw for all walkers. Feet swing in the vertex shader.
export function walkers(scene,count,hero=false){
 const parts=[]
 function part(g,col,x,y,z,w,h,d,tilt=0){
  if(g.index)g=g.toNonIndexed()
  g.scale(w,h,d).rotateZ(tilt).translate(x,y,z)
  const c=new T.Color(col),colors=[]
  for(let i=0;i<g.attributes.position.count;i++)colors.push(c.r,c.g,c.b)
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  parts.push(g)
 }
 const round=(...args)=>part(new T.IcosahedronGeometry(1,hero?1:0),...args)
 const taper=(...args)=>part(new T.CylinderGeometry(.8,1,1,7),...args)
 const jacket=hero?'#294868':'#e3eeff'
 for(const s of [-1,1]){
  taper('#465a72',s*.106,.49,0,.102,.79,.108,-s*.045)
  round('#faf6e5',s*.124,.08,-.052,.107,.085,.185)
  taper(jacket,s*.233,1.14,0,.089,.54,.112,s*.14)
  round('#dba57a',s*.277,.824,0,.063,.099,.071)
 }
 taper(jacket,0,1.16,0,.258,.59,.18)
 round(jacket,0,1.396,0,.266,.12,.17)
 round('#efba8b',0,1.625,0,.145,.186,.152)
 round('#302732',0,1.712,.033,.167,.153,.168)
 round('#302732',0,1.645,.101,.154,.142,.112)
 round('#c88440',0,1.208,.18,.208,.277,.111)
 round('#e4a659',0,1.11,.256,.158,.123,.057)
 const material=new T.MeshLambertMaterial({vertexColors:true})
 const time={value:0}
 if(!hero)material.onBeforeCompile=shader=>{
  shader.uniforms.clock=time
  shader.vertexShader='uniform float clock;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
  transformed.z+=sign(position.x)*max(0.,.9-position.y)*.31*sin(clock*6.+instanceMatrix[3].x*8.);`)
 }
 const mesh=new T.InstancedMesh(mergeGeometries(parts),material,count)
 mesh.receiveShadow=true
 mesh.castShadow=hero
 mesh.frustumCulled=false
 scene.add(mesh)
 const o=new T.Object3D()
 const colors=['#af6453','#5376a1','#e1b971','#5da18d','#ebe9dd']
 for(let i=0;i<count;i++)mesh.setColorAt(i,new T.Color(hero?'white':colors[i%5]))
 function update(t){
  time.value=t
  for(let i=0;i<count;i++){
   const lane=i%8,dir=lane%2?1:-1
   const z=((Math.floor(i/8)*5.6+lane*4.35+t*1.45)%46-23)*dir-11
   o.position.set(hero?-.78:(lane-3.5)*.49,0,hero?10.6:z)
   o.rotation.y=hero?-.12:dir>0?Math.PI:0
   o.updateMatrix()
   mesh.setMatrixAt(i,o.matrix)
  }
  mesh.instanceMatrix.needsUpdate=true
 }
 update(0)
 return update
}

