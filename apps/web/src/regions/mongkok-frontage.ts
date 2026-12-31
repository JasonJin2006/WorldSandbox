import * as T from 'three';

// Fictional storefronts. A single atlas and one draw for the existing shop and sign panels.
const shops = [
  ['晴記','茶餐廳','#994638'],['海棠','花店','#356354'],['青禾','藥房','#275d70'],['好景','冰室','#a23f38'],
  ['日和','書房','#454956'],['金穗','餅家','#96552e'],['南星','電器','#31587c'],['春暉','麵家','#784338'],
];
function atlas(){
  const c=document.createElement('canvas'); c.width=1024; c.height=1024;
  const g=c.getContext('2d')!;
  g.textAlign='center'; g.textBaseline='middle';
  shops.forEach(([name,trade,color],i)=>{
    const x=(i%4)*256, y=Math.floor(i/4)*256;
    g.save(); g.translate(x,y);
    g.fillStyle=color;g.fillRect(0,0,256,256);
    g.strokeStyle='#ffeac2';g.lineWidth=4;g.strokeRect(7,7,242,242);
    g.fillStyle='#fff1c8';g.font='bold 87px Microsoft JhengHei, Microsoft YaHei, sans-serif';
    g.fillText(name,128,81,209);
    g.fillRect(35,135,186,4);g.font='bold 51px Microsoft JhengHei, Microsoft YaHei, sans-serif';
    g.fillText(trade,128,190,202);
    g.translate(0,512);
    g.fillStyle='#322f30';g.fillRect(0,0,256,256);
    g.fillStyle=color;g.fillRect(5,5,246,246);
    const glass=g.createLinearGradient(0,25,0,220);
    glass.addColorStop(0,'#304354');glass.addColorStop(.53,'#617684');glass.addColorStop(.54,'#465360');glass.addColorStop(1,'#293642');
    for(const a of [12,132]){
      g.fillStyle=glass;g.fillRect(a,42,112,168);
      g.fillStyle='rgba(255,242,197,.18)';g.fillRect(a+5,49,7,153);
      g.fillStyle='#d5b981';g.fillRect(a+4,102,104,3);
      g.fillStyle='#231f1c';g.fillRect(a===12?108:140,119,7,41);
      g.fillStyle='#f5d899';g.fillRect(a===12?107:139,118,4,40);
      g.fillStyle='#301e1d66';g.fillRect(a,216,112,25);
    }
    g.fillStyle='#fff0ca';g.font='bold 25px Microsoft JhengHei, Microsoft YaHei, sans-serif';
    g.fillText(name+'  '+trade,128,24,210);
    g.restore();
  });
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

export function frontageMaterial(){
  return new T.MeshLambertMaterial({map:atlas(),side:T.DoubleSide,emissiveIntensity:0});
}

export function buildFrontages(pos:Float32Array,sem:Uint8Array,material:T.Material){
  const vertices:number[]=[],uv:number[]=[];
  let signs=0,doors=0;
  for(let i=0;i<sem.length;i+=3){
    const door=sem[i]===5;
    // In the pinned Blender package, the two inset signs follow five box faces.
    const sign=sem[i]===3 && i>=15 && sem[i-15]===6 && sem[i-3]===6;
    if(!door && !sign) continue;
    const a=new T.Vector3().fromArray(pos,i*3), b=new T.Vector3().fromArray(pos,i*3+3), c=new T.Vector3().fromArray(pos,i*3+6);
    if(Math.abs(a.y-c.y)>.005 || b.y-a.y<.35)continue;
    const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if(Math.abs(normal.y)>.02)continue;
    const seed=Math.abs(Math.round((a.x+c.x)*7+(a.z+c.z)*13));
    const k=seed%shops.length;
    const x=(k%4)/4, y=1-(Math.floor(k/4)+(door?2:0))/4;
    const left=normal.clone().multiplyScalar(.009).add(c),right=normal.clone().multiplyScalar(.009).add(a);
    const up=new T.Vector3(0,b.y-a.y,0);
    const corners=[left,right,right.clone().add(up),left.clone().add(up)];
    for(const j of [0,1,2,0,2,3]){
      const p=corners[j]; vertices.push(p.x,p.y,p.z);
      uv.push(x+(j===1||j===2?.246:.004),y-(j<2?.246:.004));
    }
    if(door) doors++;else signs++;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  const mesh=new T.Mesh(g,material);
  mesh.receiveShadow=true;
  return {mesh,doors,signs,bytes:vertices.length*8+uv.length*4};
}
