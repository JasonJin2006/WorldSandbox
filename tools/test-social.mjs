// Requires an isolated local test server with WS_TEST_TRAVEL=1.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {gestures,HK_MONGKOK_REGION as hk,offsetGeoMeters} from '../packages/world-schema/dist/index.js';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const rooms=[],ids=[],notices=[[],[]];
const move=(x,pose='idle')=>({...offsetGeoMeters(hk.origin,x,80),regionId:hk.regionId,pose});
try{
  for(let i=0;i<2;i++){
    const {token,player}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({regionId:hk.regionId,displayName:'ActionCheck'+i})})).json();
    ids.push(player.playerId);
    const client=new Client('ws://localhost:2567'),opts={worldId:'earth-lowpoly-main',token};
    const room=i?await client.joinById(rooms[0].roomId,opts):await client.create('world_shard',opts);
    rooms.push(room);room.onMessage('*',()=>{});room.onMessage('socialNotice',n=>notices[i].push(n));room.send('testTravel',move(i*2));
  }
  await wait(300);
  const [a,b]=rooms,peer=i=>b.state.players.get(ids[i]);
  for(const action of Object.keys(gestures)){
    a.send('social',{kind:'play',action});await wait(150);assert.equal(peer(0).gesture,action);
  }
  a.send('social',{kind:'stop'});await wait(150);assert.equal(peer(0).gesture,'');
  const offer=async(i,action)=>{
    rooms[i].send('social',{kind:'invite',action,target:ids[1-i]});await wait(200);
    return notices[1-i].at(-1)?.invite;
  };
  const no=await offer(0,'talk');assert(no);assert(!peer(0).gesture&&!peer(1).gesture);
  b.send('social',{kind:'reply',invite:no,accept:false});await wait(200);assert(!peer(0).gesture&&!peer(1).gesture);
  const yes=await offer(1,'dance');assert(yes);
  a.send('social',{kind:'reply',invite:yes,accept:true});await wait(220);
  assert.equal(peer(0).gesture,'dance');assert.equal(peer(1).gesture,'dance');assert.equal(peer(1).gestureAt,peer(0).gestureAt);
  b.send('move',move(3,'walk'));await wait(250);assert(!peer(0).gesture&&!peer(1).gesture);
  b.send('testTravel',move(40));await wait(200);await offer(0,'wave');assert.match(notices[0].at(-1).message,/靠近/);
  console.log('PASS 14 gestures, reject, consent, shared start, interrupt, distance');
}finally{await Promise.all(rooms.map(r=>r.leave()))}
