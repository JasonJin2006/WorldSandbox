import * as T from 'three';
import { BIKE_REACH, campusFleet, type CampusBike } from '@worldsandbox/world-schema';
import { bike } from './regions/amsterdam-props';
import { Shapes } from './regions/ams-shapes';
import type { Interactions } from './interactions';

const region='cn-bj-tsinghua';
const frame=new Shapes();
bike(frame,'#dc6139');
// Woven front basket and a pale front reflector identify the playable fleet.
for(const x of [-.18,.18])frame.bar('#4b555a',[x,.76,.4],[x,.97,.43],.014);
for(const y of [.77,.85,.94]){
  frame.bar('#4b555a',[-.18,y,.65],[.18,y,.65],.012);
  for(const x of [-.18,.18])frame.bar('#4b555a',[x,y,.42],[x,y,.65],.012);
}
for(let i=-3;i<=3;i++)frame.bar('#4b555a',[i*.06,.76,.65],[i*.06,.95,.65],.008);
frame.box('#fff1c3',0,.85,.67,.14,.064,.02);
const template=frame.mesh(false);
template.raycast=()=>{};

export class CampusBikes {
  private bikes=campusFleet();
  private parked=this.bikes.map(()=>template.clone());
  private carried=template.clone();
  private local=campusFleet();
  private online=false;
  private riderId='local';
  private current?:CampusBike;
  speed=0;
  justParked=false;
  private parking=false;
  get riding(){return !!this.current;}
  get riders(){return new Set(this.bikes.map(b=>b.rider).filter(Boolean));}
  constructor(parent:T.Group,private avatar:T.Group,actions:Interactions,request:(id:string,mount:boolean)=>void){
    this.parked.forEach((mesh,i)=>{
      mesh.raycast=()=>{};
      parent.add(mesh);
      const b=this.bikes[i];
      actions.register({id:b.id,region,get x(){return b.x;},get z(){return b.z;},radius:BIKE_REACH,
        label:'骑自行车',enabled:()=>!this.riding&&!b.rider,
        run:()=>this.online?request(b.id,true):this.localChange(b.id,true)});
    });
    actions.register({id:'park-bike',region,x:0,z:0,radius:Infinity,label:'停车下车',enabled:()=>this.riding,
      run:()=>{if(this.current){this.speed=0;this.parking=true;if(this.online)request(this.current.id,false);else this.localChange(this.current.id,false);}}});
    this.sync(this.local,'local',false);
  }
  private localChange(id:string,mount:boolean){
    const b=this.local.find(v=>v.id===id)!;
    b.rider=mount?'local':'';
    if(!mount)Object.assign(b,{x:this.avatar.position.x,z:this.avatar.position.z,yaw:this.avatar.rotation.y});
    this.sync(this.local,'local',false);
  }
  offline(){
    if(this.online)this.sync(this.local,'local',false);
  }
  leaveCampus(){
    if(!this.current)return;
    if(!this.online)this.local.find(b=>b.id===this.current!.id)!.rider='';
    this.current=undefined;this.speed=0;this.parking=false;
    if(!this.online)this.sync(this.local,'local',false);
  }
  sync(snapshot:CampusBike[],playerId:string,online=true){
    this.online=online;this.riderId=playerId;
    for(const data of snapshot){
      const i=this.bikes.findIndex(b=>b.id===data.id);if(i<0)continue;
      const b=Object.assign(this.bikes[i],data),mesh=this.parked[i];
      mesh.position.set(b.x,0,b.z);mesh.rotation.y=b.yaw;mesh.visible=!b.rider;
    }
    this.current=this.bikes.find(b=>!!b.rider&&b.rider===this.riderId);
    if(!this.current){
      this.speed=0;
      if(this.parking)this.justParked=true;
      this.parking=false;
    }
  }
  draw(human?:T.Group){
    if(this.riding&&this.carried.parent!==this.avatar)this.avatar.add(this.carried);
    this.carried.visible=this.riding;
    if(human)human.position.z=this.riding?-.23:0;
  }
  advance(dt:number,forward:number,steer:number,brake:boolean,boost:boolean){
    const cap=boost?13:9;
    if(brake||forward<0)this.speed=Math.max(0,this.speed-17*dt);
    else if(forward>0)this.speed+=T.MathUtils.clamp(cap-this.speed,-4*dt,5.8*dt);
    else this.speed=Math.max(0,this.speed-3*dt);
    const turn=-steer*dt*(2.22-.075*this.speed);
    this.avatar.rotation.y+=turn;
    return turn;
  }
}

export function remoteBike(parent:T.Group,riding:boolean){
  let mesh=parent.userData.campusBike as T.Mesh|undefined;
  if(riding&&!mesh){mesh=template.clone();parent.add(mesh);parent.userData.campusBike=mesh;}
  if(mesh)mesh.visible=riding;
}
