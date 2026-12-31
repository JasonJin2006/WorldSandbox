import * as T from 'three';
import {pedestrian,reacting,respond,resetPedestrian} from '../pedestrian-response';
import { martLocal } from './mongkok-mart';
import { TEA } from '@worldsandbox/world-schema';
import { ALL_HUMAN_VARIANTS, createRealisticHuman, type RealisticHuman } from '../human-rig';
import { Shapes } from './ams-shapes';
import type { MongKokStreet } from './mongkok-street';
import type { HkRoad } from './mongkok-props';

import { stalls, display, scooter, sign } from './mongkok-market-art';

const jackets=['#b94c37','#476d90','#d1a54f','#467466','#716594','#e8d7bc','#2a4256'];
type Spot={x:number;z:number;yaw:number};
type Stop=Spot & {wait:number};
type Visitor=Spot & {
  id:number; d:number; route:Stop[]; customer:boolean; target:number;
  wait:number; speed:number; position:Spot; stalled:number;
};
const distance=(a:{x:number;z:number},b:{x:number;z:number})=>Math.hypot(a.x-b.x,a.z-b.z);
function stop(p:Spot,wait=0):Stop{return {...p,wait};}
function along(a:Spot,b:Spot,valid:(p:Spot)=>boolean){
  const n=Math.ceil(distance(a,b)/.35)||1;
  for(let i=0;i<=n;i++)if(!valid({x:a.x+(b.x-a.x)*i/n,z:a.z+(b.z-a.z)*i/n,yaw:a.yaw}))return false;
  return true;
}
function offset(p:Spot,u:number,v:number):Spot {
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
  return {x:p.x+c*u+s*v,z:p.z-s*u+c*v,yaw:p.yaw};
}
function hash(id:string){
  let h=2166136261;
  for(const ch of id)h=Math.imul(h^ch.charCodeAt(0),16777619);
  return h>>>0;
}

export class MongKokMarket {
  readonly group=new T.Group();
  readonly stats={shops:0,scooters:0,customers:0,walkers:0,visiblePeople:0};
  private visitors:Visitor[]=[];
  private pool:{human?:RealisticHuman;id:number}[]=[];
  private batches:{mesh:T.InstancedMesh;points:Spot[];radius:number}[]=[];
  private fixtures:Spot[]=[];
  private grid=new Map<string,Spot[]>();
  private reserve(p:Spot){
    this.fixtures.push(p);
    for(let x=Math.floor((p.x-1.6)/5);x<=Math.floor((p.x+1.6)/5);x++)
      for(let z=Math.floor((p.z-1.6)/5);z<=Math.floor((p.z+1.6)/5);z++){
        const key=x+':'+z;
        if(!this.grid.has(key))this.grid.set(key,[]);
        this.grid.get(key)!.push(p);
      }
  }
  private last=new T.Vector3(Infinity,0,Infinity);
  private next=0;
  private nearby:Visitor[]=[];
  constructor(private street:MongKokStreet,roads:HkRoad[]){
    const kits:Spot[][]=stalls.map(()=>[]), bikes:Spot[]=[];
    const clear=(p:Spot,r:number)=>Math.hypot(p.x-TEA.x,p.z-TEA.z)>7 &&
      this.fixtures.every(q=>Math.abs(q.x-p.x)>r||Math.hypot(q.x-p.x,q.z-p.z)>r);
    const pavement=(p:Spot)=>Math.abs(street.height(p.x,p.z)-.145)<.025 && !street.blocked(p.x,p.z,.22);
    const free=(p:Spot)=>pavement(p)&&!street.atEntrance(p.x,p.z);
    const shops:Spot[]=[];
    const add=(route:Stop[],customer:boolean)=>{
      if(this.visitors.some(v=>distance(v,route[0])<.85))return;
      const id=this.visitors.length;
      const speed=1.03+(id*31%51)*.01;
      const position={...route[0]};
      this.visitors.push({...position,id,route,customer,d:0,target:1,position,speed,wait:0,stalled:0});
    };
    const visit=(p:Spot,seed:number,plaza:boolean)=>{
      const valid=plaza?square:free;
      const side=seed%2?1:-1;
      const counter=offset(p,side*.24,1.32);
      counter.yaw+=Math.PI+side*.18;
      for(const span of (plaza?[2.15,1.6]:[2.7,1.7,.95])){
        const depth=plaza?2.95:1.94;
        const a=offset(p,span*side,depth),b=offset(p,-span*side,depth);
        a.yaw+=Math.PI/2*side;b.yaw-=Math.PI/2*side;
        const route=[stop(a,1+seed%3),stop(counter,4+seed%8),stop(b,2+seed%4),stop(offset(p,0,depth))];
        if(route.every((q,i)=>along(q,route[(i+1)%route.length],valid))){
          add(route,true);return;
        }
      }
    };
    // Temporary market on the unpaved square. Keep the spawn and the central aisle open.
    const square=(p:Spot)=>street.height(p.x,p.z)<0&&!street.blocked(p.x,p.z,.55)&&!street.atEntrance(p.x,p.z);
    const plaza=new Shapes();
    for(const side of [-1,1]){
      // Paired vendors face the aisle; breaks at the crossing and at both ends.
      const row=side<0?[[65,0],[68,3],[71,4],[76,2],[84,1],[87,5],[92,0]]:
                       [[66,1],[69,2],[74,5],[77,0],[85,4],[88,3],[91,2]];
      for(const [z,k] of row){
        const p={x:side*(6.1+(z%4)*.26),z,yaw:-side*Math.PI/2};
        if(![-1,0,1].every(u=>[-1,0,1,2.5].every(v=>square(offset(p,u,v)))))continue;
        kits[k].push(p);this.stats.shops++;this.reserve(offset(p,0,.36));
        this.reserve(offset(p,0,-.59));
        plaza.at(p.x,-.02,p.z,p.yaw);
        for(const x of [-.94,.94])plaza.box('#45302a',x,1.32,.04,.09,2.65,.11);
        plaza.box('#6c4530',0,1.35,-.16,2,2.7,.25);
        if(k!==1&&k!==2){
          plaza.box('#bf8753',0,.27,-.55,1,.54,.62);
          plaza.box('#ebbf82',0,.7,-.53,.68,.32,.55);
        }
        if(z%3!==1)visit(p,hash(side+':'+z),true);
      }
      // Through walkers loop between the two ends of the aisle rather than pivoting every few metres.
      for(const lane of [1.45,2.48]){
        const from=side<0?64:94, to=158-from;
        const path=[{x:side*lane,z:from,yaw:0},{x:side*lane,z:to,yaw:0},
          {x:-side*lane,z:to,yaw:0},{x:-side*lane,z:from,yaw:0}];
        if(path.every((a,i)=>along(a,path[(i+1)%4],square))) {
          for(const z of [67,78,89]){
            const stagger=(lane-1.45)*1.5+side*.7;
            add([stop({...path[0],z:z+stagger}),...path.slice(1).map(p=>stop(p)),stop(path[0])],false);
          }
        }
      }
    }
    const backs=plaza.mesh(false);backs.raycast=()=>{};this.group.add(backs);
    for(const [id,x,,z,tx,tz] of street.paving.links){
      if(Math.hypot(tx-x,tz-z)<.15)continue;
      const seed=hash(`${id}:${x}:${z}`),door={x,z,yaw:Math.atan2(tx-x,tz-z)};
      for(const side of [1,-1]){
        const p=offset(door,side*3.05,.32);
        const entry=martLocal(p.x,p.z);
        if(Math.abs(entry.u)<4.4&&Math.abs(entry.v)<3)continue;
        if(!clear(p,4.8)||![-.94,0,.94].every(u=>free(offset(p,u,.35))&&pavement(offset(p,u,1.77))))continue;
        // Require a real wall behind both ends, not a stand across an alley.
        if(![-.8,.8].every(u=>{const q=offset(p,u,-.72);return street.blocked(q.x,q.z,.14)}))continue;
        if(![-1,0,1].every(u=>free(offset(p,u,.68))&&pavement(offset(p,u,2.15))))continue;
        kits[seed%kits.length].push(p);this.reserve(offset(p,0,.36));shops.push(p);this.stats.shops++;
        if(seed%5)visit(p,seed,false);
        break;
      }
    }
    for(const road of roads){
      if(!road.ground||road.type==='footway'||road.width<3)continue;
      for(let i=1;i<road.pts.length;i++){
        const [x,z]=road.pts[i-1],[a,b]=road.pts[i],len=Math.hypot(a-x,b-z);
        if(len<11)continue;
        const start={x,z,yaw:Math.atan2(z-b,a-x)};
        for(const side of [-1,1]){
          const at=(d:number)=>offset(start,d,side*(road.width/2+1.46));
          // Park at the kerb near a shop, not at a junction or across an entrance.
          for(let d=7;d<len-7;d+=5){
            const bike=offset(at(d),0,-side*.94);
            if(!clear(bike,3)||!shops.some(q=>distance(bike,q)<13)||bikes.some(q=>distance(bike,q)<10))continue;
            if(![-.94,0,.94].every(u=>[-.24,.24,1.5].every(v=>free(offset(bike,u,side*v)))))continue;
            bikes.push(bike);this.reserve(bike);this.stats.scooters++;break;
          }
          // Split only at real interruptions of the walkable strip.
          let begin=2;
          for(let end=2;end<=Math.ceil(len)-1;end++){
            const p=at(end);
            if(end<len-2&&pavement(p)&&clear(p,1.2))continue;
            const run=end-1-begin;
            if(run>=9){
              const left=at(begin),right=at(end-1);
              left.yaw+=Math.PI;right.yaw+=Math.PI;
              if(along(left,right,pavement)){
                const n=Math.ceil(run/14);
                for(let j=0;j<n;j++){
                  const mid=at(begin+run*(j+.5)/n);
                  const first=(j%2===0)===(side===1)?left:right;
                  const last=first===left?right:left;
                  add([stop(mid),stop(first,1.5+j%4),stop(last,2.5+j%3)],false);
                }
              }
            }
            begin=end+1;
          }
        }
      }
    }
    this.visitors=this.visitors.filter(v=>v.route.every((a,i)=>along(a,v.route[(i+1)%v.route.length],q=>!this.blocked(q.x,q.z))));
    this.visitors.forEach((v,i)=>{
      v.id=i;
      // Stagger the starts to avoid simultaneous arrivals.
      if(v.customer){
        const start=i%4;
        v.target=(start+1)%4;
        v.position={...v.route[start]};v.wait=v.route[start].wait*.65;
      }
      const next=v.route[v.target];
      if(!v.wait)v.position.yaw=Math.atan2(next.x-v.position.x,next.z-v.position.z);
    });
    this.stats.walkers=this.visitors.filter(v=>!v.customer).length;
    this.stats.customers=this.visitors.length-this.stats.walkers;
    const matte=new T.MeshLambertMaterial({vertexColors:true,emissive:0x191516,side:T.DoubleSide});
    const batch=(geo:T.BufferGeometry,mat:T.Material,points:Spot[],radius:number)=>{
      const mesh=new T.InstancedMesh(geo,mat,points.length);mesh.count=0;
      mesh.frustumCulled=false;mesh.receiveShadow=true;
      // Decorative instances must never push the third-person camera.
      mesh.raycast=()=>{};this.group.add(mesh);this.batches.push({mesh,points,radius});
    };
    kits.forEach((points,k)=>{
      if(!points.length)return;
      batch(display(k),matte,points,85);
      const board=sign(k);batch(board.geometry,board.material,points,85);
    });
    if(bikes.length)batch(scooter(),matte,bikes,78);
  }
  blocked(x:number,z:number){
    return this.grid.get(Math.floor(x/5)+':'+Math.floor(z/5))?.some(q=>{
      const dx=x-q.x,dz=z-q.z;
      if(Math.abs(dx)>1.35||Math.abs(dz)>1.35)return false;
      const c=Math.cos(q.yaw),s=Math.sin(q.yaw);
      return Math.abs(dx*c-dz*s)<1.2&&Math.abs(dx*s+dz*c)<.52;
    })??false;
  }
  physicsFixtures(){return this.fixtures.filter(q=>Math.abs(q.x)<12&&Math.abs(q.z-80)<18);}
  getColliders(){
    return this.pool.flatMap(({id,human})=>id>=0&&human?.group.visible?[pedestrian(human.group)]:[]);
  }
  update(now:number,dt:number,eye:T.Vector3,player?:{x:number;z:number}){
    if(this.last.distanceToSquared(eye)>9){
      this.last.copy(eye);
      const m=new T.Matrix4();
      for(const {mesh,points,radius} of this.batches){
        mesh.count=0;
        for(const p of points){
          if(eye.distanceToSquared(samplePoint.set(p.x,1,p.z))>radius*radius)continue;
          mesh.setMatrixAt(mesh.count++,m.makeRotationY(p.yaw).setPosition(p.x,this.street.height(p.x,p.z),p.z));
        }
        mesh.instanceMatrix.needsUpdate=true;mesh.visible=mesh.count>0;
      }
    }
    if(now>=this.next){
      this.next=now+.35;
      for(const v of this.visitors)v.d=(v.position.x-eye.x)**2+(v.position.z-eye.z)**2+eye.y**2;
      this.nearby=this.visitors.filter(v=>v.d<54*54).sort((a,b)=>a.d-b.d).slice(0,24);
      const wanted=new Set(this.nearby.map(v=>v.id));
      for(const slot of this.pool)if(!wanted.has(slot.id)){
        slot.id=-1;if(slot.human){resetPedestrian(slot.human.group);slot.human.group.visible=false;}
      }
      for(const v of this.nearby){
        if(this.pool.some(slot=>slot.id===v.id))continue;
        const free=this.pool.find(slot=>slot.id<0);
        if(free){free.id=v.id;if(free.human)free.human.group.rotation.y=v.position.yaw;continue;}
        const i=this.pool.length,slot:{human?:RealisticHuman;id:number}={id:v.id};this.pool.push(slot);
        void createRealisticHuman(ALL_HUMAN_VARIANTS[i%6],jackets[i%jackets.length],i).then(h=>{
          slot.human=h;h.group.visible=false;this.group.add(h.group);
          h.group.traverse(o=>{o.raycast=()=>{};});
        });
      }
    }
    this.stats.visiblePeople=0;
    for(const {human:h,id} of this.pool){
      if(!h||id<0)continue;
      const v=this.visitors[id],p=h.group;
      const q=v.position,to=v.route[v.target];
      const len=distance(q,to);
      let speed=0;
      if(reacting(p)){/* pause the route, including any shopping timer */}
      else if(v.wait>0)v.wait-=dt;
      else if(len<.05){
        v.wait=to.wait;
        v.target=(v.target+1)%v.route.length;
      }else{
        const dx=(to.x-q.x)/len,dz=(to.z-q.z)/len;
        const step=Math.min(len,v.speed*dt);
        const next={x:q.x+dx*step,z:q.z+dz*step};
        const closer=(other:{x:number;z:number},radius:number)=>distance(next,other)<radius&&distance(next,other)<distance(q,other);
        const yieldTo=(player&&closer(player,.88))||this.nearby.some(w=>w!==v&&closer(w.position,.68));
        q.yaw=Math.atan2(dx,dz);
        if(yieldTo){
          v.stalled+=dt;
          if(v.stalled>1.1+id%5*.23){
            // Retrace the current validated edge instead of cutting through a kiosk.
            const prev=v.route[(v.target+v.route.length-1)%v.route.length];
            v.route.reverse();v.target=v.route.indexOf(prev);v.stalled=0;v.wait=.35;
          }
        }else{
          q.x=next.x;q.z=next.z;speed=v.speed;v.stalled=0;
          if(len-step<.05&&to.wait)q.yaw=to.yaw;
        }
      }
      if(!p.visible)p.rotation.y=q.yaw;
      p.visible=true;this.stats.visiblePeople++;
      p.position.set(q.x,this.street.height(q.x,q.z),q.z);
      if(respond(p,h,dt,q.yaw))continue;
      const angle=q.yaw-p.rotation.y;
      p.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-9*dt));
      const browsing=v.customer&&v.wait>0;
      const rest=browsing?(id%3===0?'texting':'look_around'):v.wait>1?'look_around':'idle';
      h.update(dt,speed?'walk':rest,speed);
    }
  }
}
const samplePoint=new T.Vector3();
