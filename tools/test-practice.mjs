import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const rooms=[],ids=[],logs=[[],[]];
const send=(i,msg)=>rooms[i].send('social',msg);
const peer=i=>rooms[0].state.players.get(ids[i]);
async function until(test){for(let i=0;i<70;i++){if(test())return;await wait(40)}throw Error(JSON.stringify(logs))}
try{
  for(let i=0;i<2;i++){
    const {token,player}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:'Practice'+i,regionId:'cn-hk-mongkok'})})).json();
    const c=new Client('ws://localhost:2567'),opts={worldId:'earth-lowpoly-main',token};
    const r=i?await c.joinById(rooms[0].roomId,opts):await c.create('world_shard',opts);
    ids.push(player.playerId);rooms.push(r);r.onMessage('*',()=>{});r.onMessage('socialNotice',n=>logs[i].push(n));
  }
  await until(()=>peer(1));const {lon,lat}=peer(0);
  rooms[1].send('move',{lon,lat:lat-.000012,pose:'idle',yaw:Math.PI,regionId:'cn-hk-mongkok'});
  await wait(180);
  const push=()=>send(0,{kind:'push',active:true,yaw:0});push();await wait(130);assert(!peer(1).recoilAt);
  send(0,{kind:'invite',target:ids[1],action:'practice'});await until(()=>logs[1].at(-1)?.invite);
  send(1,{kind:'reply',accept:true,invite:logs[1].at(-1).invite});await until(()=>peer(0).practiceUntil>0);
  send(1,{kind:'guard',active:true,yaw:Math.PI});await until(()=>peer(1).guarding);
  push();await until(()=>peer(0).pushAt>0);assert.equal(peer(1).recoilAt,0);
  const first=peer(0).pushAt;send(1,{kind:'guard',active:false,yaw:Math.PI});push();await wait(180);assert.equal(peer(0).pushAt,first);
  await wait(850);push();await until(()=>peer(1).recoilAt>0);assert.equal(peer(1).lat,lat-.000012);
  send(1,{kind:'stop'});await until(()=>!peer(0).practiceUntil&&!peer(1).practiceUntil);
  console.log('PASS consent, block, cooldown, reaction without displacement, exit');
}finally{await Promise.all(rooms.map(r=>r.leave()))}
