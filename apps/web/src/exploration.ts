import { nearestPlace, places, routes, stampXP, type VisitResult } from '@worldsandbox/world-schema';
import type { PlayerLifeStore } from './life';
import type { WorldNetClient } from './net';
import { showToast } from './ui/components';

type Position={region:string;x:number;z:number};
export class Exploration {
  private target='';
  private pending=new Map<string,{until:number;stamp:boolean}>();
  private hint=document.getElementById('visitHint')!;
  private last='';
  private next=0;
  constructor(private life:PlayerLifeStore,private net:WorldNetClient,private location:()=>Position){}
  private send(id:string,stamp:boolean){
    const current=this.pending.get(id);
    if(current&&current.until>performance.now()&&(!stamp||current.stamp))return;
    this.pending.set(id,{until:performance.now()+4500,stamp});
    this.net.visit(id,stamp);
  }
  result(r:VisitResult){
    const pending=this.pending.get(r.id);
    if(!pending||r.playerId!==this.life.getState().playerId)return;
    const place=places.find(p=>p.id===r.id);if(!place)return;
    if(r.error){if(pending.stamp)showToast(r.error);pending.stamp=false;return;}
    if(!r.visit)return;
    if(!pending.stamp||r.visit.stampedAt)this.pending.delete(r.id);
    const fresh=!this.life.getState().visits?.some(v=>v.id===r.id);
    if(r.visit.stampedAt&&this.target===r.id)this.target='';
    this.life.recordVisit(r);
    if(r.visit.stampedAt){
      const route=routes.find(t=>t.region===place.region)!;
      const complete=places.filter(p=>p.region===place.region).every(p=>this.life.getState().visits?.some(v=>v.id===p.id&&v.stampedAt));
      showToast(`${place.name} · 已打卡${r.awarded?'　探索 +'+stampXP+' XP':''}${complete?'　获得「'+route.stamp+'」':''}`,2800);
    }else if(fresh&&!pending.stamp)showToast(`发现地点 · ${place.name}`,1700);
  }
  stamp(online:boolean){
    const {region,x,z}=this.location(),p=nearestPlace(region,x,z);
    if(!p||Math.hypot(p.x-x,p.z-z)>p.radius||this.life.getState().visits?.some(v=>v.id===p.id&&v.stampedAt))return;
    if(!online){showToast('联机后可保存打卡记录');return;}
    this.send(p.id,true);
  }
  update(visible:boolean,online:boolean,heading:number){
    if(!visible){this.hint.hidden=true;return;}
    if(performance.now()<this.next)return;
    this.next=performance.now()+120;
    const {region,x,z}=this.location(),p=nearestPlace(region,x,z),visits=this.life.getState().visits??[];
    const visit=visits.find(v=>v.id===p?.id);
    if(p&&!visit&&online)this.send(p.id,false);
    const target=places.find(v=>v.id===this.target&&v.region===region);
    const here=p&&Math.hypot(x-p.x,z-p.z)<=p.radius;
    if(target&&here&&target.id===p.id&&visit?.stampedAt){
      this.target='';showToast('已抵达 · '+p.name);this.hint.hidden=true;return;
    }
    let text='',key=false;
    if(p&&here&&!visit?.stampedAt){text=`${p.name} · 打卡`;key=true;}
    else if(target||p&&!visit?.stampedAt){
      const goal=target??p!;
      const dx=goal.x-x,dz=goal.z-z;
      const sector=Math.round((heading-Math.atan2(dx,dz))*4/Math.PI);
      text=`${'↑↗→↘↓↙←↖'[(sector+16)%8]}　${goal.name}　${Math.ceil(Math.hypot(dx,dz))} m`;
    }
    this.hint.hidden=!text;
    if(this.last===text)return;
    this.last=text;this.hint.replaceChildren();
    if(key){const k=document.createElement('kbd');k.textContent='J';this.hint.append(k);}
    this.hint.append(text);
  }
  render(body:HTMLElement,close:()=>void){
    const life=this.life.getState(),visits=life.visits??[],{region,x,z}=this.location();
    const root=document.createElement('div');root.className='travel-log';
    const heading=document.createElement('strong');
    heading.textContent=`${visits.filter(v=>v.stampedAt).length} / ${places.length} 已打卡　·　${visits.length} 已发现`;
    const note=document.createElement('p');note.textContent=`联机到访自动发现，靠近按 J 打卡。每处首次 +${stampXP} 探索经验。`;
    root.append(heading,note);
    for(const route of [...routes].sort((a,b)=>Number(b.region===region)-Number(a.region===region))){
      const local=route.region===region;
      const group=places.filter(p=>p.region===route.region);
      const done=group.filter(p=>visits.some(v=>v.id===p.id&&v.stampedAt)).length;
      const title=document.createElement('div');title.className='phone-section-title';
      title.textContent=`${route.name}　${done}/${group.length}　${done===group.length?'✧ '+route.stamp:local?'选择地点指路':'前往该地区探索'}`;
      root.append(title);
      for(const p of group){
        const visit=visits.find(v=>v.id===p.id);
        const row=document.createElement('button');row.type='button';row.disabled=!local;
        const name=document.createElement('b'),status=document.createElement('span'),desc=document.createElement('small');
        name.textContent=p.name;status.textContent=visit?.stampedAt?'✓ 已打卡':visit?'已发现':'未到访';
        const time=visit?.stampedAt??visit?.discoveredAt;
        desc.textContent=(time?new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):p.hint)+(local?` · ${Math.round(Math.hypot(x-p.x,z-p.z))} m`:'');
        if(this.target===p.id)status.textContent='取消指引';
        row.append(name,status,desc);
        row.onclick=()=>{this.target=this.target===p.id?'':p.id;close();showToast(this.target?'已指向'+p.name+' · 直线方向，注意绕行':'已取消指引');};
        root.append(row);
      }
    }
    body.replaceChildren(root);
  }
}
