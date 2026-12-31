import {gestures,haversineMeters,isGesture,paired,socialRange,type PairAction,type Gesture,type SocialRequest,type SocialNotice} from '@worldsandbox/world-schema';
import type {WorldPlayerState as Player} from './WorldShardRoom.js';

type Offer={id:string;from:string;to:string;until:number;action:PairAction};
export class SocialActions {
  private offers=new Map<string,Offer>();
  private pairs=new Map<string,string>();
  private lastInvite=new Map<string,number>();
  private sequence=0;
  constructor(private get:(id:string)=>Player|undefined,private cycling:(id:string)=>boolean,
    private send:(id:string,notice:SocialNotice)=>void){}
  private ready(p:Player){return p.connected&&!p.indoors&&!this.cycling(p.playerId)&&p.pose==='idle';}
  private close(a:Player,b:Player){
    return a.regionId===b.regionId && Math.hypot(haversineMeters(a,b),a.alt-b.alt)<=socialRange;
  }
  private play(p:Player,action:Gesture,now:number,duration:number){
    p.gesture=action;p.gestureAt=now;p.gestureEnd=now+duration;
  }
  stop(p:Player){
    p.practiceUntil=0;p.guarding=false;p.pushAt=p.recoilAt=0;
    p.gesture='';p.gestureAt=p.gestureEnd=0;
    const partner=this.pairs.get(p.playerId);
    if(!partner)return;
    this.pairs.delete(p.playerId);this.pairs.delete(partner);
    const other=this.get(partner);if(other)this.stop(other);
  }
  leave(p:Player){
    this.stop(p);this.lastInvite.delete(p.playerId);
    for(const [id,o] of this.offers)if(o.from===p.playerId||o.to===p.playerId){
      this.offers.delete(id);this.send(o.to===p.playerId?o.from:o.to,{message:'互动邀请已取消'});
    }
  }
  tick(players:Iterable<Player>){
    const now=Date.now();
    for(const p of players){
      const other=this.get(this.pairs.get(p.playerId)??'');
      if(p.practiceUntil&&(now>=p.practiceUntil||!other||!this.close(p,other)))this.stop(p);
      if(p.gesture&&p.gestureEnd<=now)this.stop(p);
    }
    for(const [id,o] of this.offers)if(o.until<=now){
      this.offers.delete(id);this.send(o.from,{message:'互动邀请已过期'});
    }
  }
  handle(p:Player,msg:SocialRequest){
    const id=p.playerId,now=Date.now();
    const notify=(message:string)=>this.send(id,{message});
    if(msg?.kind==='stop'){this.stop(p);return;}
    if(msg?.kind==='push'||msg?.kind==='guard'){
      const other=this.get(this.pairs.get(id)??'');
      if(!other||!p.practiceUntil||p.practiceUntil<=now||other.practiceUntil!==p.practiceUntil||!this.close(p,other)||!Number.isFinite(msg.yaw))return;
      p.yaw=msg.yaw;
      if(msg.kind==='guard'){p.guarding=msg.active===true;return;}
      if(p.guarding||now-p.pushAt<900)return;
      p.pushAt=now;
      const toward=Math.atan2((other.lon-p.lon)*Math.cos(p.lat*Math.PI/180),p.lat-other.lat);
      if(Math.hypot(haversineMeters(p,other),p.alt-other.alt)>1.85||Math.cos(p.yaw-toward)<.55)return notify('请靠近并面向练习伙伴');
      const blocked=other.guarding&&Math.cos(other.yaw-toward-Math.PI)>.35;
      if(!blocked)other.recoilAt=now;
      notify(blocked?'对方挡住了':'轻推成功');this.send(other.playerId,{message:blocked?'成功防住':'被轻推 · 按住 I 正面防守'});return;
    }
    if(msg?.kind==='reply'){
      const o=this.offers.get(id);
      if(!o||o.id!==msg.invite||o.until<=now)return notify('邀请已失效');
      this.offers.delete(id);
      if(msg.accept!==true){this.send(o.from,{message:'对方婉拒了邀请'});return;}
      const a=this.get(o.from);
      if(!a||!this.ready(p)||!this.ready(a)||!this.close(a,p)||this.pairs.has(id)||this.pairs.has(o.from)){
        this.send(o.from,{message:'互动未开始，请靠近并停下'});return notify('请靠近并停下后重新邀请');
      }
      if(o.action==='practice'){
        this.stop(a);this.stop(p);
        this.pairs.set(id,o.from);this.pairs.set(o.from,id);
        a.practiceUntil=p.practiceUntil=now+60000;
        const message='推防练习开始 · L 推 · 按住 I 防守 · X 退出';
        notify(message);this.send(o.from,{message});return;
      }
      const duration=o.action==='wave'?8000:gestures[o.action][1]*1000;
      this.play(a,o.action,now,duration);this.play(p,o.action,now,duration);
      this.pairs.set(id,o.from);this.pairs.set(o.from,id);
      if(o.action==='talk'){
        a.yaw=Math.atan2((p.lon-a.lon)*Math.cos(a.lat*Math.PI/180),a.lat-p.lat);p.yaw=a.yaw+Math.PI;
      }else p.yaw=a.yaw;
      this.send(o.from,{message:'对方已接受 · '+paired[o.action]});notify(paired[o.action]);return;
    }
    if(!this.ready(p))return notify('请先停下并下车');
    if(msg?.kind==='play'&&isGesture(msg.action)){
      this.stop(p);this.play(p,msg.action,now,gestures[msg.action][1]*1000);return;
    }
    if(msg?.kind!=='invite'||typeof msg.action!=='string'||!Object.hasOwn(paired,msg.action)||typeof msg.target!=='string'||id===msg.target)return;
    const target=this.get(msg.target);
    if(!target||!this.close(p,target))return notify('请靠近对方再邀请');
    if(!this.ready(target)||this.pairs.has(id)||this.pairs.has(msg.target))return notify('现在不方便互动');
    if(now-(this.lastInvite.get(id)??0)<4000)return notify('请稍后再邀请');
    for(const offer of this.offers.values())if(offer.until>now&&[offer.from,offer.to].some(v=>v===id||v===msg.target))return notify('还有待处理的邀请');
    this.lastInvite.set(id,now);
    const o={id:String(++this.sequence),from:id,to:msg.target,until:now+15000,action:msg.action};
    this.offers.set(o.to,o);
    this.send(o.to,{invite:o.id,name:p.displayName,action:o.action,until:o.until});notify('已邀请 '+target.displayName);
  }
}
