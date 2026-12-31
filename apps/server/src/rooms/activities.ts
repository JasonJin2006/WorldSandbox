import {campus,capacity,course,distance,games,getRegionById,raceRoute,timeLimit,treasures,
  type Activity,type ActivityCommand,type ActivityEvent,type Contestant} from '@worldsandbox/world-schema';
import type {WorldPlayerState as Player} from './WorldShardRoom.js';

function local(p:Player){
  const o=getRegionById(p.regionId).origin,rad=Math.PI/180,k=40075016.686/(2*Math.PI)*Math.cos(o.lat*rad);
  return {x:(p.lon-o.lon)*rad*k,z:(Math.asinh(Math.tan(o.lat*rad))-Math.asinh(Math.tan(p.lat*rad)))*k};
}
const entrant=(p:Player):Contestant=>({id:p.playerId,name:p.displayName,ready:false,score:0});
export class Activities {
  private matches=new Map<string,Activity>();
  private members=new Map<string,Activity>();
  private watching=new Set<string>();
  private serial=0;
  constructor(private get:(id:string)=>Player|undefined,private riding:(id:string)=>boolean,
    private deliver:(id:string,event:ActivityEvent)=>void,private now=Date.now){}
  locked(id:string){const a=this.members.get(id);return a?.phase==='countdown'||a?.phase==='playing';}
  private send(id:string,notice?:string){
    const player=this.get(id),mine=this.members.get(id);
    const open=mine?[]:[...this.matches.values()].filter(a=>a.phase==='lobby'&&a.region===player?.regionId&&a.people.length<capacity[a.kind]);
    this.deliver(id,{now:this.now(),mine,open,notice});
  }
  private publish(a:Activity,notice?:string,refresh=false){
    for(const p of a.people)this.send(p.id,notice);
    if(refresh)for(const id of this.watching)if(!this.members.has(id))this.send(id);
  }
  racing(id:string){return this.members.get(id)?.kind==='race'&&this.locked(id);}
  private finish(a:Activity,outcome:string){
    a.phase='results';a.outcome=outcome;this.publish(a,outcome+' · 手机「活动」看结果',true);
  }
  leave(id:string,disconnect=false){
    if(disconnect)this.watching.delete(id);
    const a=this.members.get(id);if(!a)return;
    this.members.delete(id);a.people=a.people.filter(p=>p.id!==id);
    if(!disconnect)this.send(id,'已退出活动');
    if(!a.people.length)this.matches.delete(a.id);
    else{
      if(a.host===id)a.host=a.people[0].id;
      if(this.locked(a.host)&&a.people.length<2){this.finish(a,'人数不足，本局结束');return;}
    }
    this.publish(a,'有旅人离开了活动',true);
  }
  private valid(a:Activity){
    const startingLine=raceRoute(a.reverse).start;
    return a.people.every(v=>{
      const p=this.get(v.id);
      return p?.connected&&!p.indoors&&p.regionId===a.region&&
        (a.kind!=='race'||(this.riding(v.id)&&distance(local(p),startingLine)<=startingLine.radius));
    });
  }
  tick(){
    const now=this.now();
    for(const a of this.matches.values()){
      if(a.phase==='countdown'){
        if(!this.valid(a)){
          a.phase='lobby';a.people.forEach(p=>p.ready=false);this.publish(a,'起点条件改变，请重新准备',true);continue;
        }
        if(now>=a.start){a.phase='playing';this.publish(a,'出发！');}
      }
      if(a.phase==='playing'&&now>=a.end)this.finish(a,'时间到');
    }
  }
  move(p:Player){
    const a=this.members.get(p.playerId);if(!a)return;
    if(a.region!==p.regionId){this.leave(p.playerId);return;}
    if(a.phase!=='playing'||a.kind!=='race'||!this.riding(p.playerId))return;
    const player=a.people.find(v=>v.id===p.playerId)!;
    const goal=raceRoute(a.reverse).gates[player.score],now=this.now();
    if(!goal||now<a.start||now>=a.end||distance(local(p),goal)>goal.radius)return;
    player.score++;
    if(player.score===course.length)player.time=now-a.start;
    if(a.people.every(v=>v.time!==undefined))this.finish(a,'全员完赛');
    else this.publish(a,player.name+(player.time!==undefined?' 冲线了':' 通过 '+goal.name));
  }
  handle(p:Player,msg:ActivityCommand){
    const id=p.playerId,a=this.members.get(id),fail=(s:string)=>this.send(id,s);
    if(msg?.kind==='list'){this.watching.add(id);this.send(id);return;}
    if(msg?.kind==='leave'){this.leave(id);return;}
    if(p.indoors||!treasures(p.regionId).length)return fail('请先到开放街区的室外');
    if(msg?.kind==='create'){
      if(a||!['race','hunt'].includes(msg.game))return fail('请先退出当前活动');
      if(msg.game==='race'&&p.regionId!==campus)return fail('请先到清华园');
      const game:Activity={id:String(++this.serial),region:p.regionId,host:id,kind:msg.game,phase:'lobby',people:[entrant(p)],start:0,end:0,found:{},outcome:''};
      this.matches.set(game.id,game);this.members.set(id,game);this.publish(game,'已创建'+games[game.kind],true);return;
    }
    if(msg?.kind==='join'){
      const match=this.matches.get(msg.id);
      if(a||!match||match.region!==p.regionId||match.phase!=='lobby'||match.people.length>=capacity[match.kind])return fail('已开赛或没有空位，请刷新');
      match.people.push(entrant(p));this.members.set(id,match);this.publish(match,p.displayName+' 加入活动',true);return;
    }
    if(!a)return fail('请先加入活动');
    const me=a.people.find(v=>v.id===id)!;
    if(msg?.kind==='ready'&&a.phase==='lobby'){
      me.ready=!me.ready;this.publish(a);return;
    }
    if(msg?.kind==='start'&&a.host===id&&a.phase==='lobby'){
      if(a.people.length<2||!a.people.every(v=>v.ready))return fail('至少两人，所有人都需准备');
      if(!this.valid(a))return fail('请全员骑车到'+raceRoute(a.reverse).start.name+'集合');
      a.phase='countdown';a.start=this.now()+5000;a.end=a.start+timeLimit[a.kind]*1000;
      this.publish(a,'5 秒后开始',true);return;
    }
    if(msg?.kind==='collect'&&a.phase==='playing'&&a.kind==='hunt'&&this.now()<a.end){
      const pool=treasures(a.region),goal=pool.find(v=>v.id===msg.id);
      if(!goal||a.found[goal.id]||distance(local(p),goal)>goal.radius)return fail('请靠近尚未找到的宝藏');
      a.found[goal.id]=p.displayName;me.score++;
      if(Object.keys(a.found).length===pool.length)this.finish(a,'宝藏已集齐');
      else this.publish(a,p.displayName+' 找到 '+goal.name);return;
    }
    if(msg?.kind==='again'&&a.phase==='results'&&a.host===id){
      if(a.kind==='race'&&a.people.every(p=>p.time!==undefined))a.reverse=!a.reverse;
      a.people=a.people.map(v=>entrant(this.get(v.id)!));a.found={};a.phase='lobby';a.start=a.end=0;a.outcome='';
      this.publish(a,'新一局 · 请重新准备',true);
    }
  }
}
