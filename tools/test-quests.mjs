// Requires an isolated local test server with WS_TEST_TRAVEL=1.
// Local integration test; uses one new guest, not the player's current save.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {getRegionById,quests,PHOTO_REWARD_COINS} from '../packages/world-schema/dist/index.js';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const host=process.env.WS_QUEST_TEST_HOST||'localhost:2567';
assert.match(host,/^(localhost|127\.0\.0\.1):\d+$/);
const api=`http://${host}/api/`;
const {token}=await(await fetch(api+'auth/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:'QuestCheck'})})).json();
const headers={'Content-Type':'application/json',Authorization:'Bearer '+token};
const read=async()=> (await(await fetch(api+'life',{headers})).json()).life;
const before=await read();
const room=await new Client(`ws://${host}`).create('world_shard',{worldId:'earth-lowpoly-main',token});
room.onMessage('*',()=>{});
let receive;
room.onMessage('questResult',r=>receive(r));
function send(q,kind,step=0,choice){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('quest response timeout')),3000);
  receive=r=>{clearTimeout(timer);assert(r.life,r.message);resolve(r.life)};
  room.send('quest',{kind,id:q.id,step,choice});
})}
function location(p){
  const o=getRegionById(p.region).origin,rad=Math.PI/180,k=40075016.686/(2*Math.PI)*Math.cos(o.lat*rad);
  return {regionId:p.region,lon:o.lon+p.x/k/rad,lat:Math.atan(Math.sinh(Math.asinh(Math.tan(o.lat*rad))-p.z/k))/rad,alt:0};
}
const photo=async p=>{
  const res=await fetch(api+'life/photos',{method:'POST',headers,body:JSON.stringify({...location(p),dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='})});
  assert.equal(res.status,201);return (await res.json()).life;
};
try{
  for(const q of quests){
    const [a,b]=q.steps.map(s=>s.place);
    const progress=l=>l.quests?.find(v=>v.id===q.id);
    room.send('testTravel',location(b));
    await send(q,'accept');assert.equal(progress(await send(q,'advance')).step,0);
    assert(!progress(await send(q,'cancel')));
    room.send('testTravel',location(a));await send(q,'accept');
    if(q.steps[0].kind==='photo'){
      assert.equal(progress(await send(q,'advance')).step,0);
      await photo(a);
    }else await send(q,'advance');
    assert.equal(progress(await read()).step,1);
    assert.equal(progress(await send(q,'claim',1)).claimed,false);
    room.send('testTravel',location(b));
    if(q.id==='thu-first-day'){
      assert.equal(progress(await send(q,'advance',1,0)).step,1,'wrong answer');
      for(let i=1;i<=3;i++){
        assert.equal(progress(await send(q,'advance',i,q.steps[i].question.correct)).step,i+1);
        assert.equal(progress(await send(q,'advance',i,q.steps[i].question.correct)).step,i+1,'duplicate');
      }
      await photo(b);assert.equal(progress(await read()).step,4,'wrong location');
      room.send('testTravel',location(q.steps[4].place));await send(q,'advance',4);await photo(q.steps[4].place);
      assert.equal(progress(await send(q,'advance',5,1)).step,5,'not yet at library');
      room.send('testTravel',location(q.steps[5].place));
      assert.equal(progress(await send(q,'advance',5,3)).step,5,'invalid choice');
      assert.equal(progress(await send(q,'advance',5,1)).step,6);
      await send(q,'advance',5,0);
      const paid=await send(q,'claim',6);assert(progress(paid).claimed);
      assert.equal(paid.inventory.filter(i=>i.id==='thu_leaf').length,1);
      assert(!paid.inventory.some(i=>i.id==='thu_lamp'));
      assert.equal((await send(q,'claim',6)).coins,paid.coins);
      console.log('PASS',q.id,paid.coins);continue;
    }
    if(q.steps[1].kind==='ride'){
      assert.equal(progress(await send(q,'advance',1)).step,1);
      room.send('testTravel',location({...a,x:2,z:-26}));room.send('campusBike',{id:'campus-0',mount:true});
      for(let z=-40;z>-270;z-=20)room.send('move',{...location({...a,x:0,z}),pose:'walk'});
    }
    if(q.steps[1].kind==='photo'){
      await send(q,'advance',1); // Ensure travel has been processed before the HTTP request.
      await photo(b);
    }else await send(q,'advance',1);
    assert.equal(progress(await read()).step,2);
    const paid=await send(q,'claim',2);assert(progress(paid).claimed);
    assert.equal((await send(q,'claim',2)).coins,paid.coins);
    assert.equal(paid.transactions.filter(t=>t.id==='quest_'+q.id).length,1);
    console.log('PASS',q.id,paid.coins);
  }
}finally{await room.leave()}
const saved=await read();assert.equal(saved.quests.filter(q=>q.claimed).length,quests.length);
assert.equal(saved.coins,before.coins+quests.reduce((n,q)=>n+q.reward,0)+5*PHOTO_REWARD_COINS);
console.log('PASS saved after leave');
