// Point only at a disposable local test server: creates two guest profiles and a home.
import {createRequire} from 'node:module';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {Client}=createRequire(import.meta.url)('../apps/web/node_modules/colyseus.js');
const base='http://127.0.0.1:5286';
const rooms=new Set();
async function request(path,body,token){
  const res=await fetch(base+path,{method:token?'PATCH':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  assert.ok(res.ok,`${path} ${res.status}`);return res.json();
}
async function join(guest,roomId){
  const client=new Client(base.replace('http:', 'ws:')),opts={token:guest.token};
  const room=await (roomId?client.joinById(roomId,opts):client.create('world_shard',opts));
  rooms.add(room);room.onMessage('*',()=>{});return room;
}
async function until(fn,what){for(let i=0;i<120;i++){if(fn())return;await wait(30)}throw Error('Timed out: '+what)}
try{
  const a=await request('/api/auth/guest',{}),b=await request('/api/auth/guest',{});
  const id=a.player.playerId,patch=body=>request('/api/life/profile',body,a.token);
  const look={avatarVariant:'woman_formal',avatarTint:'#224466',bottomTint:'#996644',hairStyle:'hair_06',hairColor:'#895532',skinTone:'#ddaa77',browStyle:'arched',heightScale:1.07};
  await patch(look);
  let sender=await join(a);const observer=await join(b,sender.roomId);
  const remote=()=>observer.state.players?.get(id);
  const matches=()=>Object.entries(look).every(([k,v])=>k==='heightScale'?Math.abs(remote()?.[k]-v)<1e-5:remote()?.[k]===v);
  await until(matches,'join');
  for(const change of [{hairStyle:'Female'},{hairColor:'#123456'},{skinTone:'#ffccee'},{browStyle:'thick'},{bottomTint:'#adbdef'},{heightScale:.94},{avatarVariant:'man_suit',avatarTint:'#998855'}]){
    Object.assign(look,change);await patch(change);await until(matches,Object.keys(change).join(','));
  }
  await patch({hairStyle:'unknown',browStyle:'unknown',heightScale:3});look.heightScale=1.08;await until(matches,'invalid values');
  const session=sender.sessionId;await sender.leave();rooms.delete(sender);sender=await join(a,observer.roomId);
  await until(()=>matches()&&remote().sessionId!==session,'rejoin');
  let offer,people,owner;
  sender.onMessage('homeEvent',e=>{if(e.kind==='room')owner=e.owner});
  observer.onMessage('homeEvent',e=>{if(e.kind==='offer')offer=e.code;if(e.kind==='room')people=e.people});
  sender.send('home',{kind:'claim',unit:'canal'});sender.send('home',{kind:'enter'});await until(()=>owner===id,'enter home');
  sender.send('home',{kind:'invite',target:b.player.playerId});await until(()=>offer,'offer');observer.send('home',{kind:'reply',accept:true,code:offer});
  const host=()=>people?.find(p=>p.id===id);await until(()=>host()?.hairStyle==='Female','visit');
  await patch({hairStyle:'default',heightScale:1});await until(()=>host()?.hairStyle==='default'&&host()?.heightScale===1,'indoor change');
  console.log('PASS: two-client join, eight appearance fields, validation, rejoin, home visit and reset');
}finally{await Promise.all([...rooms].map(room=>room.leave()))}
