import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createPatch} from '../src/physics-patch';
import {patches} from '../src/local-physics';
async function test(){
  const zone=patches[0],front=new Vector3(0,0,1);
  for(const kind of ['ball','box','bottle']){
    const patch=await createPatch(zone,[]),p=new Vector3(zone.x,zone.y,zone.z);
    function step(n:number){for(let i=0;i<n;i++)patch.step(1/60,p,false);}
    step(360);
    const item=patch.stats().props[kind==='ball'?0:kind==='box'?2:5];
    p.x=item.position[0];p.z=zone.z+item.position[2]-1.13;step(3);
    assert(!patch.grab(p,front.clone().negate()));
    assert(patch.grab(p,front));assert.equal(patch.carrying,kind);patch.hands(front,false);step(60);
    for(let i=0;i<30;i++){p.x-=.07;step(1);}
    step(30);const held=patch.stats().props[kind==='ball'?0:kind==='box'?2:5];
    assert(Math.abs(held.position[0]-p.x)<.15);assert(held.position[1]>.95);
    patch.release(kind==='ball');step(15);assert(!patch.carrying);
    if(kind==='ball')assert(patch.ball.position.y>1.2);
    step(300);patch.dispose();console.log('PASS carry',kind);
  }
}
void test();
