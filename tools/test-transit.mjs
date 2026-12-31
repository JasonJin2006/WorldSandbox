import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {stops,nearestStop,transitCoverage,haversineMeters,offsetGeoMeters} from '../packages/world-schema/dist/index.js';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const {player,token}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({regionId:'cn-hk-mongkok',displayName:'TransitCheck'})})).json();
const r=await new Client('ws://localhost:2567').create('world_shard',{worldId:'earth-lowpoly-main',token});
try{
  r.onMessage('*',()=>{});let callback;
  r.onMessage('transitResult',p=>callback(p));
  const send=msg=>new Promise((res,rej)=>{
    const timer=setTimeout(()=>rej(Error('Transit timeout')),3000);
    callback=p=>{clearTimeout(timer);res(p)};r.send('travel',msg);
  });
  assert(nearestStop({lat:0,lon:0}).distance>transitCoverage);
  assert((await send({lon:1,lat:1,regionId:'global-whitebox'})).error);
  assert((await send({stopId:'mk-market-stop'})).error);
  assert((await send({stopId:'missing'})).error);
  const start=stops.find(s=>s.id==='mk-market-stop');
  r.send('move',{...offsetGeoMeters(start,18,0),regionId:start.region,pose:'idle'});
  assert((await send({stopId:'campus-main'})).error);
  r.send('move',{lon:start.lon,lat:start.lat,regionId:start.region,pose:'idle'});
  for(const s of stops){
    const reply=await send({stopId:s.id,lon:1,lat:1});assert.equal(reply.stopId,s.id,reply.error);
    await new Promise(resolve=>setTimeout(resolve,140));
    const p=r.state.players.get(player.playerId);assert.equal(p.regionId,s.region);assert(haversineMeters(p,s)<.1);
  }
  console.log('PASS coordinates ignored, invalid/same/outside rejected, stops:',stops.length);
}finally{await r.leave()}
