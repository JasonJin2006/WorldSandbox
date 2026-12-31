import type { VectorTile } from '@mapbox/vector-tile';
import { haversineMeters, type GeoPoint } from '@worldsandbox/world-schema';
import { EARTH_CIRC_M, HALF_EARTH_CIRC_M, mercatorToWgs84, wgs84ToMercator } from './tile-coord';

export const PLACE_ZOOM=14;
const count=2**PLACE_ZOOM, width=EARTH_CIRC_M/count;
export const categories={food:'餐饮',shop:'购物',transport:'交通',culture:'文化',outdoor:'休闲',service:'服务',other:'其他'};
export type Category=keyof typeof categories;
export type Candidate='pickup'|'shopping'|'transit'|'explore'|'workplace'|'leisure';
const types=new Map<string,{category:Category;label:string;capabilities:Candidate[]}>();
function group(category:Category,capabilities:Candidate[],entries:Record<string,string>){
  for(const [key,label] of Object.entries(entries))types.set(key,{category,label,capabilities});
}
group('food',['pickup','workplace'],{restaurant:'餐厅',cafe:'咖啡馆',fast_food:'快餐店',bakery:'面包店',bar:'酒吧',pub:'酒馆',ice_cream:'冰淇淋店',food_court:'美食广场'});
group('shop',['shopping','workplace'],{shop:'商店',convenience:'便利店',supermarket:'超市',grocery:'食品店',mall:'购物中心',department_store:'百货商场',florist:'花店',books:'书店',clothes:'服装店',marketplace:'市集',electronics:'电子商品店',pharmacy:'药房'});
group('transport',['transit'],{bus:'公交',bus_stop:'公交站',bus_station:'公交枢纽',station:'车站',subway_entrance:'地铁出入口',tram_stop:'电车站',halt:'铁路乘降所',ferry_terminal:'渡轮码头',airport:'机场',bicycle_rental:'自行车租赁',taxi:'出租车站'});
group('transport',[],{parking:'停车场',bicycle_parking:'自行车停放点',fuel:'加油站',charging_station:'充电站'});
group('culture',['explore'],{school:'学校',college:'学院',university:'大学',library:'图书馆',museum:'博物馆',theatre:'剧院',cinema:'电影院',gallery:'画廊',art_gallery:'美术馆',attraction:'景点',monument:'纪念碑',memorial:'纪念地',place_of_worship:'宗教场所',artwork:'公共艺术'});
group('outdoor',['leisure','explore'],{park:'公园',garden:'花园',pitch:'运动场',playground:'游乐场',sports_centre:'体育中心',stadium:'体育场',swimming_pool:'游泳池',viewpoint:'观景点',beach:'海滩',zoo:'动物园'});
group('service',['workplace'],{bank:'银行',office:'办公场所',post_office:'邮局',hotel:'酒店',lodging:'住宿',hospital:'医院',clinic:'诊所',townhall:'市政厅'});
group('service',[],{toilets:'公共卫生间',shelter:'遮蔽设施',drinking_water:'饮水点',atm:'自动取款机',bench:'长椅',waste_basket:'垃圾桶',recycling:'回收点',gate:'大门',entrance:'入口'});
export type TilePlace=GeoPoint & {
  key:string;sourceId?:string;tile:string;name:string;names:string[];class:string;subclass:string;
  category:Category;label:string;capabilities:readonly Candidate[];rank:number;indoor:boolean;level?:string;layer?:string;
  buildingRef:string|null;accessPoint:GeoPoint|null;
};
export type NearbyPlace=TilePlace & {distance:number};
const clean=(s:unknown)=>typeof s==='string'?s.trim().slice(0,180):'';
export function decodePlaces(vt:VectorTile,tx:number,ty:number):TilePlace[]{
  const layer=vt.layers.poi,rows:TilePlace[]=[];
  if(!layer)return rows;
  for(let i=0;i<layer.length;i++){
    const f=layer.feature(i);if(f.type!==1)continue;
    const p=f.loadGeometry()[0]?.[0],e=f.extent;
    // Half-open ownership removes the clipped copies buffered into neighbouring tiles.
    if(!p||e<=0||p.x<0||p.y<0||p.x>=e||p.y>=e)continue;
    const q=f.properties,cls=clean(q.class),sub=clean(q.subclass);
    const kind=types.get(sub)||types.get(cls);
    const [lon,lat]=mercatorToWgs84((tx+p.x/e)*width-HALF_EARTH_CIRC_M,HALF_EARTH_CIRC_M-(ty+p.y/e)*width);
    const names=[...new Set([q.name,q['name:zh'],q['name:zh-Hans'],q.name_int,q.name_en,q.name_de,q['name:en']].map(clean).filter(Boolean))];
    const sourceId=Number.isSafeInteger(f.id)?String(f.id):undefined;
    const tile=`14/${tx}/${ty}`;
    // Source feature IDs are not permanent OSM entity IDs. No save data is keyed to them.
    const key=sourceId?`mvt:poi:${sourceId}`:`local:${tile}:${p.x}:${p.y}:${cls}:${sub}:${names[0]??''}`;
    rows.push({key,sourceId,tile,lon,lat,names,name:names[0]??'',class:cls,subclass:sub,
      category:kind?.category??'other',label:kind?.label||sub||cls||'地点',capabilities:kind?.capabilities??[],
      rank:Number(q.rank)||999,indoor:['1','yes','true'].includes(String(q.indoor)),
      level:q.level==null?undefined:String(q.level),layer:q.layer==null?undefined:String(q.layer),buildingRef:null,accessPoint:null});
  }
  return rows;
}
export function placeTiles(center:GeoPoint,radius:number){
  const [mx,my]=wgs84ToMercator(center.lon,center.lat);
  const pad=radius*1.02/Math.max(.08,Math.cos(center.lat*Math.PI/180));
  const keys:{x:number;y:number}[]=[];
  for(let x=Math.floor((mx-pad+HALF_EARTH_CIRC_M)/width);x<=Math.floor((mx+pad+HALF_EARTH_CIRC_M)/width);x++){
    for(let y=Math.max(0,Math.floor((HALF_EARTH_CIRC_M-my-pad)/width));y<=Math.min(count-1,Math.floor((HALF_EARTH_CIRC_M-my+pad)/width));y++){
      keys.push({x:((x%count)+count)%count,y});
    }
  }
  return keys;
}
export function filterPlaces(rows:TilePlace[],center:GeoPoint,radius:number,query='',category?:Category,limit=40){
  const text=query.toLowerCase().trim();
  const seen=new Set<string>(),out:NearbyPlace[]=[];
  for(const p of rows){
    if(category&&p.category!==category||seen.has(p.key))continue;
    if(text&&![...p.names,p.class,p.subclass,p.label,categories[p.category]].some(v=>v.toLowerCase().includes(text)))continue;
    const distance=haversineMeters(p,center);if(distance>radius)continue;
    seen.add(p.key);out.push({...p,distance});
  }
  return out.sort((a,b)=>a.distance-b.distance||a.rank-b.rank||a.key.localeCompare(b.key)).slice(0,limit);
}
