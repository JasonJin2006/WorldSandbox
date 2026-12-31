import * as T from 'three';
import { Shapes } from './ams-shapes';

type P = [number,number,number];
const rubber='#292d34', trim='#343c46', alloy='#bec5c5', glass='#365166';
const radius=.292;

// A clipped octagonal body section, from the rear left corner clockwise.
function belt(y:number,w:number,back:number,nose:number,cut:number):P[] {
  return [[-w+cut,y,back],[w-cut,y,back],[w,y,back+cut],[w,y,nose-cut],
    [w-cut,y,nose],[-w+cut,y,nose],[-w,y,nose-cut],[-w,y,back+cut]];
}
function join(s:Shapes, lower:P[], upper:P[], paint:string, windows=false) {
  for(let i=0;i<8;i++) {
    const j=(i+1)%8;
    s.quad(windows && i%2 ? trim : paint,lower[i],lower[j],upper[j],upper[i]);
  }
}

// One shared wheel geometry with recessed hubs. Local +X faces out.
function wheelGeometry(){
  const s=new Shapes();
  const arc=(x:number,r:number,t:number):P=>[x,r*Math.cos(t),r*Math.sin(t)];
  const rings=[[0,radius*.91],[.04,radius],[.17,radius],[.195,radius*.9],[.195,.19],[.18,.154],[.18,.04]];
  for(let i=0;i<16;i++) {
    const t=i*Math.PI/8,u=t+Math.PI/8;
    for(let j=1;j<rings.length;j++) {
      const [x,r]=rings[j-1],[y,q]=rings[j];
      const color=j<5?rubber:j===5?alloy:i%2?trim:'#9ca7ad';
      s.quad(color,arc(x,r,t),arc(x,r,u),arc(y,q,u),arc(y,q,t));
    }
    s.quad(alloy,arc(.18,.04,t),arc(.18,.04,u),[.18,0,0],[.18,0,0]);
  }
  return s.geometry();
}
const wheelGeo=wheelGeometry();
const wheelMat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});

export function createMicrocar(paint:string,contrast:boolean){
  const group=new T.Group(), s=new Shapes();
  const sill=belt(.24,.695,-1.36,1.36,.16), bumper=belt(.38,.736,-1.42,1.42,.15);
  const waist=belt(.78,.746,-1.397,1.35,.145), lip=belt(.87,.72,-1.34,1.16,.12);
  const glassBase=belt(.91,.715,-1.28,.91,.095), top=belt(1.44,.605,-.998,.52,.09);
  const roof=belt(1.505,.56,-.96,.47,.09);
  join(s,sill,bumper,trim); join(s,bumper,waist,paint); join(s,waist,lip,paint);
  join(s,lip,glassBase,paint); join(s,glassBase,top,glass,true);
  join(s,top,roof,contrast?trim:paint);
  for(let i=1;i<7;i+=2) s.quad(contrast?trim:paint,roof[0],roof[i],roof[i+1],roof[i+2]);
  s.box(trim,0,.245,0,1.28,.075,2.42);
  for(const side of [-1,1]){
    const x=side*.715;
    s.bar(trim,[x,.91,-.42],[side*.607,1.44,-.42],.04,true);
    s.bar(trim,[x,.912,-1.18],[x,.912,.81],.018,true);
    s.bar(paint,[x,.91,.815],[side*.605,1.44,.43],.03,true);
    s.bar(paint,[x,.91,-1.18],[side*.605,1.44,-.91],.038,true);
    s.box(trim,side*.75,.735,-.26,.022,.036,.18);
    s.box(trim,side*.757,.987,.688,.165,.042,.047);
    s.box(contrast?paint:trim,side*.825,1.02,.675,.119,.092,.157);
    s.box('#9ab6c3',side*.825,1.02,.594,.098,.072,.012);
    s.box('#2c3840',side*.448,.677,1.38,.30,.155,.044);
    s.box('#fff3cc',side*.448,.687,1.409,.246,.083,.018);
    s.box('#e89b43',side*.576,.68,1.404,.045,.077,.018);
    s.box('#912d31',side*.525,.697,-1.416,.158,.217,.046);
    s.box('#ff7255',side*.525,.751,-1.444,.131,.057,.013);
    s.box('#efe2cc',side*.525,.644,-1.444,.131,.035,.013);
  }
  s.box(trim,0,.446,1.411,.89,.116,.036);
  s.box(trim,0,.45,-1.423,1.12,.087,.028);
  for(const end of [-1,1]) {
    s.box('#eeb638',0,.54,end*1.435,.37,.092,.021);
    s.box('#365d8f',-.16,.54,end*1.447,.032,.08,.009);
    for(let j=-2;j<=2;j++)s.box(trim,j*.05,.542,end*1.448,.032,.035,.008);
  }
  s.box('#ad3933',0,1.423,-1.022,.32,.034,.034);
  s.bar(trim,[.13,1.01,-1.239],[-.32,1.047,-1.22],.012,true);
  group.add(s.mesh(false));
  const tires=new T.InstancedMesh(wheelGeo,wheelMat,4);
  tires.receiveShadow=true;
  group.add(tires);
  const matrix=new T.Matrix4();
  const mirror=new T.Vector3(-1,1,-1);
  let spin=0;
  function roll(metres:number){
    spin=(spin+metres/radius)%(2*Math.PI);
    let i=0;
    for(const side of [-1,1]) for(const z of [-.89,.89]){
      matrix.makeRotationX(spin);
      if(side<0) matrix.scale(mirror);
      matrix.setPosition(side*.607,radius,z);
      tires.setMatrixAt(i++,matrix);
    }
    tires.instanceMatrix.needsUpdate=true;
  }
  roll(0);
  return {group,roll};
}
