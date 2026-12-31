import type { Group } from 'three';
import type { DynamicCollider, PersonCollider } from './collision';
import type { RealisticHuman } from './human-rig';

type Point={x:number;z:number};
type Reaction={start:number;end:number;dx:number;dz:number;yaw:number;strength:number;line:string};
const actors=new WeakMap<PersonCollider,Group>();
const active=new WeakMap<Group,Reaction>();
const contacts=new WeakMap<Group,{last:number;spoken:number;hits:number}>();
let lastVoice=-Infinity;
let speaker:Group|undefined;

// Keep scene nodes out of network snapshots and serializable collider diagnostics.
export function pedestrian(group:Group):PersonCollider{
  const c:PersonCollider={kind:'person',x:group.position.x,z:group.position.z,radius:.36,height:1.75};
  actors.set(c,group);return c;
}
export function resetPedestrian(group:Group){
  active.delete(group);contacts.delete(group);group.rotation.x=group.rotation.z=0;
  if(speaker===group)speaker=undefined;
}
export function reacting(group:Group,now=performance.now()){
  const r=active.get(group);return !!r&&now<r.end;
}
export function pedestrianSpeech(now=performance.now()){
  if(!speaker?.visible)return;
  const r=active.get(speaker);
  if(r?.line&&now<r.end)return {position:speaker.position,line:r.line,opacity:Math.min(1,(r.end-now)/350)};
}

// Called once for the attempted movement, never once per collision solver pass.
export function contactPedestrian(from:Point,next:Point,dt:number,radius:number,colliders:DynamicCollider[],
  riding:boolean,clear:(x:number,z:number)=>boolean,now=performance.now()){
  if(dt<=0)return 0;
  const vx=(next.x-from.x)/dt,vz=(next.z-from.z)/dt;
  let winner:Group|undefined,nx=0,nz=0,impact=.38;
  for(const c of colliders){
    if(c.kind!=='person')continue;
    const g=actors.get(c);if(!g)continue;
    const x=c.x-from.x,z=c.z-from.z,d=Math.hypot(x,z);
    const touch=radius+c.radius;
    const state=contacts.get(g);
    if(d<.001||Math.hypot(c.x-next.x,c.z-next.z)>touch+.015)continue;
    const velocity=(vx*x+vz*z)/d;
    if(velocity<.38)continue;
    if(state){
      const sustained=now-state.last<900;state.last=now;
      if(sustained||now-state.spoken<4000)continue;
    }
    if(velocity>impact){winner=g;impact=velocity;nx=x/d;nz=z/d;}
  }
  if(!winner)return 0;
  const old=contacts.get(winner);
  const hits=old&&now-old.spoken<20000?old.hits+1:1;
  contacts.set(winner,{last:now,spoken:now,hits});
  const strong=impact>=6,graze=impact<2;
  const strength=graze ? .12 : strong ? .51 : .29;
  const {x,z}=winner.position;
  let dx=0,dz=0;
  for(const side of [0,.85,-.85]){
    const a=strength/Math.hypot(1,side),u=a*(nx-side*nz),v=a*(nz+side*nx);
    if(!clear(x+u,z+v)||!clear(x+u/2,z+v/2))continue;
    if(colliders.some(c=>c.kind==='person'&&actors.get(c)!==winner&&Math.hypot(c.x-x-u,c.z-z-v)<.72))continue;
    dx=u;dz=v;break;
  }
  let line='';
  if(!graze&&now-lastVoice>1800){
    const variants=hits>1?['别挤啦，借过一下。','麻烦让一让。']:riding?['哎！骑慢点！','小心，前面有人！']:
      strong?['哎，小心点！','慢点儿，别急！','差点撞倒我了！']:['哎呀，没事吧？','不好意思，借过。','哎，慢一点。'];
    line=variants[Math.floor(Math.random()*variants.length)];speaker=winner;lastVoice=now;
  }
  active.set(winner,{start:now,end:now+(graze?650:strong?2300:1900),dx,dz,strength,yaw:Math.atan2(-nx,-nz),line});
  return impact;
}

// The route remains the source of truth. The recoil is a short, reversible offset.
export function respond(group:Group,human:RealisticHuman|undefined,dt:number,baseYaw:number,now=performance.now()){
  const r=active.get(group);if(!r)return false;
  if(now>=r.end){group.rotation.set(0,baseYaw,0);active.delete(group);return false;}
  const elapsed=now-r.start,left=r.end-now;
  const recoil=Math.sin(Math.min(1,elapsed/190)*Math.PI/2)*Math.min(1,left/500);
  group.position.x+=r.dx*recoil;group.position.z+=r.dz*recoil;
  const delta=r.yaw-baseYaw;
  const turn=Math.min(1,elapsed/360,left/420)*(r.strength < .2 ? .32 : 1);
  const yaw=baseYaw+Math.atan2(Math.sin(delta),Math.cos(delta))*turn;
  const tilt=r.strength*.38*Math.sin(Math.min(1,elapsed/420)*Math.PI);
  group.rotation.set(-tilt,yaw,tilt*.45,'YXZ');
  human?.update(dt,elapsed>300&&left>400&&r.line?'talk':'idle',0);
  return true;
}
