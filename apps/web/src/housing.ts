import * as T from 'three';
import { clampHeightScale, fittings,residences,validLayout,overlaps,type Furniture,type HomeEvent,type HomeCommand,type Home,type Resident,type EntitySnapshot } from '@worldsandbox/world-schema';
import {createRealisticHuman,ALL_HUMAN_VARIANTS,type RealisticHuman} from './human-rig';
import {confirmAction,showToast} from './ui/components';
import {roomShell,makeFurniture} from './home-scene';
import type {PlayerLifeStore} from './life';

const el=(id:string)=>document.getElementById(id)!;
const text=(tag:string,value:string)=>{const node=document.createElement(tag);node.textContent=value;return node;};
function button(parent:HTMLElement,label:string,action:()=>void,primary=false){
  const node=document.createElement('button');node.type='button';node.className=primary?'ui-action':'ui-text';node.textContent=label;node.onclick=action;parent.append(node);return node;
}
type Avatar={data:Resident;key:string;human?:RealisticHuman};
export class Housing {
  preferred='';
  private scene=new T.Scene();
  private room=new T.Group();
  private furniture=new T.Group();
  private cam=new T.OrthographicCamera(-6,6,5,-5,.1,100);
  private avatars=new Map<string,Avatar>();
  private friends=new Map<string,EntitySnapshot>();
  private offer?:Extract<HomeEvent,{kind:'offer'}>;
  private home?:Home;
  private owner='';
  private selected=0;
  private editing=false;
  private draft:Furniture[]=[];
  private highlight?:T.BoxHelper;
  private lastMove=0;
  private moved=false;
  private held=new Set<string>();
  private panel=el('housePanel');
  private controls=el('houseControls');
  private status=el('houseStatus');
  get active(){return !!this.home;}
  constructor(private life:PlayerLifeStore,private id:()=>string,private send:(m:HomeCommand)=>void,
    private connected:()=>boolean,private enter:()=>void,private exit:()=>void){
    this.scene.background=new T.Color('#c5c8c6');
    const sun=new T.DirectionalLight('#fff2df',2.2);sun.position.set(4,8,5);
    this.scene.add(this.room,this.furniture,sun,new T.HemisphereLight('#fff8e9','#d7bfa7',1.87));
    this.cam.position.set(3.5,9,12);this.cam.lookAt(0,.9,0);
    window.addEventListener('keydown',e=>{
      if(!this.active)return;
      e.stopImmediatePropagation();
      if(document.querySelector('dialog[open]'))return;
      if(e.code==='Escape'&&!e.repeat){this.editing?this.cancel():this.leave();return;}
      if(e.code==='Tab'||e.code==='Enter'||e.code==='Space')return;
      if(!['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowRight','ArrowLeft','KeyR'].includes(e.code))return;
      e.preventDefault();this.held.add(e.code);
      if(this.editing)this.adjust(e.code);
    },true);
    window.addEventListener('keyup',e=>this.held.delete(e.code));
    window.addEventListener('blur',()=>this.held.clear());
    el('app').addEventListener('pointerdown',e=>{
      if(!this.editing||!this.active)return;
      const ray=new T.Raycaster();ray.setFromCamera(new T.Vector2(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight),this.cam);
      const hit=ray.intersectObjects(this.furniture.children,false)[0];
      if(hit){this.selected=this.furniture.children.indexOf(hit.object);this.focus();this.tools();return;}
      const p=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3());
      if(p)this.place(Math.round(p.x*4)/4,Math.round(p.z*4)/4);
    });
  }
  players(players:Map<string,EntitySnapshot>){this.friends=players;}
  private request(msg:HomeCommand){if(!this.connected()){showToast('请联机后使用家园');return;}this.send(msg);}
  render(body:HTMLElement){
    const root=document.createElement('div');root.className='house-list';body.replaceChildren(root);
    if(this.offer&&this.offer.until>Date.now()){
      const code=this.offer.code;
      root.append(text('b',this.offer.name+' 邀请你做客'));
      for(const accept of [true,false])button(root,accept?'接受邀请':'婉拒',()=>{
        this.request({kind:'reply',code,accept});this.offer=undefined;this.render(body);
      },accept);
    }
    const home=this.life.getState().home;
    if(home){
      const place=residences.find(r=>r.id===home.unit)!;
      root.append(text('p',place.area),text('h3',place.name),text('p',`${home.items.length} 件家具 · 私人住宅`));
      button(root,'回家',()=>this.request({kind:'enter'}),true);
      root.append(text('p','回家不消耗生活币。离家后回到出发位置。'));return;
    }
    root.append(text('h3','选择第一套住宅'),text('p','使用住所券免费入住一套私人住宅。地点为虚构住所，不占用公共楼宇。当前版本暂不支持搬家。'));
    for(const place of [...residences].sort((a,b)=>Number(b.id===this.preferred)-Number(a.id===this.preferred))){
      root.append(text('small',place.area),text('b',place.name),text('p',place.style));
      button(root,'选择此处',async()=>{
        if(await confirmAction('入住「'+place.name+'」？','使用初始住所兑换券。首版暂不支持搬家，其他玩家仍可选择同一地址。','确认入住'))this.request({kind:'claim',unit:place.id});
      },true);
    }
  }
  event(e:HomeEvent){
    if(e.kind==='offer'){
      this.offer=e;showToast(e.name+' 邀请你做客 · 60 秒内打开手机「家园」',5000);
      if(!el('phone').hidden&&el('phoneSubTitle').textContent==='家园')this.render(el('phoneSubBody'));
      return;
    }
    if(e.kind==='notice'){if(this.active)this.status.textContent=e.message;else showToast(e.message);return;}
    if(e.kind==='owned'){this.life.updateHome(e.home);showToast('入住成功 · 在家园中选择回家');return;}
    if(e.kind==='left'){this.disconnect();showToast(e.message);return;}
    if(e.kind==='move'){const a=this.avatars.get(e.person.id);if(a)Object.assign(a.data,e.person);return;}
    if(e.kind!=='room')return;
    const initial=!this.active;
    if(initial){
      this.enter();this.offer=undefined;this.owner=e.owner;this.panel.hidden=false;
      document.body.classList.add('at-home');this.room.add(roomShell(e.home.unit));
    }
    const changed=this.home?.revision!==e.home.revision;
    this.home=e.home;
    if(changed){
      this.editing=false;this.draft=e.home.items.map(f=>({...f}));this.drawFurniture();
      if(e.owner===this.id())this.life.updateHome(e.home);
    }
    for(const [id,a] of this.avatars)if(!e.people.some(p=>p.id===id)){
      a.human?.group.removeFromParent();this.avatars.delete(id);
    }
    for(const p of e.people){
      const {variant:raw,tint,bottomTint,skinTone,hairColor,hairStyle,browStyle}=p;
      const variant=ALL_HUMAN_VARIANTS.find(v=>v===raw)??'man_casual';
      const look={tint,bottomTint,skinTone,hairColor,hairStyle,browStyle};
      const key=JSON.stringify([variant,look]);
      const prev=this.avatars.get(p.id);
      if(prev){
        // Appearance notifications must not rewind locally predicted movement.
        Object.assign(prev.data,{...look,variant,name:p.name,heightScale:p.heightScale});
        if(prev.key===key){prev.human?.group.scale.setScalar(clampHeightScale(p.heightScale));continue;}
      }
      const a:Avatar={data:prev?.data??p,key,human:prev?.human};this.avatars.set(p.id,a);
      void createRealisticHuman(variant,look).then(h=>{
        if(this.avatars.get(p.id)!==a)return;
        a.human?.group.removeFromParent();
        a.human=h;h.group.position.set(a.data.x,.04,a.data.z);h.group.rotation.y=a.data.yaw;
        h.group.scale.setScalar(clampHeightScale(a.data.heightScale));this.scene.add(h.group);
      });
    }
    this.tools();
  }
  private empty(g:T.Group){g.traverse(o=>{if(o instanceof T.Mesh)o.geometry.dispose();});g.clear();}
  disconnect(){
    this.offer=undefined;if(!this.active)return;
    this.home=undefined;this.editing=false;this.held.clear();this.panel.hidden=true;
    document.body.classList.remove('at-home');
    this.focus();this.empty(this.room);this.empty(this.furniture);
    for(const a of this.avatars.values())a.human?.group.removeFromParent();
    this.avatars.clear();this.exit();
  }
  private drawFurniture(){
    this.empty(this.furniture);
    for(const f of this.draft)this.furniture.add(makeFurniture(f,this.home!.unit));
    this.focus();
  }
  private focus(){
    this.highlight?.removeFromParent();this.highlight?.dispose();this.highlight=undefined;
    const obj=this.furniture.children[this.selected];
    if(this.editing&&obj){this.highlight=new T.BoxHelper(obj,0xffffff);this.scene.add(this.highlight);}
  }
  private allowed(items:Furniture[]){
    return validLayout(items)&&!items.some(f=>[...this.avatars.values()].some(a=>overlaps(f,a.data.x,a.data.z,.25,.25)));
  }
  private place(x:number,z:number,turn=this.draft[this.selected]?.turn){
    const f=this.draft[this.selected];if(!f)return;
    const next={...f,x,z,turn};
    if(!this.allowed(this.draft.map((a,i)=>i===this.selected?next:a))){this.status.textContent='请避开人物、家具、墙体和玄关';return;}
    this.draft[this.selected]=next;
    const obj=this.furniture.children[this.selected];obj.position.set(x,.03,z);obj.rotation.y=turn*Math.PI/2;
    this.highlight?.update();this.status.textContent='位置已调整 · 保存后生效';
  }
  private adjust(code:string){
    const f=this.draft[this.selected];if(!f)return;
    const delta:Record<string,number[]>={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],KeyR:[0,0]};
    const d=delta[code];if(d)this.place(f.x+d[0]/4,f.z+d[1]/4,(f.turn+Number(code==='KeyR'))%4);
  }
  private cancel(){this.editing=false;this.draft=this.home!.items.map(f=>({...f}));this.drawFurniture();this.tools();}
  private leave(){this.request({kind:'leave'});}
  private tools(){
    const own=this.owner===this.id(),place=residences.find(v=>v.id===this.home!.unit)!;
    el('houseTitle').textContent=place.name;
    el('houseArea').textContent=place.area+'　'+(own?'我的家':this.avatars.get(this.owner)?.data.name+' 的家');
    const bar=this.controls;bar.replaceChildren();
    const act=(title:string,run:()=>void,main=false)=>button(bar,title,run,main);
    if(this.editing){
      this.status.textContent='点选家具和地板 · 方向键微调 · R 旋转';
      const selected=this.draft[this.selected];
      if(selected){
        act(fittings[selected.kind][0]+' ↻',()=>this.adjust('KeyR'));
        act('收起',()=>{this.draft.splice(this.selected,1);this.selected=0;this.drawFurniture();this.tools();});
      }
      const list=document.createElement('select');list.setAttribute('aria-label','添加家具');
      list.add(new Option('＋ 家具',''));
      for(const [id,[name]] of Object.entries(fittings))list.add(new Option(name,id));
      list.onchange=()=>{
        if(!list.value)return;
        for(let z=-3;z<=3;z+=.5)for(let x=-4;x<=4;x+=.5){
          const item={kind:list.value as Furniture['kind'],x,z,turn:0};
          if(!this.allowed([...this.draft,item]))continue;
          this.selected=this.draft.push(item)-1;this.drawFurniture();this.tools();return;
        }
        this.status.textContent='没有可用空间，最多布置 24 件';list.value='';
      };bar.append(list);
      act('取消',()=>this.cancel());act('保存布置',()=>this.request({kind:'save',items:this.draft,revision:this.home!.revision}),true);
      return;
    }
    this.status.textContent='WASD 走动 · Esc 离开　'+[...this.avatars.values()].map(a=>a.data.name).join('、');
    if(own){
      act('布置',()=>{this.held.clear();this.editing=true;this.selected=0;this.focus();this.tools();},true);
      act('邀请做客',()=>{
        bar.replaceChildren();let n=0;
        for(const [target,p] of this.friends)if(target!==this.id()&&p.connected){
          n++;act(p.displayName,()=>{this.request({kind:'invite',target});this.tools();});
        }
        this.status.textContent=n?'选择同分线旅人':'暂无可邀请的同分线旅人';act('返回',()=>this.tools());
      });
      for(const [target,a] of this.avatars)if(target!==this.id())act('送别 '+a.data.name,()=>this.request({kind:'remove',target}));
    }
    act('离开住宅',()=>this.leave());
  }
  frame(renderer:T.WebGLRenderer,dt:number,now:number){
    const aspect=innerWidth/innerHeight,half=Math.max(5.7,5.85/aspect);
    this.cam.left=-half*aspect;this.cam.right=half*aspect;this.cam.top=half;this.cam.bottom=-half;this.cam.updateProjectionMatrix();
    for(const [id,a] of this.avatars){
      const p=a.data,h=a.human;
      if(id===this.id()&&!this.editing){
        const dx=Number(this.held.has('KeyD'))-Number(this.held.has('KeyA')),dz=Number(this.held.has('KeyS'))-Number(this.held.has('KeyW'));
        const step=dt*2.6/(Math.hypot(dx,dz)||1);
        const ok=(x:number,z:number)=>Math.abs(x)<=4.21&&Math.abs(z)<=3.21&&!this.home!.items.some(f=>overlaps(f,x,z,.26,.26));
        if(dx||dz){
          if(ok(p.x+dx*step,p.z))p.x+=dx*step;
          if(ok(p.x,p.z+dz*step))p.z+=dz*step;
          p.yaw=Math.atan2(dx,dz);this.moved=true;
        }
        if(this.moved&&now-this.lastMove>90){this.lastMove=now;this.moved=false;this.send({kind:'move',x:p.x,z:p.z,yaw:p.yaw});}
      }
      if(!h)continue;
      const q=h.group.position,speed=Math.hypot(p.x-q.x,p.z-q.z);
      q.lerp(new T.Vector3(p.x,.04,p.z),id===this.id()?1:Math.min(1,dt*15));h.group.rotation.y=p.yaw;
      h.update(dt,speed>.002?'walk':'idle',2.6);
    }
    renderer.render(this.scene,this.cam);
  }
}
