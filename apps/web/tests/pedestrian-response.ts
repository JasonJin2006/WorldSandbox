import assert from 'node:assert/strict';
import {Group} from 'three';
import {contactPedestrian,pedestrian,pedestrianSpeech,reacting,resetPedestrian,respond} from '../src/pedestrian-response';
const npc=new Group();npc.position.z=1;
const hit=(now:number,speed:number,free=true)=>contactPedestrian({x:0,z:0},{x:0,z:speed*.04},.04,.42,[pedestrian(npc)],false,()=>free,now);
assert.equal(hit(0,0),0);
assert.equal(hit(100,8),8);assert(reacting(npc,101));assert(pedestrianSpeech(500));
respond(npc,undefined,.04,0,300);assert(npc.position.z>1.4);assert(npc.rotation.x<0);
npc.position.z=1;respond(npc,undefined,.04,0,650);assert(Math.abs(npc.rotation.y)>3);
// Each scene restores its route transform before applying the transient offset.
npc.position.z=1;
for(let i=200;i<8000;i+=100)assert.equal(hit(i,8),0);
assert(!reacting(npc,8000));assert(!pedestrianSpeech(8000));
assert.equal(respond(npc,undefined,.04,0,8000),false);assert.equal(npc.rotation.x,0);
assert.equal(hit(9100,8,false),8);respond(npc,undefined,.04,0,9310);assert.equal(npc.position.z,1);
resetPedestrian(npc);assert(!pedestrianSpeech(9400));assert(!reacting(npc,9400));
assert.equal(contactPedestrian({x:0,z:0},{x:0,z:.4},.04,.42,[{kind:'person',x:0,z:1,radius:.36}],false,()=>true,12000),0);
console.log('PASS recoil, turn, expiry, sustained contact, blocked retreat, pool reset, player exclusion');
