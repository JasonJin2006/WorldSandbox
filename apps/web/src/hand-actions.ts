import * as T from 'three';
import type {EntitySnapshot} from '@worldsandbox/world-schema';
import type {RealisticHuman} from './human-rig';
import type {LocalPhysics} from './local-physics';
import type {WorldNetClient} from './net';
import {contactPedestrian} from './pedestrian-response';
import type {DynamicCollider} from './collision';
import {showToast} from './ui/components';

const names={ball:'篮球',box:'纸箱',bottle:'饮料瓶'};
export type HandPose={hold?:keyof typeof names;guard:boolean;push:number;recoil:number};
const pulse=(elapsed:number)=>elapsed>=0&&elapsed<430?Math.sin(Math.PI*elapsed/430):0;
export function practicePose(snap:EntitySnapshot,now:number):HandPose{
  return {guard:!!snap.guarding&&now<(snap.practiceUntil??0),push:pulse(now-(snap.pushAt??0)),recoil:pulse(now-(snap.recoilAt??0))};
}

// Aim each arm in model space after the Mixamo locomotion pass; never move the capsule.
const chains=new WeakMap<RealisticHuman,{arm:T.Object3D;elbow:T.Object3D;hand:T.Object3D;sign:number}[]>();
const a=new T.Vector3(),b=new T.Vector3(),target=new T.Vector3(),rotation=new T.Quaternion(),parent=new T.Quaternion();
function aim(joint:T.Object3D,end:T.Object3D,point:T.Vector3){
  joint.getWorldPosition(a);end.getWorldPosition(b);
  rotation.setFromUnitVectors(b.sub(a).normalize(),point.sub(a).normalize());
  joint.parent!.getWorldQuaternion(parent);
  joint.quaternion.premultiply(rotation.premultiply(parent.clone().invert()).multiply(parent));
}
export function poseHands(h:RealisticHuman|undefined|null,pose:HandPose){
  if(!h)return;
  h.group.rotation.x=-pose.recoil*.18;
  if(!pose.hold&&!pose.guard&&!pose.push)return;
  let arms=chains.get(h);
  if(!arms){
    arms=[];
    for(const side of ['Left','Right']){
      const get=(name:string)=>h.group.getObjectByName('mixamorig'+side+name);
      const arm=get('Arm'),elbow=get('ForeArm'),hand=get('Hand');
      if(arm&&elbow&&hand)arms.push({arm,elbow,hand,sign:side==='Left'?1:-1});
    }
    chains.set(h,arms);
  }
  for(const {arm,elbow,hand,sign} of arms){
    const width=pose.hold==='box'?.31:pose.hold==='ball'?.135:.17;
    const y=pose.guard?1.52:pose.hold?1.13:1.32;
    const z=pose.guard?.36:pose.hold?.61:.33+.39*pose.push;
    aim(arm,elbow,h.group.localToWorld(target.set(sign*.32,pose.guard?1.18:1.1+pose.push*.19,.19+pose.push*.18)));
    aim(elbow,hand,h.group.localToWorld(target.set(sign*width,y,z)));
  }
}

export class HandActions {
  private practiceUntil=0;
  private recoilAt=0;
  private pushAt=-Infinity;
  private lastGuardYaw=0;
  private lastGuardSent=0;
  private nextHint=0;
  private hint=document.getElementById('handHint')!;
  guard=false;
  constructor(private physics:LocalPhysics,private net:WorldNetClient,private player:T.Group,private camera:T.Camera){}
  private direction(){return this.camera.getWorldDirection(new T.Vector3()).setY(0).normalize();}
  get practice(){return this.practiceUntil>this.net.worldNow();}
  get pose():HandPose{return {hold:this.physics.held,guard:this.guard,push:pulse(performance.now()-this.pushAt),recoil:pulse(this.net.worldNow()-this.recoilAt)};}
  sync(snap?:EntitySnapshot){
    if(snap?.practiceUntil&&!this.practice){this.physics.release();this.guard=false;}
    this.practiceUntil=snap?.practiceUntil??0;this.recoilAt=snap?.recoilAt??0;
  }
  setGuard(value:boolean){
    if(!value&&!this.guard)return;
    const direction=this.direction(),yaw=Math.atan2(direction.x,direction.z),now=performance.now();
    if(value===this.guard&&(!value||!this.practice||now-this.lastGuardSent<150||Math.abs(yaw-this.lastGuardYaw)<.08))return;
    this.guard=value;
    if(this.practice){this.net.social({kind:'guard',active:value,yaw});this.lastGuardSent=now;this.lastGuardYaw=yaw;}
  }
  act(code:string,people:DynamicCollider[],clear:(x:number,z:number)=>boolean){
    if(code==='KeyX'&&this.practice){this.net.social({kind:'stop'});this.sync();return;}
    if(this.guard)return;
    if(code==='KeyR'){
      if(this.practice){showToast('按 X 退出练习后再搬运');return;}
      if(this.physics.held)this.physics.release();
      else if(!this.physics.grab())showToast('请靠近并面向可搬物品');
      return;
    }
    if(code!=='KeyL')return;
    const now=performance.now();if(now-this.pushAt<900)return;
    this.pushAt=now;
    const dir=this.direction(),yaw=Math.atan2(dir.x,dir.z);
    this.player.rotation.y=yaw;
    if(this.physics.held){this.physics.release(true);return;}
    if(this.practice){this.net.social({kind:'push',active:true,yaw});return;}
    if(this.physics.shove())return;
    const p=this.player.position;
    const nearby=people.filter(c=>{
      const dx=c.x-p.x,dz=c.z-p.z,d=Math.hypot(dx,dz);
      return c.kind==='person'&&d<=1.55&&dx*dir.x+dz*dir.z>.65*d&&clear(p.x+dx*.5,p.z+dz*.5);
    }).sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z));
    if(nearby.length)contactPedestrian(p,nearby[0],.28,.42,nearby.slice(0,1),false,(x,z)=>clear(x,z)&&!people.some(c=>c!==nearby[0]&&c.kind==='person'&&Math.hypot(c.x-x,c.z-z)<.72),now);
  }
  update(visible:boolean){
    if(!visible){this.hint.hidden=true;return;}
    const now=performance.now();if(now<this.nextHint)return;this.nextHint=now+115;
    const held=this.physics.held,near=held?undefined:this.physics.nearby;
    const label=this.practice?`${this.guard?'防守中':'推防练习'} · L 轻推　按住 I 防守　X 退出`:held?`${names[held]}　R 放下　L 轻抛`:this.guard?'防守中 · 松开 I 解除':near?`R 拿起${names[near]}　L 轻推`:'';
    this.hint.hidden=!label;if(label!==this.hint.textContent)this.hint.textContent=label;
  }
}
