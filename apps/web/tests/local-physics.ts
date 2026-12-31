import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createPatch} from '../src/physics-patch';
import {patches} from '../src/local-physics';

async function run(){
  for(const zone of patches){
    const patch=await createPatch(zone,[]),p=new Vector3(zone.x,zone.y,zone.z);
    const step=(frames:number)=>{for(let i=0;i<frames;i++)patch.step(1/60,p,false);};
    step(600);
    const before=patch.stats();console.log(zone.region,'sleep',before.props.map(v=>v.asleep));
    assert(before.props.every(v=>v.asleep));
    step(60);assert.equal(patch.stats().steps,before.steps);
    const sign=Math.sign(patch.ball.position.z);
    p.z=zone.z+patch.ball.position.z-sign*1.5;
    patch.kick(new Vector3(0,0,sign),p);step(16);
    assert(patch.ball.position.y>.6&&Math.abs(patch.ball.position.z)>2.5);
    let bouncing=false,prev=patch.ball.position.y;
    for(let i=0;i<65;i++){step(1);if(i>35&&patch.ball.position.y>prev+.008)bouncing=true;prev=patch.ball.position.y;}
    assert(bouncing);
    const box=before.props[2].position;
    p.x=box[0];p.z=zone.z;let slowed=false;
    for(let i=0;i<55;i++){
      const drag=patch.resistance(p.x,p.z,0,sign);
      slowed ||= drag<1;p.z+=sign*.095*drag;step(1);
    }
    step(80);const after=patch.stats();
    assert(slowed);assert(Math.abs(after.props[2].position[2]-box[2])>.2);
    assert(after.props[4].position[1]<.6);
    console.log('PASS kick, bounce, drag, push, bottle fall',after.meanMs.toFixed(3),'ms/step');
    patch.dispose();assert.equal(patch.group.children.length,0);
  }
}
void run();
