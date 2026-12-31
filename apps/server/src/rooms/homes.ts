import {overlaps,validLayout,type Home,type HomeCommand,type HomeEvent,type Resident} from '@worldsandbox/world-schema';
import type {PersistenceDB} from '../db.js';
import type {WorldPlayerState} from './WorldShardRoom.js';

type Room={owner:string;home:Home;people:Map<string,Resident>};
export class Homes {
  private rooms=new Map<string,Room>();
  private offers=new Map<string,{owner:string;code:string;until:number}>();
  private seq=0;
  constructor(private player:(id:string)=>WorldPlayerState|undefined,private send:(id:string,e:HomeEvent)=>void){}
  inside(id:string){return this.rooms.has(id);}
  private notify(id:string,message:string){this.send(id,{kind:'notice',message});}
  private publish(r:Room){
    for(const id of r.people.keys())this.send(id,{kind:'room',owner:r.owner,home:r.home,people:[...r.people.values()]});
  }
  private look(p:WorldPlayerState){
    const {displayName:name,avatarVariant:variant,avatarTint:tint,bottomTint,skinTone,hairColor,hairStyle,browStyle,heightScale}=p;
    return {name,variant,tint,bottomTint,skinTone,hairColor,hairStyle,browStyle,heightScale};
  }
  appearance(p:WorldPlayerState){
    const room=this.rooms.get(p.playerId), resident=room?.people.get(p.playerId);
    if(!room||!resident)return;
    Object.assign(resident,this.look(p));
    this.publish(room);
  }
  private join(r:Room,p:WorldPlayerState){
    const id=p.playerId;
    const x=[0,-1,1].find(x=>![...r.people.values()].some(v=>Math.hypot(v.x-x,v.z-2.5)<.65));
    if(x===undefined||r.people.size>=3)return this.notify(id,'玄关暂时没有空位');
    this.offers.delete(id);this.rooms.set(id,r);p.indoors=true;p.pose='idle';
    r.people.set(id,{id,...this.look(p),x,z:2.5,yaw:Math.PI});
    this.publish(r);
  }
  leave(id:string,message='已返回出发位置'){
    this.offers.delete(id);
    const r=this.rooms.get(id);if(!r)return;
    const owner=r.owner===id;
    if(owner)for(const [target,o] of this.offers)if(o.owner===id)this.offers.delete(target);
    for(const who of owner?[...r.people.keys()]:[id]){
      const p=this.player(who);if(p)p.indoors=false;
      r.people.delete(who);this.rooms.delete(who);
      this.send(who,{kind:'left',message:who===id?message:'主人已离家，已返回出发位置'});
    }
    if(!owner)this.publish(r);
  }
  handle(db:PersistenceDB,p:WorldPlayerState,msg:HomeCommand){
    const id=p.playerId,r=this.rooms.get(id),now=Date.now();
    if(msg?.kind==='leave'){this.leave(id);return;}
    if(!r){
      if(msg?.kind==='claim'){
        const home=db.claimHome(id,msg.unit);
        if(home)this.send(id,{kind:'owned',home});else this.notify(id,'无法入住，请核对住所券或现有住宅');
      }else if(msg?.kind==='enter'){
        const home=db.readHome(id);if(!home)return this.notify(id,'请先选择住宅');
        this.join({owner:id,home,people:new Map()},p);
      }else if(msg?.kind==='reply'){
        const offer=this.offers.get(id);
        if(!offer||offer.code!==msg.code||offer.until<now)return this.notify(id,'做客邀请已失效');
        this.offers.delete(id);
        const room=this.rooms.get(offer.owner);
        if(!room||room.owner!==offer.owner)return this.notify(id,'主人已离家');
        if(msg.accept!==true)return this.notify(room.owner,'对方已婉拒');
        this.join(room,p);
      }
      return;
    }
    if(msg?.kind==='move'){
      const {x,z,yaw}=msg,person=r.people.get(id)!;
      if(![x,z,yaw].every(Number.isFinite)||Math.abs(x)>4.23||Math.abs(z)>3.23||r.home.items.some(f=>overlaps(f,x,z,.23,.23)))return;
      Object.assign(person,{x,z,yaw});
      for(const who of r.people.keys())if(who!==id)this.send(who,{kind:'move',person:{id,x,z,yaw}});
      return;
    }
    if(r.owner!==id)return this.notify(id,'访客不能修改家园');
    if(msg?.kind==='save'){
      if(!validLayout(msg.items)||msg.items.some(f=>[...r.people.values()].some(v=>overlaps(f,v.x,v.z,.25,.25))))return this.notify(id,'请避开家具、人物和玄关');
      const home=db.furnishHome(id,msg.revision,msg.items);
      if(!home)return this.notify(id,'保存失败，请重新进入家园核对版本');
      r.home=home;this.publish(r);this.notify(id,'布置已保存');
    }else if(msg?.kind==='invite'){
      const target=this.player(msg.target);
      if(!target?.connected||target.indoors||r.people.size>=3)return this.notify(id,'当前无法邀请该旅人');
      if((this.offers.get(msg.target)?.until??0)>now)return this.notify(id,'对方有待处理的邀请');
      const code=String(++this.seq),until=now+60000;
      this.offers.set(msg.target,{owner:id,code,until});
      this.send(msg.target,{kind:'offer',name:p.displayName,code,until});this.notify(id,'做客邀请已发送');
    }else if(msg?.kind==='remove'&&msg.target!==id&&r.people.has(msg.target))this.leave(msg.target,'本次拜访已结束');
  }
}
