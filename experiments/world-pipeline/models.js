import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
const key=id=>'ams-v1:'+id
export function historyFor(id){
 return JSON.parse(localStorage.getItem(key(id))||'[]')
}
export function persist(id,history){localStorage.setItem(key(id),JSON.stringify(history))}
export async function exportModel(b,geometry){
 geometry.deleteAttribute('facade')
 const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true}))
 mesh.name=b.id
 mesh.userData={id:b.id,anchor:b.anchor,parts:b.parts,source:'© 3DBAG by tudelft3d and 3DGI, https://docs.3dbag.nl/en/copyright/ CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ | transformed and recolored'}
 const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true})
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([bytes],{type:'model/gltf-binary'}))
 link.download=b.id+'.glb';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 geometry.dispose();mesh.material.dispose()
}
// Only read raw POSITION/index arrays. Do not resolve imported URLs, textures or scripts.
export async function importModel(file,b){
 const fail=msg=>{throw Error(msg)}
 if(file.size>4*1024*1024)fail('GLB 上限 4 MB')
 const buf=await file.arrayBuffer(),d=new DataView(buf),u=i=>d.getUint32(i,true)
 if(u(0)!==0x46546c67||u(4)!==2||u(8)!==file.size||u(16)!==0x4e4f534a)fail('请使用 GLB 2.0')
 const json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,u(12))))
 const start=28+u(12)
 if(u(start-4)!==0x004e4942||json.buffers[0].uri||json.extensionsRequired?.length)fail('请使用内嵌、无压缩的静态 GLB')
 function read(i,n){
  const a=json.accessors[i],v=json.bufferViews[a.bufferView]
  const C=({5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array})[a.componentType]
  if(!C||a.sparse||v.buffer!==0||a.count>60000||a.type!==(n===3?'VEC3':'SCALAR')||(C===Float32Array)!==(n===3))fail('不支持的顶点数据')
  const stride=v.byteStride||C.BYTES_PER_ELEMENT*n
  const offset=start+(v.byteOffset||0)+(a.byteOffset||0)
  if(offset<start||stride<n*C.BYTES_PER_ELEMENT)fail('无效顶点布局')
  return j=>{if(j>=a.count)fail('索引越界');return new C(buf,offset+j*stride,n)}
 }
 const vertices=[],seen=new Set()
 function visit(i,parent){
  if(seen.has(i)||seen.size>256)fail('节点结构异常')
  seen.add(i)
  const node=json.nodes[i]
  if(node.extras?.id&&node.extras.id!==b.id)fail('模型 ID 与所选建筑不一致')
  const matrix=parent.clone().multiply(node.matrix?new T.Matrix4().fromArray(node.matrix):new T.Matrix4().compose(
   new T.Vector3(...(node.translation||[0,0,0])),new T.Quaternion(...(node.rotation||[0,0,0,1])),new T.Vector3(...(node.scale||[1,1,1]))))
  if(node.mesh!==undefined)for(const p of json.meshes[node.mesh].primitives){
   if((p.mode??4)!==4)fail('仅支持三角面')
   const get=read(p.attributes.POSITION,3),index=p.indices===undefined?null:read(p.indices,1)
   const count=json.accessors[p.indices??p.attributes.POSITION].count
   if(count%3||count+vertices.length/3>60000)fail('三角面上限 20,000')
   for(let j=0;j<count;j++){
    const pt=new T.Vector3().fromArray(get(index?index(j)[0]:j)).applyMatrix4(matrix)
    vertices.push(pt.x+b.anchor[0],pt.y,pt.z+b.anchor[2])
   }
  }
  for(const child of node.children||[])visit(child,matrix)
 }
 for(const i of json.scenes[json.scene??0].nodes)visit(i,new T.Matrix4())
 if(!vertices.length||!vertices.every(Number.isFinite))fail('无有效几何')
 const original=new T.Box3().setFromArray(b.original['2.2'])
 const box=new T.Box3().setFromArray(vertices)
 const limit=original.clone().expandByScalar(1.5)
 limit.max.y=original.max.y*1.4
 if(!limit.containsBox(box)||box.min.y>1||box.max.y<1)fail('超出建筑包围盒、高度或贴地范围，请检查原点与比例')
 return vertices
}
