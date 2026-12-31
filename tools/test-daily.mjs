// Build the server and shared package first. No connection to player saves.
import assert from 'node:assert/strict';
import {PersistenceDB} from '../apps/server/dist/db.js';
import {activeBuff,consume,PHOTO_REWARD_XP,withUmbrella} from '../packages/world-schema/dist/index.js';
const db=new PersistenceDB(':memory:');
try {
  const {player:{playerId:id}}=db.createGuest();
  const get=()=>db.getOrCreatePlayerLife(id);
  assert.equal(withUmbrella(withUmbrella([])).length,1);
  assert(get().inventory.some(i=>i.id==='starter_umbrella'));
  assert(!db.useFood(id,'starter_umbrella'));
  assert(!db.useFood(id,'mk_bun'));
  db.checkoutMart(id,'daily-test',['mk_bun','mk_bun','mk_tea','mk_cookie','mk_crisp']);
  const coins=get().coins;
  assert.equal(db.useFood(id,'mk_bun').inventory.find(i=>i.id==='mk_bun').quantity,1);
  for(const item of ['mk_bun','mk_tea','mk_cookie','mk_crisp'])assert(db.useFood(id,item));
  const life=get();
  assert.equal(life.coins,coins);assert.equal(life.buffs.length,3);
  assert(!life.inventory.some(i=>i.id.startsWith('mk_')));
  assert(!db.useFood(id,'mk_bun'));
  for(const key of ['full','energy','mood']){
    assert(activeBuff(life.buffs,key));assert(!activeBuff(life.buffs,key,Date.now()+3600000));
  }
  const mood=activeBuff(life.buffs,'mood');assert(Date.parse(mood.expiresAt)>Date.now()+16*60000);
  const photo=db.createPlayerPhoto(id,{dataUrl:'data:image/png;base64,AAAA',regionId:'cn-hk-mongkok',cityName:'香港',districtName:'旺角',lon:114,lat:22});
  assert.equal(photo.life.skills.photography.xp,PHOTO_REWARD_XP+2);
  const loaded=db.toggleInventoryEquip(id,'starter_umbrella');
  assert(loaded.inventory.find(i=>i.id==='starter_umbrella').equipped);
  const items=[{id:'mk_bun',category:'consumable',quantity:1}];
  assert.equal(consume(items,[{id:'full',expiresAt:new Date(Date.now()+25*60000).toISOString()}],'mk_bun'),undefined);
  assert.equal(items[0].quantity,1);
  console.log('PASS daily: inventory, stack, cap, expiry, photo XP, umbrella');
} finally {db.close()}
