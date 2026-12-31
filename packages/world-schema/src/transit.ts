import { globalStops } from './global-stops.js';
import { getRegionById } from './world.js';
import { haversineMeters } from './coords.js';

export const boardingRadius=10;
export const transitCoverage=1800;
export type GeoPoint={lon:number;lat:number};
function stop(region:string,id:string,name:string,x:number,z:number){
  const o=getRegionById(region).origin,rad=Math.PI/180;
  const scale=40075016.686/(2*Math.PI)*Math.cos(o.lat*rad);
  return {id,name,region,x,z,lon:o.lon+x/scale/rad,lat:Math.atan(Math.sinh(Math.asinh(Math.tan(o.lat*rad))-z/scale))/rad};
}
const campus='cn-bj-tsinghua',hk='cn-hk-mongkok',ams='nl-amsterdam';
// Game stops, not a representation of real scheduled services.
export interface Stop extends GeoPoint {id:string;name:string;region:string;x:number;z:number;city?:string}
export const stops:Stop[]=[
  stop(campus,'campus-gate','二校门站',0,-26),
  stop(campus,'campus-school','清华学堂站',32,-128),
  stop(campus,'campus-hall','大礼堂站',18,-269),
  stop(campus,'campus-main','主楼西站',620,-95),
  stop(hk,'mk-market-stop','旺角市集站',0,80),
  stop(hk,'mk-west','朗豪坊站',-39.829,33.254),
  stop(hk,'mk-east','旺角东站',240.46,-21.52),
  stop(hk,'mk-north','弥敦道北站',-160,-180),
  stop(hk,'mk-south','南广场站',44.51,213.814),
  stop(ams,'canal-centre','砖房街站',-21,29),
  stop(ams,'canal-bank','辛格尔运河站',-65,29),
  stop(ams,'canal-court','历史院落站',53,-18),
  ...globalStops.map(s=>({...s,region:'global-whitebox',x:0,z:0})),
];
export function nearestStop(point:GeoPoint,region?:string){
  let best:Stop|undefined,distance=Infinity;
  for(const stop of stops){
    if(region&&stop.region!==region)continue;
    const d=haversineMeters(point,stop);
    if(d<distance){distance=d;best=stop;}
  }
  return best?{stop:best,distance}:undefined;
}
export function transitLine(a:Stop,b:Stop){
  if(a.region!==b.region||a.city!==b.city)return '跨城快线';
  if(a.city)return '市内接驳';
  return a.region===campus?'校园巴士':a.region===hk?'旺角小巴':'运河接驳车';
}
export interface TransitReply {stopId?:string;error?:string}
