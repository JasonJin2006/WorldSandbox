import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import {campus,course,getRegionById,treasures} from '../packages/world-schema/dist/index.js';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const rooms=[],events=[],ids=[],points=[];
const origin=getRegionById(campus).origin,rad=Math.PI/180,k=40075016.686/(2*Math.PI)*Math.cos(origin.lat*rad);
const msg=(i,kind,data={})=>rooms[i].send('activity',{kind,...data});
async function until(check,ms=3000){const end=Date.now()+ms;while(!check()){if(Date.now()>end)throw Error('timeout '+JSON.stringify(events));await wait(35)}}
async function move(i,{x,z}){
  const from=points[i],n=Math.ceil(Math.hypot(from.x-x,from.z-z)/12)||1;
  for(let j=1;j<=n;j++){
    const u=from.x+(x-from.x)*j/n,v=from.z+(z-from.z)*j/n;
    rooms[i].send('move',{regionId:campus,lon:origin.lon+u/k/rad,lat:Math.atan(Math.sinh(Math.asinh(Math.tan(origin.lat*rad))-v/k))/rad,pose:'walk'});
  }
  points[i]={x,z};await wait(90);
}
const mine=()=>events[0]?.mine;
async function start(game){
  msg(0,'create',{game});await until(()=>mine()?.kind===game);
  msg(1,'list');await until(()=>events[1]?.open?.length);
  msg(1,'join',{id:mine().id});await until(()=>mine().people.length===2);
  msg(1,'start');await wait(100);assert.equal(mine().phase,'lobby');
  msg(0,'ready');msg(1,'ready');await until(()=>mine().people.every(p=>p.ready));
  msg(0,'start');await until(()=>mine().phase==='countdown');
  await until(()=>mine().phase==='playing',7000);
}
try{
  for(let i=0;i<2;i++){
    const {player,token}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({regionId:campus,displayName:'Games'+i})})).json();
    const c=new Client('ws://localhost:2567'),opts={worldId:'earth-lowpoly-main',token};
    const r=i?await c.joinById(rooms[0].roomId,opts):await c.create('world_shard',opts);
    r.onMessage('*',()=>{});r.onMessage('activityEvent',e=>events[i]=e);rooms.push(r);ids.push(player.playerId);points.push({x:0,z:-26});
  }
  await start('hunt');
  let denied=false;rooms[0].onMessage('transitResult',r=>denied=!!r.error);rooms[0].send('travel',{stopId:'campus-main'});await until(()=>denied);
  const places=treasures(campus);msg(0,'collect',{id:places.at(-1).id});await wait(150);assert.equal(Object.keys(mine().found).length,0);
  for(const [j,p] of places.entries()){
    await move(j%2,p);msg(j%2,'collect',{id:p.id});await until(()=>Object.keys(mine().found).length===j+1);msg(j%2,'collect',{id:p.id});
  }
  assert.equal(mine().phase,'results');assert.deepEqual(mine().people.map(p=>p.score),[2,2]);
  msg(0,'again');await until(()=>mine().phase==='lobby');assert(!mine().people.some(p=>p.ready||p.score));
  msg(0,'leave');await until(()=>events[1].mine?.host===ids[1]);msg(1,'leave');await until(()=>!events[1].mine&&!mine());
  console.log('PASS hunt: team, distance, duplicate, fast travel, rematch, host transfer');
  for(let i=0;i<2;i++){
    await move(i,{x:i?-2:2,z:-26});rooms[i].send('campusBike',{id:'campus-'+i,mount:true});
    await until(()=>rooms[i].state.bikes.get('campus-'+i)?.rider===ids[i]);
  }
  await start('race');
  for(let i=0;i<2;i++)for(const goal of course)await move(i,goal);
  await until(()=>mine().phase==='results');assert(mine().people[0].time<mine().people[1].time);
  msg(0,'again');await until(()=>mine().phase==='lobby');assert(mine().reverse);
  msg(0,'ready');msg(1,'ready');await until(()=>mine().people.every(p=>p.ready));msg(0,'start');await until(()=>mine().phase==='countdown');
  rooms[1].send('campusBike',{id:'campus-1',mount:false});await until(()=>mine().phase==='results');
  await rooms.pop().leave();await until(()=>mine().people.length===1);
  console.log('PASS cycling: two bikes, gates, timing, disconnect');
}finally{await Promise.all(rooms.map(r=>r.leave()))}
