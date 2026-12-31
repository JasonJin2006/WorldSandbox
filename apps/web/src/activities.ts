import * as T from 'three';
import {campus,capacity,distance,games,raceRoute,treasures,type ActivityCommand,type ActivityEvent,type ActivityKind} from '@worldsandbox/world-schema';
import {showToast} from './ui/components';
import type {WorldNetClient} from './net';

type Position={region:string;x:number;z:number};
export class ActivityBoard {
  private state:ActivityEvent={now:0,open:[]};
  private received=0;
  private body?:HTMLElement;
  private close?:()=>void;
  private selected='';
  private hint=document.getElementById('activityHint')!;
  private marker=new T.Group();
  private last='';
  constructor(private net:WorldNetClient,private location:()=>Position,private id:()=>string,
    private online:()=>boolean,world:T.Scene){
    const ring=new T.Mesh(new T.TorusGeometry(1,.016,5,64),new T.MeshBasicMaterial({color:0xffffed,transparent:true,opacity:.84}));
    ring.rotation.x=Math.PI/2;this.marker.add(ring);this.marker.visible=false;world.add(this.marker);
  }
  private send(msg:ActivityCommand){
    if(!this.online()){showToast('请联机后参加活动');return;}
    this.net.activity(msg);
  }
  disconnect(){this.state={now:0,open:[]};this.selected='';this.marker.visible=false;this.hint.hidden=true;}
  event(e:ActivityEvent){
    const old=this.state.mine;
    this.state=e;this.received=performance.now();
    if(old?.id!==e.mine?.id)this.selected='';
    if(e.notice)showToast(e.notice,1900);
    if(this.body?.querySelector('.activity-board')){
      if(e.mine?.phase==='countdown'&&old?.phase!=='countdown'&&!document.getElementById('phone')!.hidden)this.close?.();
      this.render(this.body,this.close!);
    }
  }
  refresh(){if(this.online())this.send({kind:'list'});}
  render(body:HTMLElement,close:()=>void){
    this.body=body;this.close=close;
    const root=document.createElement('div');root.className='quest-board activity-board';
    const line=(tag:string,value:string)=>{const el=document.createElement(tag);el.textContent=value;root.append(el);return el;};
    const button=(label:string,run:()=>void,primary=false)=>{
      const b=document.createElement('button');b.type='button';b.className=primary?'ui-action':'ui-text';b.textContent=label;b.onclick=run;root.append(b);return b;
    };
    const {mine:a,open}=this.state,region=this.location().region;
    const rules=(kind:ActivityKind)=>kind==='race'?`骑车到${raceRoute(a?.reverse).start.name}集合。2 分钟内依次通过 4 个白圈，先冲线者获胜。中途下车即退赛。`:'2–6 人分头寻宝。5 分钟内找到当地所有线索，到点按 K 收集，全队共享。';
    if(!this.online())line('p','活动需要联机，请连接后再试。');
    else if(!a){
      line('small','同分线 · 当前地区');
      if(!open.length)line('p','还没有人在等候。开一局，让朋友从手机「活动」加入。');
      for(const g of open){
        line('b',`${games[g.kind]} · ${g.people.length}/${capacity[g.kind]}`);
        button(`加入 ${g.people.find(p=>p.id===g.host)?.name} 的局`,()=>this.send({kind:'join',id:g.id}),true);
      }
      button('刷新列表',()=>this.refresh());
      if(!treasures(region).length)line('p','前往清华园、旺角或阿姆斯特丹参加活动。');
      else for(const kind of (region===campus?['race','hunt']:['hunt']) as ActivityKind[]){
        line('small',kind==='race'?'双人竞速':'多人合作');line('h3',games[kind]);line('p',rules(kind));
        button('创建活动',()=>this.send({kind:'create',game:kind}),true);
      }
    }else{
      const me=a.people.find(p=>p.id===this.id()),host=a.host===this.id();
      const result=a.phase==='results',lobby=a.phase==='lobby';
      line('small',result?'本局结果':lobby?'等候室 · '+a.people.length+'/'+capacity[a.kind]:'进行中');
      line('h3',games[a.kind]);line('p',result?a.outcome:rules(a.kind));
      const ranked=[...a.people].sort((x,y)=>y.score-x.score||(x.time??Infinity)-(y.time??Infinity));
      ranked.forEach((p,i)=>{
        const suffix=lobby?(p.ready?'已准备':'待准备'):a.kind==='hunt'?`找到 ${p.score} 处`:p.time!==undefined?`${(p.time/1000).toFixed(2)} 秒`:`${p.score}/4`;
        line('b',`${result?i+1+'. ':''}${p.name}${a.host===p.id?'（房主）':''}　${suffix}`);
      });
      if(lobby){
        button(me?.ready?'取消准备':'准备',()=>this.send({kind:'ready'}),true);
        if(host)button('开始活动',()=>this.send({kind:'start'}),true);
        line('p','全员准备后由房主开始。倒计时开始后不能快旅。');
      }else if(result&&host)button('再来一局',()=>this.send({kind:'again'}),true);
      button('退出活动',()=>this.send({kind:'leave'}));
      if(a.kind==='hunt'&&!lobby){
        line('small','寻宝线索 · 选择一条追踪');
        for(const place of treasures(a.region)){
          if(a.found[place.id])line('p',`✓ ${place.name} · ${a.found[place.id]}`);
          else if(result)line('p','未找到 · '+place.name);
          else button(place.hint,()=>{this.selected=place.id;close();});
        }
      }
    }
    body.replaceChildren(root);
  }
  private treasure(p:Position){
    const a=this.state.mine;
    return treasures(p.region).filter(t=>!a?.found[t.id]).sort((x,y)=>{
      const rank=(t:typeof x)=>distance(t,p)<=t.radius?-2:t.id===this.selected?-1:distance(t,p);
      return rank(x)-rank(y);
    })[0];
  }
  collect(){
    const a=this.state.mine,p=this.location(),t=this.treasure(p);
    if(a?.kind==='hunt'&&a.phase==='playing'&&t&&distance(t,p)<=t.radius)this.send({kind:'collect',id:t.id});
  }
  update(visible:boolean,heading:number,riding:boolean,height:(x:number,z:number)=>number){
    const a=this.state.mine,p=this.location();this.marker.visible=false;this.hint.hidden=true;
    if(!a||!visible||a.region!==p.region||a.phase==='results')return false;
    const me=a.people.find(v=>v.id===this.id());if(!me)return false;
    const now=this.state.now+performance.now()-this.received;
    const seconds=Math.max(0,Math.ceil((a.end-now)/1000));
    const timer=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    const hunt=a.kind==='hunt',lobby=a.phase==='lobby';
    const t=hunt?this.treasure(p):undefined;
    const route=raceRoute(a.reverse);
    const goal=hunt?(lobby?undefined:t):a.phase==='playing'?route.gates[me.score]:route.start;
    let text='';
    if(goal&&!me.time){
      const d=distance(p,goal),sector=Math.round((heading-Math.atan2(goal.x-p.x,goal.z-p.z))*4/Math.PI);
      const direction='↑↗→↘↓↙←↖'[(sector+16)%8];
      this.marker.position.set(goal.x,height(goal.x,goal.z)+.12,goal.z);this.marker.scale.setScalar(goal.radius);this.marker.visible=true;
      text=d<=goal.radius?(hunt?'K 收集宝藏':riding?'已到达':'请骑上自行车'):`${direction} ${hunt?t?.hint:goal.name}　${Math.ceil(d)} m`;
    }
    if(lobby)text=`${games[a.kind]} · ${a.people.filter(v=>v.ready).length}/${a.people.length} 已准备　${text||'P 查看活动'}`;
    else if(a.phase==='countdown')text=`准备出发　${Math.max(1,Math.ceil((a.start-now)/1000))}`;
    else if(me.time!==undefined)text=`已冲线 · ${(me.time/1000).toFixed(2)} 秒　等待同伴 ${timer}`;
    else text=`${timer}　${hunt?Object.keys(a.found).length:me.score}/${hunt?treasures(a.region).length:route.gates.length}　${text}`;
    if(text!==this.last){this.hint.textContent=text;this.last=text;}
    this.hint.hidden=false;return true;
  }
}
