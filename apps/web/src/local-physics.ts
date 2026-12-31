import * as T from 'three';
import type { Interactions } from './interactions';
import type { PhysicsPatch } from './physics-patch';

export type Obstacle={x:number;z:number;yaw:number};
export const patches=[
  {region:'cn-hk-mongkok',x:0,z:80,y:-.02,halfX:10,halfZ:16},
  {region:'cn-bj-tsinghua',x:0,z:-26,y:.06,halfX:11,halfZ:12},
];
export type Patch=typeof patches[number];

export class LocalPhysics {
  private patch?:PhysicsPatch;
  private pending=false;
  private retry=0;
  private unregister?:()=>void;
  private wanted?:Patch;
  constructor(private scene:T.Scene,private interactions:Interactions,private player:T.Group,
    private obstacles:(zone:Patch)=>Obstacle[],private forward:()=>T.Vector3,private riding:()=>boolean){}
  private unload(){
    this.unregister?.();this.unregister=undefined;
    this.patch?.dispose();this.patch=undefined;
  }
  select(region:string,active:boolean){
    const pos=this.player.position;
    const zone=patches.find(p=>p.region===region&&Math.hypot(pos.x-p.x,pos.z-p.z)<(this.patch?40:30));
    this.wanted=zone;
    if(this.patch&&this.patch.zone!==zone)this.unload();
    if(this.patch){this.patch.group.visible=active;if(!active)this.patch.release();}
    if(!zone||!active||this.pending||this.patch||performance.now()<this.retry)return;
    this.pending=true;
    void import('./physics-patch').then(async({createPatch})=>{
      const patch=await createPatch(zone,this.obstacles(zone));
      if(this.wanted!==zone){patch.dispose();return;}
      this.patch=patch;this.scene.add(patch.group);
      const ball=patch.ball;
      this.unregister=this.interactions.register({id:'local-ball',region:zone.region,radius:1.85,
        get x(){return ball.position.x+zone.x;},get z(){return ball.position.z+zone.z;},
        label:'踢球',enabled:()=>!patch.carrying&&ball.visible&&patch.group.visible&&!this.riding()&&ball.position.y<1,
        run:()=>patch.kick(this.forward(),this.player.position)});
    }).catch(error=>{this.retry=performance.now()+30000;console.warn('Local physics unavailable',error);})
      .finally(()=>{this.pending=false;});
  }
  get held(){return this.patch?.carrying;}
  get nearby(){return this.patch?.group.visible?this.patch.nearby(this.player.position,this.forward()):undefined;}
  grab(){return this.patch?.group.visible&&this.patch.grab(this.player.position,this.forward());}
  release(toss=false){this.patch?.hands(this.forward(),false);this.patch?.release(toss);}
  shove(){return this.patch?.group.visible&&this.patch.shove(this.player.position,this.forward());}
  step(dt:number,riding:boolean,guard=false){
    this.patch?.hands(this.forward(),guard);
    if(this.patch?.group.visible)this.patch.step(dt,this.player.position,riding);
  }
  resistance(x:number,z:number,dx:number,dz:number){
    return this.patch?.group.visible?this.patch.resistance(x,z,dx,dz):1;
  }
  stats(){return this.patch?.stats()??{pending:this.pending,active:false};}
}
