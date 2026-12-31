import { quests, questHere, routes, libraryLetters, type QuestCommand, type QuestReply } from '@worldsandbox/world-schema';
import type { PlayerLifeStore } from './life';
import type { WorldNetClient } from './net';
import { confirmAction,showToast } from './ui/components';

type Location={region:string;x:number;z:number};
const skillName={cycling:'骑行',exploration:'探索',photography:'摄影'};
export class QuestBoard {
  private hint=document.getElementById('questHint')!;
  private pendingUntil=0;
  private last='';
  private tracking=true;
  constructor(private life:PlayerLifeStore,private net:WorldNetClient,private location:()=>Location,private online:()=>boolean){}
  private active(){return this.life.getState().quests?.find(s=>!s.claimed);}
  private send(msg:QuestCommand){
    if(!this.online()){showToast('联机后可更新委托');return;}
    if(performance.now()<this.pendingUntil)return;
    this.pendingUntil=performance.now()+3500;
    if(msg.kind==='accept')this.tracking=true;
    this.net.quest(msg);
  }
  result(reply:QuestReply){
    this.pendingUntil=0;
    if(reply.life)this.life.applyQuest(reply.life);
    showToast(reply.message,2400);
  }
  advance(){
    const state=this.active();if(!state)return;
    const goal=quests.find(q=>q.id===state.id)?.steps[state.step];
    const {region,x,z}=this.location();
    if(!goal||goal.kind==='photo'||!questHere(goal,region,x,z))return;
    if(goal.kind==='quiz'||goal.kind==='letter')return true;
    this.send({id:state.id,kind:'advance',step:state.step});
  }
  update(visible:boolean,heading:number,riding:boolean){
    const state=visible&&this.tracking?this.active():null;
    this.hint.hidden=!state;if(!state)return;
    const quest=quests.find(q=>q.id===state.id);if(!quest){this.hint.hidden=true;return;}
    const g=quest.steps[state.step];
    const {region,x,z}=this.location();
    let text='委托完成 · 手机「委托」领取报酬',key='';
    if(g){
      const p=g.place;
      if(p.region!==region){this.hint.hidden=true;return;}
      if(questHere(g,region,x,z)){
        if(g.kind==='photo'){text='手机相机 · '+g.label;key='P';}
        else if(g.kind==='ride'&&!riding)text='骑车抵达后交付 · 大礼堂东侧有车';
        else{key='T';text=g.label;}
      }else{
        const dx=p.x-x,dz=p.z-z;
        const i=(Math.round((heading-Math.atan2(dx,dz))*4/Math.PI)+16)%8;
        text=`${'↑↗→↘↓↙←↖'[i]} ${p.name}　${Math.ceil(Math.hypot(dx,dz))} m`;
      }
      text+=`　${state.step+1}/${quest.steps.length}`;
    }
    if(this.last===key+text)return;
    this.last=key+text;this.hint.replaceChildren();
    if(key){const k=document.createElement('kbd');k.textContent=key;this.hint.append(k);}
    this.hint.append(text);
  }
  render(body:HTMLElement,close:()=>void){
    const active=this.active(),local=this.location().region;
    const root=document.createElement('div');root.className='quest-board';
    const line=(tag:string,text:string)=>{const el=document.createElement(tag);el.textContent=text;root.append(el);return el;};
    function button(title:string,click:()=>void,primary=false){
      const b=document.createElement('button');b.type='button';b.className=primary?'ui-action':'ui-text';b.textContent=title;b.onclick=click;root.append(b);
    }
    const rank=(id:string,region:string)=>id===active?.id?0:local===region?1:2;
    for(const q of [...quests].sort((a,b)=>rank(a.id,a.steps[0].place.region)-rank(b.id,b.steps[0].place.region))){
      const state=this.life.getState().quests?.find(v=>v.id===q.id),region=q.steps[0].place.region;
      line('small',q.client);line('h3',q.title);
      const goal=state&&q.steps[state.step];
      const {region:here,x,z}=this.location();
      const atGoal=goal&&questHere(goal,here,x,z);
      const choice=(title:string,index:number)=>{
        const b=document.createElement('button');b.type='button';b.className='quest-choice';b.textContent=title;
        b.onclick=()=>this.send({id:q.id,kind:'advance',step:state!.step,choice:index});root.append(b);
      };
      if(atGoal&&goal.question){
        const quiz=q.steps.filter(g=>g.question);
        line('b',`清华学堂 · 第 ${quiz.indexOf(goal)+1} / ${quiz.length} 题`);
        line('p',goal.question.prompt);goal.question.options.forEach(choice);
      }else if(atGoal&&goal.kind==='letter'){
        line('b','老馆前庭 · 留给后来的人');
        line('p','三楼窗边亮着一盏台灯。守夜人把一叠手稿交给你，封面写着：“如果你也曾在期末睡不着。”');
        line('p','选一个结局，纪念品会留在背包里。');
        libraryLetters.forEach((letter,i)=>choice(letter.label,i));
      }else if(state&&state.step===q.steps.length&&q.steps.at(-1)?.kind==='letter'){
        const letter=libraryLetters.find(l=>this.life.getState().inventory.some(item=>item.id===l.item.id));
        if(letter){line('p',letter.outcome);line('b','纪念品 · '+letter.item.name);}
      }else line('p',q.summary);
      line('b',`${q.reward} 生活币　${skillName[q.skill]} +${q.xp} XP`);
      if(state?.claimed){line('p','✓ 已完成 · 报酬已入账');continue;}
      if(state){
        const ready=state.step===q.steps.length;
        q.steps.forEach((objective,i)=>{
          if(objective.question&&q.steps[i-1]?.question)return;
          const questions=objective.question?q.steps.filter(s=>s.question).length:0;
          const done=state.step>=i+(questions||1);
          const progress=questions?` ${Math.max(0,Math.min(questions,state.step-i))}/${questions}`:'';
          line('p',`${done?'✓':i<=state.step?'›':'·'} ${objective.place.name} · ${objective.label}${progress}`);
        });
        if(goal&&!atGoal&&local===region)line('p',goal.place.hint+'，到达后'+(goal.kind==='photo'?'用手机相机留影。':'按 T 互动。'));
        if(ready)button('领取报酬',()=>this.send({id:q.id,step:state.step,kind:'claim'}),true);
        else{
          if(local!==region)line('p','请返回'+routes.find(r=>r.region===region)?.name+'继续');
          button(this.tracking?'隐藏指引':'追踪委托',()=>{this.tracking=!this.tracking;this.render(body,close);});
          button('放弃委托',async()=>{
            if(await confirmAction('放弃「'+q.title+'」？','当前步骤将清空，已保存的照片和足迹不受影响。','放弃委托'))this.send({id:q.id,kind:'cancel',step:state.step});
          });
        }
      }else if(region!==local)line('p','到当地后可接取');
      else if(active)line('p','结清当前委托后可接取');
      else button('接取委托',()=>{this.send({kind:'accept',id:q.id,step:0});if(this.online())close();},true);
    }
    body.replaceChildren(root);
  }
}
