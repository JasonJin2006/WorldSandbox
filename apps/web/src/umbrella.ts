import * as T from 'three';
import type { RealisticHuman } from './human-rig';

let prototype:T.Group|undefined;
const handPos=new T.Vector3(),up=new T.Vector3(0,1,0),top=new T.Vector3();
function makeUmbrella(){
  const group=new T.Group();
  const pole=new T.Mesh(new T.CylinderGeometry(.012,.012,1.43,7),new T.MeshLambertMaterial({color:0xb7bdc5}));
  const grip=new T.Mesh(new T.CylinderGeometry(.027,.027,.21,7),new T.MeshLambertMaterial({color:0x6d4532}));
  pole.position.y=-.65;grip.position.y=-1.31;
  const fabric=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,flatShading:true});
  const geo=new T.BufferGeometry(),points:number[]=[],colors:number[]=[];
  const point=(i:number,r:number,h:number)=>new T.Vector3(Math.sin(i*Math.PI/5)*r,h,Math.cos(i*Math.PI/5)*r);
  for(let i=0;i<10;i++){
    const color=new T.Color(i%2?0x39506a:0x526d89);
    const a=point(i,.48,-.105),b=point(i+1,.48,-.105),c=point(i,.87,-.33),d=point(i+1,.87,-.33);
    for(const p of [new T.Vector3(),a,b,a,c,d,a,d,b]){points.push(p.x,p.y,p.z);colors.push(color.r,color.g,color.b);}
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
  group.add(pole,grip,new T.Mesh(geo,fabric));return group;
}
export function showUmbrella(h:RealisticHuman|null|undefined,open:boolean,first=false){
  if(!h)return;
  h.holdingUmbrella=open;
  let group=h.group.userData.umbrella as T.Group|undefined;
  if(!open){if(group)group.visible=false;return;}
  if(!group){
    group=(prototype??=makeUmbrella()).clone();group.traverse(o=>{o.raycast=()=>{};});
    h.group.add(group);h.group.userData.umbrella=group;
  }
  group.visible=true;
  const hand=h.handForTea();
  if(hand&&!first)h.group.worldToLocal(hand.getWorldPosition(handPos));
  else handPos.set(-.35,.96,.18);
  top.set(handPos.x*.5,2.24,handPos.z*.55);
  group.position.copy(top);
  const axis=top.sub(handPos);
  group.scale.y=axis.length()/1.31;
  group.quaternion.setFromUnitVectors(up,axis.normalize());
}
