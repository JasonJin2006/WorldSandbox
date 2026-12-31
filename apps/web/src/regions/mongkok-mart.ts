import * as T from 'three';
import { MART, martLocal, groceries } from '@worldsandbox/world-schema';
import { createRealisticHuman, type RealisticHuman } from '../human-rig';
export { martLocal };
import { Shapes } from './ams-shapes';

// A fictional ground-floor tenant. Local +Z points out of the surveyed entrance.
export const martId='3dsd_B348682071201062D0';
const {x:X,z:Z,yaw}=MART,Y=.968;
export function inMart(x:number,z:number){
  if(Math.abs(x-X)>4||Math.abs(z-Z)>8)return false;
  const {u,v}=martLocal(x,z);
  return Math.abs(u)<3.02&&v<=.1&&v>=-7.15;
}
export function martHeight(x:number,z:number){
  const {u,v}=martLocal(x,z);
  if(inMart(x,z))return Y;
  if(Math.abs(u)<.96&&v>0&&v<1.78)return Y-.823*T.MathUtils.clamp((v-.24)/1.54,0,1);
}
// Shared by the geometry and the movement test. Width and depth are full extents.
const furniture=[[-2.54,-4.07,.75,4.5],[2.54,-4.94,.75,3.55],
  [-1.18,-6.68,2.63,.69],[.04,-4.12,.86,2.65],[2.08,-1.72,1.61,.74]];
export function martBlocked(x:number,z:number):boolean|undefined{
  if(Math.abs(x-X)>4||Math.abs(z-Z)>8)return;
  const {u,v}=martLocal(x,z);
  if(Math.abs(u)<.845&&v>=-.55&&v<1.56)return false;
  if(Math.abs(u)>3.12||v< -7.25||v>.36)return;
  if(Math.abs(u)>2.64||v< -6.78||v>-.46)return true;
  return furniture.some(([a,b,w,d])=>Math.abs(u-a)<w/2+.295&&Math.abs(v-b)<d/2+.295);
}

// Subtract the shopfront prism from this building's runtime triangles only. Keep
// every outside piece and adjust the picked face ranges for both levels of detail.
export function cutMart(pos:Float32Array,col:Uint8Array,sem:Uint8Array,first:number,end:number){
  const xyz:number[]=[],rgb:number[]=[],codes:number[]=[];
  const planes=[(p:T.Vector3)=>martLocal(p.x,p.z).u+2.86,(p:T.Vector3)=>2.86-martLocal(p.x,p.z).u,
    (p:T.Vector3)=>p.y-.915,(p:T.Vector3)=>3.77-p.y,(p:T.Vector3)=>martLocal(p.x,p.z).v+.42,
    (p:T.Vector3)=>.44-martLocal(p.x,p.z).v];
  for(let face=first;face<end;face++){
    const j=face*9;
    let poly=[0,3,6].map(i=>new T.Vector3().fromArray(pos,j+i));
    const emit=(points:T.Vector3[])=>{
      for(let k=2;k<points.length;k++)for(const p of [points[0],points[k-1],points[k]]){
        xyz.push(p.x,p.y,p.z);rgb.push(col[j],col[j+1],col[j+2]);codes.push(sem[face*3]);
      }
    };
    if(planes.some(test=>poly.every(p=>test(p)<0))){
      for(let i=j;i<j+9;i++){xyz.push(pos[i]);rgb.push(col[i]);}
      codes.push(sem[face*3],sem[face*3+1],sem[face*3+2]);continue;
    }
    for(const test of planes){
      const inside:T.Vector3[]=[],outside:T.Vector3[]=[];
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length],da=test(a),db=test(b);
        (da>=0?inside:outside).push(a);
        if((da>=0)!==(db>=0)){
          const hit=a.clone().lerp(b,da/(da-db));inside.push(hit);outside.push(hit);
        }
      }
      emit(outside);poly=inside;if(poly.length<3)break;
    }
  }
  function splice<A extends Float32Array|Uint8Array>(src:A,values:number[],stride:number){
    const result=new (src.constructor as new(n:number)=>A)(src.length+(first-end)*stride+values.length);
    result.set(src.subarray(0,first*stride));result.set(values,first*stride);
    result.set(src.subarray(end*stride),first*stride+values.length);return result;
  }
  return {pos:splice(pos,xyz,9),col:splice(col,rgb,9),sem:splice(sem,codes,3),delta:xyz.length/9-(end-first)};
}

function label(text:string,bg:string,w:number,h:number){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=160;
  const ctx=canvas.getContext('2d')!;ctx.fillStyle=bg;ctx.fillRect(0,0,1024,160);
  ctx.fillStyle='#ffb149';ctx.fillRect(0,146,1024,14);
  ctx.fillStyle='#fffae3';ctx.font='bold 94px Microsoft JhengHei, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,78,938);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  return new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,toneMapped:false}));
}
export class CornerMart {
  readonly group=new T.Group();
  private panels:T.Group[]=[];
  private interior=new T.Group();
  private built=false;
  private open=0;
  private clerk?:RealisticHuman;
  private customers:{human:RealisticHuman;route:number[][];next:number;pause:number}[]=[];
  private staff(){
    const place=(h:RealisticHuman,x:number,z:number)=>{
      h.group.position.set(x,0,z);h.group.traverse(o=>{o.raycast=()=>{};});
      this.interior.add(h.group);
    };
    void createRealisticHuman('woman_formal','#17756d',0).then(h=>{
      this.clerk=h;place(h,2.04,-2.61);h.group.rotation.y=-.38;
    });
    // Browse along opposite sides, pausing to look at the shelf or the till.
    const routes=[
      [[-1.55,-2.45,-1.57,4],[-1.38,-4.22,1.57,3],[-1.37,-5.72,3.14,5],[-1.66,-3.8,-1.57,2],[-1.36,-1.5,0,1]],
      [[1.62,-4.88,1.57,6],[1.18,-3.51,-1.57,3],[.88,-2.68,.8,1],[.75,-1.29,1.99,2],[.87,-2.74,3.14,0],[1.35,-5.76,1.57,4]],
    ];
    routes.forEach((route,i)=>{
      void createRealisticHuman(i?'man_casual2':'woman_casual',i?'#aa6747':'#5777a1',i+1).then(h=>{
        place(h,route[0][0],route[0][1]);h.group.rotation.y=route[0][2];
        this.customers.push({human:h,route,next:1,pause:route[0][3]});
      });
    });
  }
  private animatePeople(dt:number,p?:{u:number;v:number}){
    if(this.clerk){
      const clerk=this.clerk.group;
      const yaw=p&&p.v>-2&&p.v<.5?Math.atan2(p.u-2.04,p.v+2.61):-.38;
      clerk.rotation.y+=(yaw-clerk.rotation.y)*(1-Math.exp(-5*dt));
      this.clerk.update(dt,'idle',0);
    }
    for(const guest of this.customers){
      const h=guest.human,g=h.group,q=g.position;
      const [x,z,facing,pause]=guest.route[guest.next];
      const dx=x-q.x,dz=z-q.z,d=Math.hypot(dx,dz);
      const blocked=p&&Math.hypot(q.x-p.u,q.z-p.v)<.88&&dx*(p.u-q.x)+dz*(p.v-q.z)>0;
      let moving=false;
      if(guest.pause>0)guest.pause-=dt;
      else if(d<.04){guest.pause=pause;guest.next=(guest.next+1)%guest.route.length;}
      else if(!blocked){
        const f=Math.min(.82*dt/d,1);q.x+=dx*f;q.z+=dz*f;moving=true;
      }
      const angle=(moving?Math.atan2(dx,dz):guest.pause>0?guest.route[(guest.next+guest.route.length-1)%guest.route.length][2]:facing)-g.rotation.y;
      g.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-6*dt));
      h.update(dt,moving?'walk':'idle',moving ? .82 : 0);
    }
  }
  constructor(){
    const root=this.group;root.name='mk-corner-mart';root.position.set(X,Y,Z);root.rotation.y=yaw;
    const frame=new Shapes(),jade='#075953',cream='#e6e8d7';
    frame.box('#e3d8bf',0,-.064,-3.49,6.08,.12,7.26);
    frame.box(cream,0,2.958,-3.52,6.1,.108,7.24);
    frame.box(cream,0,1.46,-7.13,6.06,2.94,.14);
    frame.box(jade,0,2.74,.04,5.91,.71,.28);
    for(const side of [-1,1]){
      frame.box(cream,side*2.995,1.46,-3.52,.12,2.94,7.17);
      for(const u of [1.18,2.84])frame.box(jade,side*u,1.22,0,.12,2.46,.29);
      frame.box(jade,side*2,.22,0,1.62,.44,.22);
      frame.box('#dd8532',side*2,1.05,.07,1.62,.055,.04);
      const pane=new T.Mesh(new T.PlaneGeometry(1.59,2.04),new T.MeshBasicMaterial({color:0x92d9d7,transparent:true,opacity:.16,side:T.DoubleSide,depthWrite:false}));
      pane.position.set(side*2,1.42,0);root.add(pane);
      const door=new T.Group(),rails=new Shapes();
      for(const x of [-.555,.555])rails.box('#597475',x,1.19,0,.048,2.38,.045);
      for(const y of [.07,2.34])rails.box('#597475',0,y,0,1.14,.12,.05);
      rails.box('#f4a647',0,1.05,0,1.14,.086,.05);
      const glass=pane.clone();glass.position.set(0,1.2,0);glass.scale.set(.7,1.15,1);
      door.add(glass,rails.mesh(false));door.position.z=.13;door.userData.side=side;
      door.traverse(o=>{o.raycast=()=>{};});root.add(door);this.panels.push(door);
    }
    for(let i=0;i<5;i++)frame.box('#b6aea0',0,-.09-i*.1646,.26+i*.26,1.92,.174,.27);
    const sign=label('朝夕便利店   •   24 H','#08635b',5.78,.64);sign.position.set(0,2.76,.19);
    root.add(frame.mesh(false),sign,this.interior);
    for(const panel of this.panels)panel.position.x=panel.userData.side*.57;
  }
  private stock(){
    const s=new Shapes(),teal='#116b64',white='#faf4de';
    for(let i=-5;i<=5;i++)s.box('#b3aa97',i*.55,0,-3.53,.012,.006,7);
    for(let i=1;i<=12;i++)s.box('#b3aa97',0,0,-i*.55,5.88,.006,.012);
    const colors=['#db5d33','#d9a640','#449684','#76a0b3','#c75449','#d4cb84'];
    furniture.forEach(([x,z,w,d],index)=>{
      s.at(x,0,z);
      if(index===4){
        s.box(teal,0,.48,0,w,.96,d);s.box(white,0,.99,0,w+.06,.085,d+.06);
        s.box('#34444a',0,1.115,0,.4,.14,.31);s.box('#233036',0,1.29,0,.39,.29,.075);
        s.box('#6dbdb5',0,1.3,.043,.34,.24,.02);return;
      }
      const len=Math.max(w,d),depth=Math.min(w,d),rows=index===3?3:5;
      s.at(x,0,z,index===2?0:index===1?-Math.PI/2:Math.PI/2);
      s.box(teal,0,.14,0,len,.28,depth);s.box('#596c6c',0,rows*.175,0,len,rows*.35,.065);
      for(let j=0;j<=rows;j++)s.box(white,0,.26+j*.35,0,len,.047,depth);
      const n=Math.floor(len/.21);
      for(const face of index===3?[-1,1]:[1])for(let j=0;j<rows;j++)for(let i=0;i<n;i++){
        const a=(i-(n-1)/2)*.21,y=.29+j*.35,b=face*(depth/2-.115),color=colors[(Math.floor(i/3)+j+index)%6];
        if(index===2){s.cyl(color,a,y+.117,b,.067,.08,.232,6);s.cyl('#f5deb0',a,y+.25,b,.041,.041,.04,6);}
        else if(index===0){
          s.crown('#de9744',a,y+.077,b,.119,.093,.131);
          for(const dx of [-.04,.02])s.bar('#ffe3a1',[a+dx,y+.155,b+.028],[a+dx+.03,y+.111,b+.096],.011);
          continue;
        }else if(index===1){
          s.cyl(color,a,y+.103,b,.085,.085,.203,8);
          s.cyl('#ead5a4',a,y+.214,b,.089,.089,.021,8);
        }else{
          s.crown(color,a,y+.146,b,.122,.173,.094);
          s.box(color,a,y+.281,b,.173,.022,.04);
        }
        s.box(white,a,y+.128,b+face*(index===2 ? .08 : .085),.091,.052,.01);
      }
    });
    s.at();s.box(teal,0,2.38,-7,5.93,.45,.08);
    const drinks=label('冷 飲   /   DRINKS','#0d675e',2.75,.395);drinks.position.set(-1.14,2.38,-6.94);
    const checkout=label('收 銀   CASHIER','#bf5324',1.57,.28);checkout.position.set(2.07,2.11,-1.69);
    const mesh=s.mesh(false);mesh.material=new T.MeshLambertMaterial({vertexColors:true,emissive:0x25221e});
    const strip=new T.MeshBasicMaterial({color:0xfff7da});
    for(const x of [-1.25,1.25])for(const z of [-1.6,-4.95]){
      const lamp=new T.Mesh(new T.BoxGeometry(.24,.055,2.12),strip);lamp.position.set(x,2.86,z);this.interior.add(lamp);
    }
    const light=new T.PointLight(0xfff4da,14,7,1.4);light.position.set(0,2.56,-3.4);
    const labels=[[-2.14,1.94,-4.1,Math.PI/2],[2.14,1.94,-5,-Math.PI/2],[-1.13,1.94,-6.31,0],[.04,1.3,-2.78,0]];
    labels.forEach(([x,y,z,angle],i)=>{
      const item=groceries[i];const board=label(item.name+'  /  '+item.price+' 幣','#34534e',i===3?.85:1.34,i===3?.16:.23);
      board.position.set(x,y,z);board.rotation.y=angle;board.raycast=()=>{};this.interior.add(board);
    });
    this.staff();
    this.interior.add(mesh,drinks,checkout,light);this.built=true;
  }
  update(dt:number,eye:T.Vector3,player?:{x:number;z:number}){
    const near=eye.distanceToSquared(this.group.position)<48**2;
    if(near&&!this.built)this.stock();
    this.interior.visible=near;
    const p=player&&martLocal(player.x,player.z);
    if(near)this.animatePeople(dt,p);
    const target=p&&Math.abs(p.u)<2&&Math.abs(p.v)<3.1?1:0;
    this.open=T.MathUtils.clamp(this.open+Math.sign(target-this.open)*dt*4,0,1);
    for(const panel of this.panels)panel.position.x=panel.userData.side*(.57+1.17*this.open);
  }
}
