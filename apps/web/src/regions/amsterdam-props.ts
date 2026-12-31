import * as T from 'three';
import { Shapes } from './ams-shapes';
import { WATER } from './amsterdam-ground';

type Line = (z:number) => number;
const iron = '#304044', stone = '#ddcdb4', cream = '#f5e3c2';
const leaves = ['#477653','#659144','#91ac4d','#6d9e55','#73934b'];

export function bike(s: Shapes, paint: string) {
  for (const z of [-.52,.52]) {
    s.wheel(z);
    for (let j=0; j<3; j++) {
      const y = .31*Math.cos(j*Math.PI/3), d = .31*Math.sin(j*Math.PI/3);
      s.bar('#899296',[0,.347-y,z-d],[0,.347+y,z+d],.005,true);
    }
  }
  const crank: [number,number,number] = [0,.32,-.04];
  const seat: [number,number,number] = [0,.87,-.19];
  const front: [number,number,number] = [0,.82,.37];
  s.bar(paint,[0,.347,-.52],crank,.026);
  s.bar(paint,[0,.347,-.52],seat,.021);
  s.bar(paint,crank,seat,.029);
  s.bar(paint,crank,front,.032);
  s.bar(paint,[0,.62,-.12],front,.023);
  s.bar(iron,[0,.347,.52],[0,1.04,.31],.028);
  s.box(iron,0,1.04,.3,.54,.035,.04);
  for (const x of [-.24,.24]) s.box('#845238',x,1.04,.245,.045,.045,.17);
  s.box('#683f2a',0,.9,-.19,.18,.07,.27);
  s.box(iron,0,.735,-.53,.17,.035,.38);
}

export function pedestrian(s: Shapes, coat: string, pants: string, hair: string, seated=false) {
  const hip = seated ? .95 : .86;
  const skin = '#d49a73';
  for (const sign of [-1,1]) {
    const x = .102 * sign, z = seated ? .24 : .06*sign;
    const knee: [number,number,number] = [x, seated ? .68 : .45,z];
    const foot: [number,number,number] = [x,seated ? .34+sign*.11 : .07, seated ? .11 : .13*sign];
    s.bar(pants,[x,hip,0],knee,.112);
    s.bar(pants,knee,foot,.092);
    s.box('#413637',foot[0],foot[1],foot[2]+.05,.145,.11,.24);
    const hand: [number,number,number] = [sign*.236, seated?1.045:hip-.035, seated?.24:-sign*.12];
    const elbow: [number,number,number] = [sign*.25,hip+.2,seated?.07:-sign*.06];
    s.bar(coat,[sign*.17,hip+.47,0],elbow,.101);
    s.bar(coat,elbow,hand,.087);
    s.crown(skin,...hand,.072,.09,.072);
  }
  s.crown(coat,0,hip+.235,0,.29,.47,.195);
  s.bar(coat,[0,hip-.035,0],[0,hip+.4,0],.245);
  s.box(cream,0,hip+.53,0,.29,.061,.25);
  s.crown(skin,0,hip+.715,.013,.19,.239,.195);
  s.crown(hair,0,hip+.804,-.027,.212,.181,.207);
  s.crown(hair,0,hip+.70,-.104,.186,.163,.129);
}

function boat(s: Shapes, stripe: string, long: boolean) {
  const width = long ? 1.52 : 1.09, length = long ? 5.7 : 4.25;
  const outline = [[-.78,-1],[.78,-1],[1,-.91],[1,.61],[.86,.8],[.48,.96],[0,1],[-.48,.96],[-.86,.8],[-1,.61]];
  for (let j=0;j<outline.length;j++) {
    const [x,z]=outline[j], [u,v]=outline[(j+1)%outline.length];
    const ax=x*width, az=z*length, bx=u*width, bz=v*length;
    s.quad(stripe,[ax*.85,-.28,az*.94],[bx*.85,-.28,bz*.94],[bx,.47,bz],[ax,.47,az]);
    s.quad(cream,[ax,.47,az],[bx,.47,bz],[bx,.59,bz],[ax,.59,az]);
    s.quad('#bd8962',[ax,.59,az],[bx,.59,bz],[0,.59,0],[ax,.59,az]);
  }
  const h = long ? 1.55 : .92, w=width*1.69, d=length*1.36;
  s.box('#f1e1c5',0,.59+h/2,-.4,w,h,d);
  for (const side of [-1,1]) {
    for (let i=0;i<4;i++) {
      const z = -.4+(i-1.5)*d/4;
      s.box('#435c69',side*(w/2+.018),.59+h*.58,z,.044,h*.59,d*.206);
      s.box('#373e44',side*width,.23,z,.2,.55,.19);
    }
    for (const dx of [-1,1]) s.box('#495f66',dx*w*.229,.59+h*.58,-.4+side*(d/2+.018),w*.404,h*.62,.04);
  }
  s.box(long ? '#53666a' : cream,0,.64+h,-.4,w+.22,.14,d+.25);
  if (long) {
    s.box('#b4ccd2',.28,h+.8,-.82,1.25,.22,1.56);
    s.bar(iron,[-.68,h+.67,-2.62],[-.68,h+1.49,-2.62],.119);
    s.box(iron,-.68,h+1.49,-2.62,.34,.08,.34);
    planter(s,0,.59,3.99);
  }
}

export function cruiser(stripe: string) {
  const s=new Shapes();
  boat(s,stripe,false);
  return s.mesh(false);
}

function planter(s: Shapes,x:number,y:number,z:number) {
  s.box('#895139',x,y+.26,z,1.1,.52,.62);
  s.box('#b67552',x,y+.49,z,1.18,.116,.69);
  for (let j=0;j<5;j++) {
    const dx=x-.42+.21*j, dz=z+.117*Math.cos(4*j);
    s.crown(leaves[j],dx,y+.64,dz,.28,.25+.08*(j%2),.29,j);
    s.crown(['#de5943','#f3b645','#f38068'][j%3],dx,y+.87,dz,.124,.135,.1);
  }
}

function lantern(s: Shapes) {
  s.bar(iron,[0,-.09,0],[0,3.55,0],.093);
  s.bar(iron,[0,-.06,0],[0,.64,0],.16);
  s.box(iron,0,.052,0,.39,.137,.39);
  for (const h of [.59,3.25,3.44]) s.box(iron,0,h,0,.236,.061,.236);
  s.box('#ffdf9b',0,3.792,0,.336,.532,.336);
  s.box(iron,0,3.51,0,.39,.075,.39);
  s.box(iron,0,4.07,0,.535,.06,.535);
  for (const x of [-1,1]) for (const z of [-1,1]) s.bar(iron,[.161*x,3.52,.161*z],[.218*x,4.06,.218*z],.022,true);
  s.crown(iron,0,4.11,0,.364,.233,.364);
  s.bar(iron,[0,4.1,0],[0,4.44,0],.039);
}

// Local x crosses the Singel, local z follows it. Bridge centre, yaw, width and
// pier centres follow BGT; the three segmental brick arches are artistic relief.
function bridge(s: Shapes) {
  const z = 4.91;
  s.at(-90.71,0,59.51,-.132);
  for (const x of [-4.28,4.28]) s.box('#805040',x,-1.36,0,1.55,2.41,z*2);
  for (const side of [-1,1]) {
    const face=side*z;
    for (const [x,r] of [[-7.51,2.46],[0,3.52],[7.51,2.46]]) {
      for (let i=0;i<12;i++) {
        const a=Math.PI*i/12, b=Math.PI*(i+1)/12;
        const ax=x+r*Math.cos(a), bx=x+r*Math.cos(b);
        const ay=-2.33+1.87*Math.sin(a), by=-2.33+1.87*Math.sin(b);
        s.quad('#a66450',[ax,ay,face],[bx,by,face],[bx,-.14,face],[ax,-.14,face]);
        if (side>0) s.quad('#61443b',[ax,ay,-z],[bx,by,-z],[bx,by,z],[ax,ay,z]);
        const f=face+side*.065;
        s.quad(i%3===0 ? '#c4aa8f' : '#dac6aa',[ax,ay,f],[bx,by,f],[bx+.235*Math.cos(b),by+.24*Math.sin(b),f],[ax+.235*Math.cos(a),ay+.24*Math.sin(a),f]);
      }
    }
    s.box(stone,0,-.046,face,21.05,.242,.39);
    s.box(iron,0,1.045,face,21.2,.083,.084);
    s.box(iron,0,.51,face,21.2,.053,.056);
    for (let j=-7;j<=7;j++) {
      s.box(iron,j*1.495,.561,face,.1,1.11,.1);
      s.box(iron,j*1.495,.17,face,.174,.19,.174);
      s.crown(iron,j*1.495,1.12,face,.095,.095,.095);
    }
  }
}

function grove(trees: [number,number][]) {
  // Keep the BGT points (and their tree pits). Narrow just the two crowns
  // bordering the entry camera so the canopy frames rather than hides the street.
  const tree=new Shapes();
  tree.bar('#745444',[0,-.11,0],[.09,3.28,-.08],.197);
  tree.bar('#654539',[.09,3.15,-.08],[-.09,5.85,.16],.143);
  for (let j=0;j<4;j++) {
    const a=j*1.65, x=Math.cos(a), z=Math.sin(a);
    tree.bar('#694c3d',[.08,2.56+.29*j,-.04],[x*1.43,4.44+.24*j,z*1.43],.099);
    tree.crown(leaves[j],x*1.22,5.24+.19*j,z*1.22,1.75,1.76,1.57,a);
  }
  tree.crown('#8fad4c',-.38,6.55,-.32,1.82,1.96,1.64,.47);
  tree.crown('#72a24d',.83,6.42,.55,1.26,1.48,1.50,1.6);
  tree.crown('#acc359',-.21,7.28,-.62,1.24,1.18,1.24,1.08);
  const mesh = new T.InstancedMesh(tree.geometry(),new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),trees.length);
  const temp = new T.Object3D();
  trees.forEach(([x,z],i)=>{
    const scale = .78 + (i*31%13)*.025;
    const radius = Math.hypot(x + 21, z - 29) < 18 ? .55 : scale;
    temp.position.set(x,0,z);
    temp.scale.set(radius,scale*(.95+.06*(i%3)),radius);
    temp.rotation.y=i*2.39;
    temp.updateMatrix();
    mesh.setMatrixAt(i,temp.matrix);
    mesh.setColorAt(i,new T.Color().setRGB(1-.035*(i%5),.89+.042*(i%5),.86+.079*(i%5)));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function streetscape(trees: [number,number][], east: Line, west: Line, street: Line) {
  const group=new T.Group();
  const s=new Shapes();
  bridge(s);
  const colours=['#314855','#973f31','#42655a','#d49c40'];
  for (const [bank,sign] of [[east,1],[west,-1]] as const) {
    for (const [start,end] of [[-118,51],[69,119]]) {
      const n=Math.ceil((end-start)/2.15);
      for (let i=0;i<=n;i++) {
        const z=start+(end-start)*i/n;
        s.at(bank(z)+sign*.48,0,z,-.124);
        s.box(iron,0,.48,0,.08,1.16,.08);
        s.box(iron,0,.08,0,.139,.15,.139);
        if (i%4===2) {
          s.bar('#752f2b',[sign*.7,-.06,0],[sign*.7,.81,0],.103);
          s.box(stone,sign*.7,.69,0,.171,.069,.171);
        }
      }
      s.at(bank((start+end)/2)+sign*.48,0,(start+end)/2,-.124);
      for (const h of [.49,1]) s.box(iron,0,h,0,.061,.062,(end-start)*1.008);
    }
    for (const z of [-90,-57,-19,2,34,50,69,93]) {
      s.at(bank(z)+sign*1.58,0,z,-.124);
      lantern(s);
    }
  }
  for (const z of [-62,-26,6,38,82]) {
    s.at(east(z)+2.45,0,z,-.124);
    for (const d of [-.63,.63]) s.box(iron,0,.196,d,.52,.52,.11);
    for (const x of [-.21,0,.21]) s.box('#a76d41',x,.46,0,.18,.073,1.96);
    for (const y of [.67,.86]) s.box('#95603b',.26,y,0,.086,.159,1.96);
    for (const d of [-.63,.63]) s.box(iron,.32,.65,d,.066,.56,.066);
  }
  for (const z of [-69,-38,-7,24,46,77,97]) {
    for (let i=0;i<3;i++) {
      const d=z+i*.79;
      s.at(east(d)+1.52,-.012,d,1.22+.22*i);bike(s,colours[i]);
    }
  }
  for (const z of [-46,-22,2,24,47,74]) {
    s.at(street(z)+3.18,-.01,z,-.145);lantern(s);
    s.at(street(z)-3.21,0,z-7,-.145);planter(s,0,0,0);
  }
  for (let i=0;i<4;i++) {
    const z=17.8+i*1.07;
    s.at(street(z)+3.07,-.032,z,1.01+.15*i);bike(s,colours[i]);
  }
  for (const [z,side] of [[-76,1],[-28,1],[17,1],[-52,-1],[2,-1],[94,-1]]) {
    s.at((side===1?east:west)(z)-side*2.44,WATER,z,-.124);
    boat(s,side===1?'#2e4e63':'#8a412c',true);
  }
  group.add(s.mesh(),grove(trees));
  return group;
}
