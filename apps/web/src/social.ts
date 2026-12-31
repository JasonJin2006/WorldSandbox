import { gestures,isGesture,paired,type EntitySnapshot,type Gesture,type PairAction,type SocialNotice,type SocialRequest } from '@worldsandbox/world-schema';
import { showToast } from './ui/components';

type Partner={id:string;name:string};
export class SocialMenu {
  private dialog=document.querySelector<HTMLDialogElement>('#gestureMenu')!;
  private invite=document.getElementById('gestureInvite')!;
  private offer?:Extract<SocialNotice,{invite:string}>;
  private action?:Gesture;
  private start=0;
  private end=0;
  private stoppedAt=-1;
  constructor(private send:(msg:SocialRequest)=>void,private clock:()=>number,
    private online:()=>boolean,private prepare:()=>void){
    const list=document.getElementById('gestureList')!;
    for(const action of Object.keys(gestures) as Gesture[]){
      const b=document.createElement('button');b.type='button';b.textContent=gestures[action][0];
      b.onclick=()=>{this.dialog.close();this.play(action);};list.append(b);
    }
    document.getElementById('stopGesture')!.onclick=()=>{this.stop();this.dialog.close();};
    this.dialog.addEventListener('keydown',e=>{if(e.code==='KeyQ'&&!e.repeat){this.dialog.close();e.stopPropagation();}});
    document.getElementById('acceptGesture')!.onclick=()=>this.reply(true);
    document.getElementById('declineGesture')!.onclick=()=>this.reply(false);
  }
  get open(){return this.dialog.open;}
  show(partner?:Partner){
    const group=document.getElementById('gesturePair')!;group.replaceChildren();
    const title=document.getElementById('gesturePartner')!;
    title.textContent=partner?'邀请 '+partner.name:'靠近 6 米内的旅人即可邀请互动';
    if(partner)for(const action of Object.keys(paired) as PairAction[]){
      const b=document.createElement('button');b.textContent=paired[action];b.type='button';
      b.onclick=()=>{this.dialog.close();this.send({kind:'invite',target:partner.id,action});};group.append(b);
    }
    let hint=this.dialog.querySelector<HTMLElement>('#handHelp');
    if(!hint){
      hint=document.createElement('p');hint.id='handHelp';hint.style.fontSize='var(--small)';
      hint.textContent='R 拾放　L 轻推或轻抛　按住 I 防守';
      this.dialog.append(hint);
    }
    this.dialog.showModal();
  }
  play(action:Gesture){
    this.prepare();
    if(this.online())this.send({kind:'play',action});
    else {this.action=action;this.start=this.clock();this.end=this.start+gestures[action][1]*1000;}
  }
  stop(){
    this.stoppedAt=this.start;this.action=undefined;
    if(this.online())this.send({kind:'stop'});
  }
  sync(snap:EntitySnapshot|undefined,turn:(yaw:number)=>void){
    if(!snap)return;
    if(!isGesture(snap.gesture)){this.action=undefined;return;}
    if(!snap.gestureAt||snap.gestureAt<=this.stoppedAt)return;
    if(this.start!==snap.gestureAt)turn(snap.yaw);
    this.action=snap.gesture;this.start=snap.gestureAt;this.end=snap.gestureEnd??0;
  }
  notice(n:SocialNotice){
    if('message' in n){if(n.message==='互动邀请已取消')this.offer=undefined;showToast(n.message);return;}
    this.offer=n;
    document.getElementById('gestureFrom')!.textContent=`${n.name} 邀请你${paired[n.action]}`;
  }
  disconnect(){this.action=undefined;this.offer=undefined;this.stoppedAt=-1;}
  reply(accept:boolean){
    if(!this.offer||this.invite.hidden)return false;
    if(accept)this.prepare();
    this.send({kind:'reply',invite:this.offer.invite,accept});
    this.offer=undefined;this.invite.hidden=true;return true;
  }
  update(visible:boolean,moving:boolean){
    const now=this.clock();
    if(this.offer&&now>=this.offer.until)this.offer=undefined;
    this.invite.hidden=!visible||!this.offer;
    if(now>=this.end)this.action=undefined;
    if(this.action&&moving)this.stop();
    return this.action;
  }
  get elapsed(){return (this.clock()-this.start)/1000;}
  get current(){return this.action;}
}
