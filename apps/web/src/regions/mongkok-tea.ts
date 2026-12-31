import * as T from 'three';
import { inMart } from './mongkok-mart';
import { TEA, teaLocal, teaTime, canTakeTea } from '@worldsandbox/world-schema';
import { createRealisticHuman, type RealisticHuman } from '../human-rig';
import { LowPolySky, SKY_PALETTES } from '../sky';

const cupBody = new T.Mesh(new T.CylinderGeometry(.062,.044,.17,12),new T.MeshLambertMaterial({color:0xe96a39}));
const lid = new T.Mesh(new T.CylinderGeometry(.065,.065,.024,12),new T.MeshBasicMaterial({color:0xfff2cf}));
lid.position.y=.089;
cupBody.add(lid);
const straw=new T.Mesh(new T.CylinderGeometry(.007,.007,.12,6),new T.MeshBasicMaterial({color:0x55dac6}));
straw.position.set(.02,.15,0);
cupBody.add(straw);
const palm = new T.Vector3();
export function showTea(h:RealisticHuman|undefined|null, held:boolean) {
  if (!h) return;
  let cup=h.group.userData.teaCup as T.Object3D|undefined;
  if (!held) { if(cup) cup.visible=false; return; }
  if (!cup) {
    cup=cupBody.clone(); h.group.add(cup); h.group.userData.teaCup=cup;
  }
  cup.visible=true;
  const hand=h.handForTea();
  if(hand) cup.position.copy(h.group.worldToLocal(hand.getWorldPosition(palm)));
  else cup.position.set(-.33,.94,0);
  cup.position.z+=.075;
}

function panel(text:string, bg:string, ink:string) {
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=160;
  const c=canvas.getContext('2d')!;
  c.fillStyle=bg;c.fillRect(0,0,768,160);c.strokeStyle=ink;c.lineWidth=5;c.strokeRect(9,9,750,142);
  c.fillStyle=ink;c.font='900 91px Microsoft JhengHei, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(text,384,86,710);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  return new T.MeshBasicMaterial({map,toneMapped:false});
}

// No recordings: filtered noise for rain, passing traffic and a short serving bell.
class CornerAudio {
  private ctx?:AudioContext;
  private rain?:GainNode;
  private road?:GainNode;
  muted=false;
  unlock() {
    if(this.muted || !window.AudioContext) return;
    if(!this.ctx) {
      const c=this.ctx=new AudioContext();
      const buf=c.createBuffer(1,c.sampleRate*3,c.sampleRate);
      const data=buf.getChannelData(0);
      for(let i=0;i<data.length;i++) data[i]=Math.random()*2-1;
      const noise=(hz:number)=>{
        const source=c.createBufferSource(), filter=c.createBiquadFilter(), gain=c.createGain();
        source.buffer=buf;source.loop=true;filter.type='bandpass';filter.frequency.value=hz;gain.gain.value=0;
        source.connect(filter).connect(gain).connect(c.destination);source.start();return gain;
      };
      this.rain=noise(2800);this.road=noise(140);
    }
    if(this.ctx.state==='suspended') void this.ctx.resume();
  }
  bell() {
    const c=this.ctx;if(!c||this.muted)return;
    const o=c.createOscillator(),g=c.createGain();o.frequency.value=1180;g.gain.value=.045;
    g.gain.exponentialRampToValueAtTime(.0001,c.currentTime+.45);o.connect(g).connect(c.destination);o.start();o.stop(c.currentTime+.5);
  }
  mix(rain:number,road:number) {
    const c=this.ctx;if(!c)return;
    this.rain!.gain.setTargetAtTime(this.muted?0:rain*.09,c.currentTime,.12);
    this.road!.gain.setTargetAtTime(this.muted?0:road*.13,c.currentTime,.2);
  }
}

export class TeaCorner {
  private stall=new T.Group();
  get soundHint(){return this.audio.muted?'U 开启环境声':'U 环境声静音';}
  private audio=new CornerAudio();
  private light=new T.PointLight(0xffbb69,0,8,1.6);
  private shutter=new T.Group();
  private guests:RealisticHuman[]=[];
  private drops=new Float32Array(850*6);
  private rain=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xc6e6ff,transparent:true,depthWrite:false}));
  private fog=new T.Color(0x414960);
  private glow=new T.MeshBasicMaterial({color:0xffdda1});
  private active=false;
  private held=false;
  night=0;

  private under=false;
  private timeLabel='';
  constructor(parent:T.Group) {
    const g=this.stall;parent.add(g,this.rain);g.name=TEA.id;g.position.set(TEA.x,.14,TEA.z);g.rotation.y=TEA.yaw;
    const box=(x:number,y:number,z:number,w:number,h:number,d:number,m:number|T.Material,root:T.Object3D=g)=>{
      const b=new T.Mesh(new T.BoxGeometry(w,h,d),typeof m==='number'?new T.MeshLambertMaterial({color:m}):m);
      b.position.set(x,y,z);root.add(b);return b;
    };
    const jade=0x11605a;
    box(0,1.36,.055,4.9,2.75,.15,jade);
    box(0,1.55,.15,4.52,1.65,.06,this.glow);
    for(const x of [-2.27,-.72,.72,2.27])box(x,1.4,.21,.09,2.6,.1,0x452e27);
    box(0,.52,.16,4.65,1,.14,jade);box(0,1.05,.23,4.7,.09,.31,0xbf7140);
    box(0,2.82,1.21,5.1,.14,2.54,jade);
    box(0,2.62,2.42,5.12,.29,.1,0xc33b28);
    box(0,2.46,2.42,5.12,.05,.12,this.glow);
    box(0,3.38,.26,4.95,1.06,.2,panel('雨 記  ·  茶 檔','#ab281b','#fff4bf'));
    box(-1.46,1.85,.24,1.48,.35,.04,panel('凍奶茶  •  免費','#004641','#fff9d2'));
    for(let i=0;i<4;i++){const c=cupBody.clone();c.position.set(-1.9+i*.22,1.19,.28);g.add(c);}
    g.add(this.shutter);box(0,1.38,.39,4.82,2.7,.05,0x455356,this.shutter);
    box(0,1.68,.43,1.7,.39,.05,panel('休 息 中','#263732','#fff1cc'),this.shutter);
    this.light.position.set(0,2.32,1.4);g.add(this.light);
    this.rain.geometry.setAttribute('position',new T.BufferAttribute(this.drops,3).setUsage(T.DynamicDrawUsage));
    this.rain.frustumCulled=false;
    // Camera-relative rain is visual only, never a wall or a pick target (even when hidden).
    this.rain.raycast = () => {};
    for(const event of ['keydown','pointerdown'])window.addEventListener(event,()=>{if(this.active)this.audio.unlock()});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.audio.mix(0,0)});
  }
  private started=false;
  private visitors(rain:number,dt:number) {
    if(!this.started){
      this.started=true;
      for(const [i,side] of [-1,1].entries())void createRealisticHuman('man_casual',i?'#b45332':'#29768d',i).then(h=>{
        this.guests[i]=h;this.stall.add(h.group);h.group.position.set(side*4,0,1.9);
      });
    }
    this.guests.forEach((h,i)=>{
      const side=i?1:-1,p=h.group.position;
      const diff=side*(rain>.08?2.04:4)-p.x;
      const walk=Math.abs(diff)>.03;
      if(walk)p.x+=Math.sign(diff)*Math.min(Math.abs(diff),dt*1.12);
      h.group.rotation.y=walk?Math.sign(diff)*Math.PI/2:-side*.75;
      h.update(dt,walk?'walk':'idle',walk?1.12:0);
    });
  }
  setHeld(value:boolean) {
    if(value&&!this.held&&this.active){this.audio.bell();}
    this.held=value;
  }
  get hasCup(){return this.held;}
  photoLabel(pos:T.Vector3){return this.active&&Math.hypot(pos.x-TEA.x,pos.z-TEA.z)<10?`旺角 · 雨記茶檔 · ${this.timeLabel}`:'';}
  key(code:string,pos:T.Vector3,ms:number,request:(take:boolean)=>void) {
    if(!this.active)return;
    if(code==='KeyU'){this.audio.muted=!this.audio.muted;this.audio.unlock();}
    if(code==='KeyG'&&(this.held||canTakeTea(pos.x,pos.z,ms)))request(!this.held);
  }
  leave(){
    if(!this.active)return;
    this.active=false;this.rain.visible=false;this.audio.mix(0,0);
  }
  update(ms:number,dt:number,pos:T.Vector3,cam:T.Camera,street:boolean,sky:LowPolySky,scene:T.Scene,sun:T.DirectionalLight,hemi:T.HemisphereLight,umbrella=false){
    this.active=true;
    const {night,rain,open}=teaTime(ms),day=SKY_PALETTES.mongkok;
    this.night=night;
    sky.setDusk(night);sun.intensity=day.sunIntensity*(1-.93*night);hemi.intensity=day.hemiIntensity*(1-.32*night);
    scene.environmentIntensity=day.envIntensity*(1-.74*night);scene.fog?.color.set(day.fog).lerp(this.fog,night);
    this.shutter.visible=!open;this.light.intensity=open?2+night*15:0;
    this.glow.color.set(0xffdb94).multiplyScalar(open ? .55+night : .12);
    const {u,v}=teaLocal(pos.x,pos.z),dist=Math.hypot(u,v);
    this.under=Math.abs(u)<2.55&&v>0&&v<2.5;
    if(street&&dist<55)this.visitors(rain,dt);
    const inside=inMart(pos.x,pos.z);
    const audible=street&&!document.hidden;
    this.audio.mix(audible?rain*(inside ? .07 : this.under ? .24 : umbrella ? .44 : 1):0,audible&&!inside?(1+Math.sin(ms*.0012)*.35)/(1+Math.abs(v-5)*.26):0);
    this.rain.visible=street&&rain>0;
    if(this.rain.visible){
      const a=this.drops;this.rain.position.copy(cam.position);this.rain.material.opacity=.42*rain;
      for(let j=0;j<a.length;j+=6){
        const x=((j*7.7137)%26)-13,z=((j*5.3769)%26)-13;
        let y=10-((ms*.012+j*3.271)%20);
        if(dist<25){const local=teaLocal(cam.position.x+x,cam.position.z+z);if(Math.abs(local.u)<2.6&&local.v>0&&local.v<2.55&&cam.position.y+y<3.3)y=-100;}
        if(umbrella&&cam.position.y+y<pos.y+2.35&&Math.hypot(cam.position.x+x-pos.x,cam.position.z+z-pos.z)<.88)y=-100;
        if(inMart(cam.position.x+x,cam.position.z+z)&&cam.position.y+y<4.25)y=-100;
        a[j]=x;a[j+1]=y;a[j+2]=z;a[j+3]=x+.03;a[j+4]=y-.33;a[j+5]=z;
      }
      this.rain.geometry.attributes.position.needsUpdate=true;
    }
    this.timeLabel=rain>.1?'雨夜':night>.65?'夜晚':'黄昏';

  }
}
