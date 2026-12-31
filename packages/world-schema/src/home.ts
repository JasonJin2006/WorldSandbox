// Fictional units anchored to the city pack, not real residential addresses.
export const residences=[
  {id:'courtyard',name:'银杏小筑',area:'北京 · 清华园',region:'cn-bj-tsinghua',x:190,z:-1175,style:'浅木地板 · 苔绿布艺'},
  {id:'terrace',name:'街角阁楼',area:'香港 · 旺角',region:'cn-hk-mongkok',x:32,z:-36,style:'胡桃木 · 赤陶布艺'},
  {id:'canal',name:'运河公寓',area:'阿姆斯特丹 · 中心区',region:'nl-amsterdam',x:.638,z:57.758,style:'蜂蜜橡木 · 靛蓝布艺'},
];
export const fittings={
  sofa:['双人沙发',2.25,.9],bed:['床',1.65,2.2],table:['圆几',.95,.95],bookcase:['书架',1.5,.46],
  plant:['盆栽',.62,.62],lamp:['落地灯',.5,.5],desk:['书桌',1.65,.8],chair:['椅子',.58,.63],
} as const;
export type Furniture={kind:keyof typeof fittings;x:number;z:number;turn:number};
export interface Home {unit:string;items:Furniture[];revision:number}
export function starterHome(unit:string):Home{
  return {unit,revision:1,items:[
    {kind:'sofa',x:-2.5,z:-1,turn:0},{kind:'table',x:-2.5,z:.5,turn:0},
    {kind:'bed',x:3,z:-1.5,turn:0},{kind:'bookcase',x:3,z:2.5,turn:0},
    {kind:'plant',x:-4,z:-2.5,turn:0},{kind:'lamp',x:-4,z:-1,turn:0},
    {kind:'desk',x:0,z:-2.75,turn:0},{kind:'chair',x:0,z:-1.75,turn:2},
  ]};
}
export function overlaps(f:Furniture,x:number,z:number,rx:number,rz:number){
  const [,w,d]=fittings[f.kind];
  return Math.abs(x-f.x)<(f.turn%2?d:w)/2+rx&&Math.abs(z-f.z)<(f.turn%2?w:d)/2+rz;
}
export function validLayout(items:Furniture[]){
  if(!Array.isArray(items)||items.length>24)return false;
  return items.every((f,i)=>{
    if(!f||typeof f.kind!=='string'||!Object.hasOwn(fittings,f.kind)||![f.x,f.z,f.turn].every(Number.isFinite)||!Number.isInteger(f.turn)||f.turn<0||f.turn>3)return false;
    const [,w,d]=fittings[f.kind],rx=(f.turn%2?d:w)/2,rz=(f.turn%2?w:d)/2;
    return Math.abs(f.x)+rx<=4.46&&Math.abs(f.z)+rz<=3.46&&
      !overlaps(f,0,2.55,1.5,.95)&&!items.slice(0,i).some(other=>overlaps(other,f.x,f.z,rx,rz));
  });
}
export type HomeCommand={kind:'claim';unit:string}|{kind:'enter'|'leave'}|{kind:'save';items:Furniture[];revision:number}|
  {kind:'move';x:number;z:number;yaw:number}|{kind:'invite'|'remove';target:string}|{kind:'reply';code:string;accept:boolean};
export type Resident=import('./entity.js').AvatarDetails & {id:string;name:string;variant:string;tint:string;x:number;z:number;yaw:number};
export type HomeEvent={kind:'room';owner:string;home:Home;people:Resident[]}|{kind:'move';person:Pick<Resident,'id'|'x'|'z'|'yaw'>}|
  {kind:'offer';name:string;code:string;until:number}|{kind:'left'|'notice';message:string}|{kind:'owned';home:Home};
