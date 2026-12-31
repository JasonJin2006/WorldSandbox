export interface Place {
  id:string; region:string; name:string; hint:string; x:number; z:number; radius:number;
}
export interface Visit {id:string; discoveredAt:string; stampedAt:string|null}
export interface VisitResult {
  id:string; playerId:string; error?:string; visit?:Visit; xp?:number; awarded?:boolean;
}
export const stampXP=25;
export const routes=[
  {region:'cn-bj-tsinghua',name:'清华园',stamp:'学堂旧影'},
  {region:'cn-hk-mongkok',name:'旺角',stamp:'街巷寻味'},
  {region:'nl-amsterdam',name:'阿姆斯特丹',stamp:'运河漫步'},
];
// Use public approaches, not the centres of solid buildings.
const point=(route:number,id:string,name:string,hint:string,x:number,z:number,radius=12):Place=>
  ({region:routes[route].region,id,name,hint,x,z,radius});
export const places=[
  point(0,'thu-gate','二校门','从校门前的林荫路出发',0,-22),
  point(0,'thu-school','清华学堂','沿清华路到学堂南侧',48,-128,18),
  point(0,'thu-hall','大礼堂','在草坪北端看红砖穹顶',-2,-269,18),
  point(0,'thu-library','老馆','绕过礼堂，走到图书馆南侧',22,-340,18),
  point(1,'mk-market','街角市集','两排货摊之间的空地',0,80),
  point(1,'mk-rain-tea','雨記茶檔','循着红招牌找避雨的屋檐',22.55,47.1,9),
  point(1,'mk-laichikok','荔枝角道','寻找沿街的唐楼招牌',126.075,-42.909,15),
  point(1,'mk-boundary','界限街','沿太子方向的林荫道漫步',-50.009,-88.231,15),
  point(2,'ams-street','中心区砖房街','从砖红立面的街角出发',-21,29),
  point(2,'ams-canal','辛格尔运河畔','走到岸边看船经过',-64,28,16),
  point(2,'ams-courtyard','历史院落建筑群','在老城街巷寻找院落外墙',52,-18,24),
];
export function discoveryRadius(p:Place){return p.radius+14;}
export function nearestPlace(region:string,x:number,z:number){
  let nearest:Place|undefined,best=Infinity;
  for(const p of places){
    if(p.region!==region)continue;
    const d=Math.hypot(x-p.x,z-p.z);
    if(d<=discoveryRadius(p)&&d<best){nearest=p;best=d;}
  }
  return nearest;
}
