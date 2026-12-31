import type { PlayerLifeState } from './life.js';

export const MART={x:-7.906,z:30.895,yaw:Math.atan2(.57,12.68)};
export function martLocal(x:number,z:number){
  const c=Math.cos(MART.yaw),s=Math.sin(MART.yaw);
  return {u:(x-MART.x)*c-(z-MART.z)*s,v:(x-MART.x)*s+(z-MART.z)*c};
}
export function atTill(u:number,v:number){
  return u>=.44 && u<=2.7 && v>=-1.32 && v<=-.38;
}
export const groceries=[
  {id:'mk_bun',name:'菠萝包',price:8,description:'酥皮松脆的港式甜面包。'},
  {id:'mk_cookie',name:'牛油曲奇',price:16,description:'小盒装黄油饼干，适合带去野餐。'},
  {id:'mk_tea',name:'冻柠茶',price:10,description:'一瓶冰凉的柠檬红茶。'},
  {id:'mk_crisp',name:'海盐薯片',price:6,description:'一小袋薄切海盐薯片。'},
] as const;
export const basketLimit=12;
export type Receipt = {order:string;error:string;life?:PlayerLifeState};
export function buyGroceries(life:PlayerLifeState,order:string,ids:unknown):Receipt {
  const fail=(error:string)=>({order,error});
  if(!Array.isArray(ids)||!ids.length||ids.length>basketLimit)return fail('购物篮无效');
  const inventory=life.inventory.map(i=>({...i}));
  let total=0;
  const names=new Map<string,number>();
  for(const id of ids){
    const product=groceries.find(g=>g.id===id);
    if(!product)return fail('找不到这件商品');
    total+=product.price;
    names.set(product.name,(names.get(product.name)??0)+1);
    const item=inventory.find(i=>i.id===id);
    if(item)item.quantity++;
    else inventory.push({id,name:product.name,description:product.description,quantity:1,category:'consumable'});
  }
  if(total>life.coins)return fail(`余额不足，还差 ${total-life.coins} 游戏币`);
  const now=new Date().toISOString();
  const reason='朝夕便利店 · '+[...names].map(([name,n])=>n>1?`${name}×${n}`:name).join('、');
  const tx={id:'mart_'+order,amount:-total,reason,createdAt:now};
  return {order,error:'',life:{...life,inventory,coins:life.coins-total,updatedAt:now,transactions:[tx,...life.transactions].slice(0,30)}};
}
