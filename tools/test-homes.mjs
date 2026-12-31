import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const rooms=[],logs=[[],[],[]],ids=[],tokens=[];
const send=(i,msg)=>rooms[i].send('home',msg);
const read=async i=>(await(await fetch('http://localhost:2567/api/life',{headers:{Authorization:'Bearer '+tokens[i]}})).json()).life;
async function until(condition){for(let i=0;i<80;i++){if(condition())return;await wait(25)}throw Error('Timed out '+JSON.stringify(logs.map(a=>a.map(e=>e.kind))))}
try{
  for(let i=0;i<3;i++){
    const {player,token}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:'HomeCheck'+i})})).json();
    ids.push(player.playerId);tokens.push(token);
    const c=new Client('ws://localhost:2567'),opts={worldId:'earth-lowpoly-main',token};
    const r=i?await c.joinById(rooms[0].roomId,opts):await c.create('world_shard',opts);
    r.onMessage('*',()=>{});r.onMessage('homeEvent',e=>logs[i].push(e));rooms.push(r);
  }
  for(const i of [0,1])send(i,{kind:'claim',unit:'canal'});
  await until(()=>logs[0][0]&&logs[1][0]);
  assert(!(await read(0)).inventory.some(i=>i.id==='starter_home_voucher'));
  send(0,{kind:'claim',unit:'terrace'});send(0,{kind:'enter'});
  await until(()=>logs[0].at(-1)?.kind==='room');
  const home=logs[0].at(-1).home;assert.equal(home.unit,'canal');
  send(0,{kind:'invite',target:ids[1]});await until(()=>logs[1].at(-1)?.kind==='offer');
  const code=logs[1].at(-1).code;
  send(2,{kind:'reply',code,accept:true});send(1,{kind:'reply',code,accept:true});
  await until(()=>logs[1].at(-1)?.kind==='room');assert.equal(logs[1].at(-1).people.length,2);
  send(1,{kind:'move',x:-1,z:2,yaw:1});await until(()=>logs[0].at(-1)?.kind==='move');
  send(1,{kind:'save',items:[],revision:1});await until(()=>logs[1].at(-1)?.kind==='notice');
  assert.equal((await read(0)).home.revision,1);
  const items=home.items;items[0].x=-2.25;
  send(0,{kind:'save',items,revision:1});await until(()=>logs[1].at(-1)?.home?.revision===2);
  send(0,{kind:'save',items:[],revision:1});send(0,{kind:'save',items:[items[0],items[0]],revision:2});
  send(0,{kind:'leave'});await until(()=>logs[1].at(-1)?.kind==='left');
  assert(!logs[2].some(e=>e.kind==='room'||e.kind==='move'));
  const saved=await read(0);assert.equal(saved.home.revision,2);assert.equal(saved.home.items[0].x,-2.25);
  assert.equal((await read(1)).home.items[0].x,-2.5);
  console.log('PASS voucher, same address isolation, invite, movement, visitor restriction, save, stale revision, overlap, leave');
}finally{await Promise.all(rooms.map(r=>r.leave()))}
