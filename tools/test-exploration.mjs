// Requires an isolated local test server with WS_TEST_TRAVEL=1.
// Run against a local server after building world-schema. Creates a separate test guest.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {places,getRegionById,stampXP} from '../packages/world-schema/dist/index.js';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const regionId=places[0].region;
const {token}=await(await fetch('http://localhost:2567/api/auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({regionId,displayName:'VisitCheck'})})).json();
const r=await new Client('ws://localhost:2567').joinOrCreate('world_shard',{worldId:'earth-lowpoly-main',token});
try{
  r.onMessage('*',()=>{});
  let cb;
  r.onMessage('visitResult',p=>cb(p));
  const visit=(id,stamp)=>new Promise((res,rej)=>{
    const t=setTimeout(()=>rej(Error('timeout')),2500);
    cb=p=>{clearTimeout(t);res(p)};r.send('visit',{id,stamp});
  });
  const travel=(p,x=p.x)=>{
    const o=getRegionById(p.region).origin,rad=Math.PI/180,k=40075016.686/(2*Math.PI)*Math.cos(o.lat*rad);
    r.send('testTravel',{regionId:p.region,lon:o.lon+x/k/rad,lat:Math.atan(Math.sinh(Math.asinh(Math.tan(o.lat*rad))-p.z/k))/rad,alt:0});
  };
  const p=places[0];travel(p,p.x+19);
  assert((await visit(p.id,true)).error);
  assert((await visit(places.at(-1).id,true)).error);
  for(const v of places){
    travel(v);
    const found=await visit(v.id,false);assert(found.visit,found.error);assert(!found.visit.stampedAt);
    assert((await visit(v.id,true)).awarded);assert(!(await visit(v.id,true)).awarded);
  }
}finally{await r.leave()}
const {life}=await(await fetch('http://localhost:2567/api/life',{headers:{Authorization:'Bearer '+token}})).json();
assert.equal(life.skills.exploration.xp,places.length*stampXP);
assert.equal(life.visits.filter(v=>v.stampedAt).length,places.length);
console.log('PASS region, radius, discover, stamp, repeat, save',life.visits.length,life.skills.exploration);
