import R from '@dimforge/rapier3d-compat';
import * as T from 'three';
import type {Obstacle,Patch} from './local-physics';
const ready=R.init();
const tick=1/60;
type Kind='ball'|'box'|'bottle';
type Prop={kind:Kind;body:R.RigidBody;model:T.Group;spawn:T.Vector3};
export async function createPatch(zone:Patch,obstacles:Obstacle[]){
  await ready;return new PhysicsPatch(zone,obstacles);
}
function propModel(kind:Kind){
  const root=new T.Group();
  function part(geometry:T.BufferGeometry,color:number,x=0,y=0,z=0){
    const mesh=new T.Mesh(geometry,new T.MeshLambertMaterial({color}));
    mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;mesh.raycast=()=>{};root.add(mesh);return mesh;
  }
  if(kind==='ball'){
    part(new T.SphereGeometry(.139,24,16),0xdd6225);
    for(const [x,y] of [[0,0],[Math.PI/2,0],[0,Math.PI/2]])part(new T.TorusGeometry(.139,.0035,5,32),0x412821).rotation.set(x,y,0);
    for(const side of [-1,1])part(new T.TorusGeometry(.113,.003,5,28),0x412821,0,0,side*.082);
  }else if(kind==='box'){
    part(new T.BoxGeometry(.64,.51,.54),0xb77b47);
    part(new T.BoxGeometry(.098,.515,.545),0xe2b77a);
    for(const side of [-1,1]){
      part(new T.BoxGeometry(.155,.105,.005),0xf8edce,-.175,.086,side*.272);
      for(let i=0;i<6;i++)part(new T.BoxGeometry(i%2 ? .007 : .012,.055,.006),0x4a3624,-.22+i*.017,.088,side*.276);
    }
  }else{
    part(new T.CylinderGeometry(.064,.066,.23,10),0x69a79e);
    part(new T.CylinderGeometry(.03,.064,.07,10),0x93beb2,0,.15);
    part(new T.CylinderGeometry(.03,.03,.044,10),0xe7613b,0,.207);
    part(new T.CylinderGeometry(.067,.067,.092,10),0xf4e8ba,0,-.014);
  }
  return root;
}
export class PhysicsPatch {
  readonly group=new T.Group();
  private world=new R.World({x:0,y:-9.81,z:0});
  private actor:R.RigidBody;
  private capsule:R.Collider;
  private props:Prop[]=[];
  private accumulator=0;
  private held?:Prop;
  private facing=new T.Vector3(0,0,1);
  private guard=false;
  private anchor=new T.Vector3();
  private carryVelocity=new T.Vector3();
  private initialized=false;
  private riding=false;
  private cost=0;
  private steps=0;
  private lastKick=-Infinity;
  private resets=0;
  private target=new T.Vector3();
  get ball(){return this.props[0].model;}
  constructor(readonly zone:Patch,obstacles:Obstacle[]){
    this.group.position.set(zone.x,zone.y,zone.z);
    this.world.timestep=tick;
    this.world.createCollider(R.ColliderDesc.cuboid(zone.halfX,.1,zone.halfZ).setTranslation(0,-.1,0).setFriction(.8));
    for(const q of obstacles){
      this.world.createCollider(R.ColliderDesc.cuboid(1.01,1.25,.38).setTranslation(q.x-zone.x,1.25,q.z-zone.z)
        .setRotation({x:0,y:Math.sin(q.yaw/2),z:0,w:Math.cos(q.yaw/2)}));
    }
    this.actor=this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0,5,0));
    this.capsule=this.world.createCollider(R.ColliderDesc.capsule(.49,.37).setFriction(.35),this.actor);
    const add=(kind:Kind,x:number,y:number,z:number)=>{
      const spawn=new T.Vector3(x,y,z),model=propModel(kind);
      const body=this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x,y,z).setCanSleep(true)
        .setCcdEnabled(true).setLinearDamping(kind==='ball'? .42 : .68).setAngularDamping(kind==='box'?1.3:.83));
      const shape=kind==='ball'?R.ColliderDesc.ball(.14).setMass(.61).setRestitution(.79):
        kind==='box'?R.ColliderDesc.cuboid(.32,.255,.27).setMass(4.6).setRestitution(.08):
        R.ColliderDesc.cylinder(.116,.066).setMass(.22).setRestitution(.2);
      this.world.createCollider(shape.setFriction(kind==='box'? .72 : .47).setRestitutionCombineRule(R.CoefficientCombineRule.Max),body);
      if(kind==='bottle')this.world.createCollider(R.ColliderDesc.cylinder(.055,.031).setTranslation(0,.17,0).setMass(.025),body);
      model.position.copy(spawn);this.group.add(model);this.props.push({kind,body,model,spawn});
    };
    const market=zone.region==='cn-hk-mongkok';
    const x=market?4.15:3.6,z=market?4:-4;
    add('ball',market ? .62 : 0,1.05,market ? 1.69 : -3.2);
    add('box',x,.26,z);add('box',x-.68,.26,z);add('box',x-.27,.79,z);
    add('bottle',x-.32,1.19,z);add('bottle',x-1.36,.12,z*.75);
  }
  get carrying(){return this.held?.kind;}
  private candidate(player:T.Vector3,forward:T.Vector3){
    const p=player.clone().sub(this.group.position);
    const dir=new T.Vector3(forward.x,0,forward.z).normalize();
    let best:Prop|undefined,score=Infinity;
    for(const prop of this.props){
      if(!prop.model.visible||!prop.body.isEnabled())continue;
      const q=prop.model.position,d=Math.hypot(q.x-p.x,q.z-p.z);
      const dot=((q.x-p.x)*dir.x+(q.z-p.z)*dir.z)/Math.max(.01,d);
      if(d>1.95||dot<.28||q.y-p.y>1.8)continue;
      const delta=q.clone().sub(p);delta.y-=1.16;
      const ray=new R.Ray({x:p.x,y:p.y+1.16,z:p.z},delta);
      const hit=this.world.castRay(ray,1,true,undefined,undefined,undefined,this.actor);
      if(hit&&hit.collider.parent()?.handle!==prop.body.handle)continue;
      const priority=d+.8*(1-dot);
      if(priority<score){score=priority;best=prop;}
    }
    return best;
  }
  nearby(player:T.Vector3,forward:T.Vector3){return this.candidate(player,forward)?.kind;}
  grab(player:T.Vector3,forward:T.Vector3){
    if(this.held||this.riding)return false;
    const prop=this.candidate(player,forward);if(!prop)return false;
    this.held=prop;prop.body.wakeUp();return true;
  }
  release(throwing=false){
    const prop=this.held;if(!prop)return;
    this.held=undefined;
    const speed=throwing?(prop.kind==='box'?3.3:5.7):0;
    prop.body.setLinvel({x:this.facing.x*speed,y:throwing?2.45:0,z:this.facing.z*speed},true);
    prop.body.setAngvel({x:this.facing.z*speed,y:0,z:-this.facing.x*speed},true);
  }
  hands(forward:T.Vector3,guard:boolean){
    if(Math.hypot(forward.x,forward.z)>.1)this.facing.set(forward.x,0,forward.z).normalize();
    this.guard=guard&&!this.held;
  }
  shove(player:T.Vector3,forward:T.Vector3){
    const prop=this.candidate(player,forward);if(!prop)return false;
    const f=forward.clone().setY(0).normalize(),power=prop.kind==='box'?2.7:4.1;
    prop.body.setLinvel({x:f.x*power,y:.4,z:f.z*power},true);return true;
  }
  private manipulate(t:T.Vector3,count:number){
    const f=this.facing;
    if(this.held){
      const {body,kind}=this.held,q=body.translation();
      const a=this.anchor.copy(t).addScaledVector(f,kind==='box' ? .81 : .65);a.y+=.26;
      if(Math.abs(a.x)>this.zone.halfX-.5||Math.abs(a.z)>this.zone.halfZ-.5||a.distanceTo(q)>2.45){this.release();return;}
      // A damped grip, not a teleport: the dynamic shape still collides with stalls and props.
      const v=this.anchor.sub(q).multiplyScalar(12).clampLength(0,5.5);
      this.carryVelocity.copy(t).sub(this.actor.translation()).multiplyScalar(1/(tick*count)).clampLength(0,11);
      v.add(this.carryVelocity).clampLength(0,13);v.y+=.16;
      body.setLinvel(v,true);
      body.setAngvel({x:0,y:0,z:0},true);
      const rot=body.rotation();
      const target=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.atan2(f.x,f.z));
      body.setRotation(new T.Quaternion(rot.x,rot.y,rot.z,rot.w).slerp(target,.17),true);
    }else if(this.guard){
      for(const {body} of this.props){
        if(!body.isEnabled()||body.isSleeping())continue;
        const q=body.translation(),x=q.x-t.x,z=q.z-t.z,d=Math.hypot(x,z),v=body.linvel();
        if(d>1.18||q.y>t.y+1||x*f.x+z*f.z<.55*d||v.x*f.x+v.z*f.z>-.8)continue;
        body.setLinvel({x:f.x*1.4,y:Math.min(v.y,.45),z:f.z*1.4},true);
      }
    }
  }
  kick(direction:T.Vector3,player:T.Vector3){
    const now=performance.now(),p=this.ball.position;
    if(this.held||now-this.lastKick<350||Math.hypot(p.x+this.zone.x-player.x,p.z+this.zone.z-player.z)>1.85||p.y>1)return;
    const f=new T.Vector3(direction.x,0,direction.z).normalize();if(!f.lengthSq())return;
    this.lastKick=now;const b=this.props[0].body;
    b.setLinvel({x:f.x*6.7,y:3.85,z:f.z*6.7},true);b.setAngvel({x:f.z*14,y:1,z:-f.x*14},true);
  }
  resistance(x:number,z:number,dx:number,dz:number){
    if(!this.initialized)return 1;
    for(const {body,kind} of this.props){
      if(body===this.held?.body||kind!=='box'||!body.isEnabled())continue;
      const p=body.translation(),u=p.x+this.zone.x-x,v=p.z+this.zone.z-z;
      if(p.y>1.9||u*dx+v*dz<=0||Math.hypot(u,v)>1.2)continue;
      if(this.capsule.contactCollider(body.collider(0),.12))return .42;
    }
    return 1;
  }
  step(dt:number,pos:T.Vector3,riding:boolean){
    const start=performance.now(),t=this.target.copy(pos).sub(this.group.position);t.y+=.87;
    if(riding)this.release();
    const moved=t.distanceTo(this.actor.translation());
    if(this.initialized&&moved<.0001&&this.riding===riding&&this.props.every(v=>v.model.visible&&v.body.isSleeping())){
      this.accumulator=0;return;
    }
    if(!this.initialized||moved>2.2){
      this.actor.setTranslation(t,true);this.actor.setNextKinematicTranslation(t);this.initialized=true;
    }
    if(this.riding!==riding){this.riding=riding;this.capsule.setShape(new R.Capsule(riding ? .31 : .49,riding ? .55 : .37));}

    this.accumulator=Math.min(this.accumulator+dt,tick*4);
    let count=Math.floor(this.accumulator/tick);
    if(!count)return;
    while(count>0){
      const old=this.actor.translation();
      this.actor.setNextKinematicTranslation({x:old.x+(t.x-old.x)/count,y:old.y+(t.y-old.y)/count,z:old.z+(t.z-old.z)/count});
      this.manipulate(t,count);
      this.world.step();this.steps++;this.accumulator-=tick;count--;
    }
    for(const {body,model,spawn} of this.props){
      const p=body.translation();
      if(Math.abs(p.x)>this.zone.halfX||Math.abs(p.z)>this.zone.halfZ||p.y<-.5||p.y>8){
        if(body===this.held?.body)this.release();
        // Never spawn on the player. A displaced prop returns only when its slot is free.
        if(Math.hypot(t.x-spawn.x,t.z-spawn.z)<1.1||this.props.some(v=>v.body!==body&&v.model.position.distanceTo(spawn)<.42)){
          body.setEnabled(false);model.visible=false;continue;
        }
        body.setEnabled(true);model.visible=true;body.setTranslation(spawn,true);
        body.setRotation({x:0,y:0,z:0,w:1},true);body.setLinvel({x:0,y:0,z:0},true);body.setAngvel({x:0,y:0,z:0},true);this.resets++;
      }
      model.position.copy(body.translation());model.quaternion.copy(body.rotation());
    }
    this.cost+=performance.now()-start;
  }
  stats(){return {active:true,carrying:this.carrying,guard:this.guard,region:this.zone.region,steps:this.steps,meanMs:this.cost/Math.max(1,this.steps),resets:this.resets,
    props:this.props.map(({kind,body,model})=>({kind,asleep:body.isSleeping(),visible:model.visible,position:model.position.toArray(),tilt:model.rotation.z}))};}
  dispose(){this.group.removeFromParent();this.world.free();this.group.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose();}});this.group.clear();}
}
