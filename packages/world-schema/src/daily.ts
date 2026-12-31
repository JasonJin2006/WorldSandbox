import type { InventoryItem, PlayerBuff } from './life.js';

export const umbrella:InventoryItem={id:'starter_umbrella',name:'折叠雨伞',category:'tool',quantity:1,
  description:'在街上撑开，减轻雨声并遮挡近处雨丝。骑车、进入便利店或拿奶茶时暂时收起。'};
export function withUmbrella(items:InventoryItem[]){
  return items.some(i=>i.id===umbrella.id)?items:[...items,{...umbrella}];
}
export const dailyStates={
  full:{label:'饱腹',benefit:'步行速度 +10%'},
  energy:{label:'精力充沛',benefit:'跑步速度 +10%'},
  mood:{label:'好心情',benefit:'每次摄影额外 +2 XP'},
};
export type DailyState=keyof typeof dailyStates;
interface Food {state:DailyState;minutes:number;verb:string}
export const foods:Readonly<Record<string,Food>>={
  mk_bun:{state:'full',minutes:10,verb:'吃掉'},
  mk_tea:{state:'energy',minutes:8,verb:'喝掉'},
  mk_cookie:{state:'mood',minutes:12,verb:'吃掉'},
  mk_crisp:{state:'mood',minutes:5,verb:'吃掉'},
};
export function activeBuff(buffs:PlayerBuff[],id:DailyState,now=Date.now()){
  return buffs.find(b=>b.id===id&&Date.parse(b.expiresAt)>now);
}
export function consume(items:InventoryItem[],buffs:PlayerBuff[],itemId:string,now=Date.now()){
  const item=items.find(i=>i.id===itemId),food=foods[itemId];
  if(!Object.hasOwn(foods,itemId)||!item||item.category!=='consumable'||item.quantity<1)return;
  const prev=activeBuff(buffs,food.state,now);
  const end=(prev?Date.parse(prev.expiresAt):now)+food.minutes*60000;
  if(end>now+30*60000)return;
  const inventory=items.map(i=>i===item?{...i,quantity:i.quantity-1}:i).filter(i=>i.quantity>0);
  const next=buffs.filter(b=>b.id!==food.state&&Date.parse(b.expiresAt)>now);
  next.push({id:food.state,label:dailyStates[food.state].label,expiresAt:new Date(end).toISOString()});
  return {inventory,buffs:next};
}
